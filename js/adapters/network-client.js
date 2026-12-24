/**
 * @fileoverview Сетевой адаптер с ротацией ключей, Resilient Retry, Outbound Allowlist и Raw SSE Inspector (ТЗ 7, 11).
 * @module adapters/network-client
 */

import { getProtocolDriver } from './protocol-drivers.js';
import { runMockStream } from './mock-simulator.js';
import { estimateTokenCount } from '../domain/prompt-compiler.js';

export class NetworkClient {
  /**
   * @param {{
   *   fetchImpl?: typeof fetch,
   *   allowedDomains?: string[],
   *   onInspectorEvent?: (entry: Object) => void,
   *   onTransportStatus?: (status: string) => void
   * }} [options]
   */
  constructor(options = {}) {
    this._fetch = options.fetchImpl || globalThis.fetch.bind(globalThis);
    this._allowedDomains = Array.isArray(options.allowedDomains) ? options.allowedDomains : [];
    this._onInspectorEvent = options.onInspectorEvent || null;
    this._onTransportStatus = options.onTransportStatus || null;
    /** @type {Map<string, number>} */
    this._roundRobinCounters = new Map();
  }

  /**
   * Выбирает API-ключ из пула по стратегии (primary | round-robin | failover) (ТЗ 7).
   * @param {Object} provider
   * @param {number} [attempt]
   * @returns {string}
   */
  selectApiKey(provider, attempt = 0) {
    const keys = Array.isArray(provider.apiKeys)
      ? provider.apiKeys.filter(Boolean)
      : provider.apiKey
      ? [provider.apiKey]
      : [];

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

  /**
   * Проверка белого списка разрешённых исходящих доменов (Outbound Egress Allowlist — ТЗ 11).
   * @param {string} targetUrl
   */
  assertDomainAllowed(targetUrl) {
    if (!this._allowedDomains || this._allowedDomains.length === 0) return;
    const hostname = new URL(targetUrl).hostname.toLowerCase();
    const permitted = this._allowedDomains.some((rule) => {
      const clean = String(rule).trim().toLowerCase();
      if (!clean) return false;
      if (clean.startsWith('*.')) {
        const suffix = clean.slice(1);
        return hostname.endsWith(suffix);
      }
      return hostname === clean;
    });

    if (!permitted) {
      throw new Error(`Домен "${hostname}" заблокирован политикой Outbound Egress Allowlist.`);
    }
  }

  /**
   * Потоковое выполнение запроса к LLM с поддержкой Cloudflare Worker прокси и Exponential Retry.
   */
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
      this._onTransportStatus?.('Direct');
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
        this._onTransportStatus?.('Worker Active');
      } else {
        this._onTransportStatus?.('Direct');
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
            this._onTransportStatus?.(`Retrying (Attempt ${attempt})`);
            const retryAfterSec = Number(response.headers.get('Retry-After'));
            const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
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
          this._onTransportStatus?.('Offline / CORS Blocked');
        }
        throw err;
      }
    }
  }

  /**
   * Загрузка списка моделей с эндпоинта /models (ТЗ 7).
   */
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

  /**
   * Встроенная диагностика подключения Ping / CORS / Auth (ТЗ 7).
   */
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
      if (parsed.deltaText) onChunk?.(parsed.deltaText);
      return {
        text: parsed.deltaText || '',
        usage: parsed.usage || {
          inputTokens: messages.reduce((s, m) => s + estimateTokenCount(m.text), 0),
          outputTokens: estimateTokenCount(parsed.deltaText || '')
        },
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
        if (chunk.deltaText) {
          accumulatedText += chunk.deltaText;
          onChunk?.(chunk.deltaText);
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
        const lines = buffer.split(/?
/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          processLine(line);
        }
      }

      // Обработка финального остатка буфера без потери последнего чанка (ТЗ 5 PR-CHAT-05)
      if (buffer.trim()) {
        processLine(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    const estimated = !finalUsage;
    const usage = finalUsage || {
      inputTokens: messages.reduce((s, m) => s + estimateTokenCount(m.text), 0),
      outputTokens: estimateTokenCount(accumulatedText)
    };

    return {
      text: accumulatedText,
      usage,
      isEstimatedUsage: estimated
    };
  }

  _emitInspector(correlationId, payload) {
    this._onInspectorEvent?.({
      correlationId,
      timestamp: Date.now(),
      ...payload
    });
  }
}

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
