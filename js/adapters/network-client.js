/**
 * @fileoverview Сетевой адаптер с ротацией ключей, Resilient Retry, Outbound Allowlist и Raw SSE Inspector (ТЗ 7, 11).
 * @module adapters/network-client
 */

import { estimateTokenCount } from '../domain/prompt-compiler.js';
import { runMockStream } from './mock-simulator.js';
import { getProtocolDriver } from './protocol-drivers.js';

export class PrismNetworkClient {
  constructor(options = {}) {
    this._fetch = options.fetchImpl || globalThis.fetch.bind(globalThis);
    this._vault = options.vault || null;
    this._bus = options.bus || null;
    this._getEgressAllowlist = options.getEgressAllowlist || (() => options.allowedDomains || []);
    this._onInspectorEvent = options.onInspectorEvent || null;
    this._onTransportStatus = options.onTransportStatus || null;
    this._roundRobinCounters = new Map();
  }

  selectApiKey(provider, attempt = 0) {
    const keys = [];
    if (Array.isArray(provider.apiKeys)) {
      for (const k of provider.apiKeys) {
        if (k) keys.push(k);
      }
    }
    if (provider.apiKey) keys.push(provider.apiKey);

    if (this._vault && Array.isArray(provider.secretIds)) {
      for (const sid of provider.secretIds) {
        const val = this._vault.getSecret(sid);
        if (val) keys.push(val);
      }
    }
    if (this._vault && provider.id) {
      const directSecret = this._vault.getSecret(provider.id) || this._vault.getSecret(`provider:${provider.id}`);
      if (directSecret && !keys.includes(directSecret)) keys.push(directSecret);
    }

    if (keys.length === 0) return '';
    if (keys.length === 1) return keys[0];

    const strategy = provider.keyStrategy || 'primary';
    if (strategy === 'round-robin') {
      const idx = (this._roundRobinCounters.get(provider.id) || 0) % keys.length;
      this._roundRobinCounters.set(provider.id, idx + 1);
      return keys[idx];
    }
    if (strategy === 'failover') {
      return keys[attempt % keys.length];
    }
    return keys[0];
  }

  assertDomainAllowed(targetUrl) {
    const allowedDomains = this._getEgressAllowlist();
    if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) return;

    const hostname = new URL(targetUrl).hostname.toLowerCase();
    const permitted = allowedDomains.some((rule) => {
      const clean = String(rule).trim().toLowerCase();
      if (!clean) return false;
      if (clean.startsWith('*.')) {
        return hostname.endsWith(clean.slice(1));
      }
      return hostname === clean;
    });

    if (!permitted) {
      throw new Error(`Домен "${hostname}" заблокирован политикой Outbound Egress Allowlist.`);
    }
  }

  async streamAgentCompletion(options) {
    return this.streamCompletion(options);
  }

  async streamCompletion(options) {
    const {
      provider,
      agent,
      systemPrompt,
      messages,
      signal,
      correlationId = `req-${Date.now()}`,
      onChunk
    } = options;

    if (!provider || provider.protocol === 'mock') {
      this._updateTransportStatus('Direct');
      return runMockStream({
        agent,
        messages,
        signal,
        onChunk,
        onRawEvent: (evt) => this._emitInspector(correlationId, evt)
      });
    }

    const driver = getProtocolDriver(provider.protocol);
    const maxRetries = provider.maxRetries ?? 2;
    let attempt = 0;

    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Запрос отменён пользователем.', 'AbortError');
      }

      const apiKey = this.selectApiKey(provider, attempt);
      const effectiveBaseUrl =
        provider.transportMode === 'worker' && provider.workerUrl
          ? provider.workerUrl
          : provider.baseUrl;

      const reqSpec = driver.buildChatRequest({
        baseUrl: effectiveBaseUrl,
        apiKey,
        modelId: agent.modelId,
        systemPrompt,
        messages,
        params: agent.params,
        customMapping: provider.customMapping,
        stream: true
      });

      if (provider.transportMode === 'worker' && provider.workerUrl && provider.baseUrl) {
        reqSpec.headers['X-Prism-Target-Base'] = provider.baseUrl;
        this._updateTransportStatus('Worker Active');
      } else {
        this._updateTransportStatus('Direct');
      }

      this.assertDomainAllowed(reqSpec.url);

      this._emitInspector(correlationId, {
        type: 'http_request',
        method: reqSpec.method,
        url: reqSpec.url,
        headers: maskSensitiveHeaders(reqSpec.headers),
        body: reqSpec.body
      });

      try {
        const response = await this._fetch(reqSpec.url, {
          method: reqSpec.method,
          headers: reqSpec.headers,
          body: JSON.stringify(reqSpec.body),
          signal
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          const retryable = [429, 502, 503, 504].includes(response.status);
          if (retryable && attempt < maxRetries) {
            attempt += 1;
            this._updateTransportStatus(`Retrying (Attempt ${attempt})`);
            const retryAfterSec = Number(response.headers.get('Retry-After'));
            const delayMs =
              Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? retryAfterSec * 1000
                : Math.min(8000, 600 * 2 ** (attempt - 1));
            await delayAbortable(delayMs, signal);
            continue;
          }
          const httpErr = new Error(`HTTP ${response.status}: ${errText || response.statusText}`);
          httpErr.status = response.status;
          throw httpErr;
        }

        return await this._consumeSseStream({
          response,
          driver,
          signal,
          correlationId,
          messages,
          onChunk
        });
      } catch (err) {
        if (err?.name === 'AbortError') {
          throw err;
        }
        if (err instanceof TypeError) {
          this._updateTransportStatus('Offline / CORS Blocked');
        }
        throw err;
      }
    }
  }

  async fetchModels(provider) {
    if (!provider || provider.protocol === 'mock') {
      return [
        { id: 'mock-gpt-4o', name: 'Mock GPT-4o (Demo)', capabilities: { vision: true, json: true, reasoning: false }, contextWindow: 128000 },
        { id: 'mock-reasoning-r1', name: 'Mock Reasoner R1 (Demo)', capabilities: { vision: false, json: true, reasoning: true }, contextWindow: 64000 }
      ];
    }

    const driver = getProtocolDriver(provider.protocol);
    const apiKey = this.selectApiKey(provider, 0);
    const effectiveBaseUrl =
      provider.transportMode === 'worker' && provider.workerUrl
        ? provider.workerUrl
        : provider.baseUrl;

    const reqSpec = driver.buildModelsRequest({ baseUrl: effectiveBaseUrl, apiKey });
    if (provider.transportMode === 'worker' && provider.workerUrl && provider.baseUrl) {
      reqSpec.headers['X-Prism-Target-Base'] = provider.baseUrl;
    }

    this.assertDomainAllowed(reqSpec.url);

    const response = await this._fetch(reqSpec.url, {
      method: reqSpec.method,
      headers: reqSpec.headers
    });

    if (!response.ok) {
      throw new Error(`Ошибка загрузки /models: HTTP ${response.status}`);
    }

    const json = await response.json();
    return driver.parseModelsResponse(json);
  }

  async testConnection(provider) {
    const startedAt = performance.now();
    try {
      const models = await this.fetchModels(provider);
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - startedAt),
        modelsCount: models.length,
        message: `Подключение успешно (${models.length} моделей доступно)`
      };
    } catch (err) {
      const isCorsOrNet = err instanceof TypeError;
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - startedAt),
        modelsCount: 0,
        corsSuspected: isCorsOrNet,
        message: isCorsOrNet
          ? 'Сетевая ошибка или блокировка CORS. Рекомендуется подключить Cloudflare Worker.'
          : err.message
      };
    }
  }

  async _consumeSseStream({ response, driver, signal, correlationId, messages, onChunk }) {
    if (!response.body) {
      const json = await response.json();
      const parsed = driver.parseStreamChunk(JSON.stringify(json));
      const delta = parsed.deltaText ?? parsed.textDelta ?? '';
      if (delta) onChunk?.(delta);
      const pTokens = messages.reduce((s, m) => s + estimateTokenCount(m.content ?? m.text ?? ''), 0);
      const cTokens = estimateTokenCount(delta);
      return {
        text: delta,
        usage: parsed.usage || { promptTokens: pTokens, completionTokens: cTokens, inputTokens: pTokens, outputTokens: cTokens },
        isEstimatedUsage: !parsed.usage
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulatedText = '';
    let finalUsage = null;

    const processLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) return;
      const dataStr = trimmed.slice(5).trim();
      this._emitInspector(correlationId, { type: 'sse_chunk', data: dataStr });

      try {
        const chunk = driver.parseStreamChunk(dataStr);
        const piece = chunk.deltaText ?? chunk.textDelta ?? '';
        if (piece) {
          accumulatedText += piece;
          onChunk?.(piece);
        }
        if (chunk.usage) {
          finalUsage = chunk.usage;
        }
      } catch {
        // Игнорируем неполные служебные фреймы SSE
      }
    };

    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel();
          throw new DOMException('Поток прерван пользователем.', 'AbortError');
        }
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(new RegExp('\r?\n'));
        buffer = lines.pop() || '';
        for (const line of lines) {
          processLine(line);
        }
      }

      if (buffer.trim()) {
        processLine(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    const estimated = !finalUsage;
    const pTokens = messages.reduce((s, m) => s + estimateTokenCount(m.content ?? m.text ?? ''), 0);
    const cTokens = estimateTokenCount(accumulatedText);
    const usage = finalUsage || {
      promptTokens: pTokens,
      completionTokens: cTokens,
      inputTokens: pTokens,
      outputTokens: cTokens
    };

    return {
      text: accumulatedText,
      usage,
      isEstimatedUsage: estimated
    };
  }

  _updateTransportStatus(status) {
    this._onTransportStatus?.(status);
    this._bus?.emit('transport:status', { status });
  }

  _emitInspector(correlationId, payload) {
    const entry = { correlationId, timestamp: Date.now(), ...payload };
    this._onInspectorEvent?.(entry);
    this._bus?.emit('network:inspector', entry);
  }
}

export const NetworkClient = PrismNetworkClient;

export function maskSensitiveHeaders(headers = {}) {
  const masked = {};
  for (const [k, v] of Object.entries(headers)) {
    if (/authorization|api-key|token/i.test(k)) {
      const str = String(v || '');
      masked[k] = str.length > 10 ? `${str.slice(0, 6)}••••${str.slice(-4)}` : '••••';
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

function delayAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Отменено.', 'AbortError'));
      return;
    }
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(id);
      reject(new DOMException('Отменено.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
