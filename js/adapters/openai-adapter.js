// ==========================================
// АДАПТЕР OPENAI-COMPATIBLE API + FALLBACK (ТЗ 3.1, 3.2)
// ==========================================

import { AppState } from '../core/state.js';

function resolveChatUrl(baseUrl) {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) throw new Error('У провайдера не указан Base URL');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

function buildHeaders(provider) {
  const headers = {
    'Content-Type': 'application/json'
  };
  if (provider.apiKey) {
    headers['Authorization'] = `Bearer ${provider.apiKey}`;
  }
  for (const h of (provider.headers || [])) {
    if (h.key && h.key.trim()) {
      headers[h.key.trim()] = String(h.value || '').trim();
    }
  }
  return headers;
}

async function readSSEStream(response, onDelta, externalSignal) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    if (externalSignal?.aborted) {
      reader.cancel();
      break;
    }
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      try {
        const json = JSON.parse(dataStr);
        const choice = json.choices?.[0];
        const delta = choice?.delta?.content || choice?.message?.content || '';
        if (delta) {
          fullText += delta;
          if (onDelta) onDelta(fullText);
        }
      } catch {
        // Игнорируем неполные JSON-чанки
      }
    }
  }
  return fullText;
}

async function executeSingleRequest({ model, provider, messages, maxTokens, onDelta, signal }) {
  const url = resolveChatUrl(provider.baseUrl);
  const headers = buildHeaders(provider);

  const timeoutController = new AbortController();
  const timeoutMs = (provider.timeoutSec || 60) * 1000;
  const timer = setTimeout(() => timeoutController.abort(new Error('Таймаут ожидания ответа от API')), timeoutMs);

  const abortHandler = () => timeoutController.abort(new Error('Остановлено пользователем'));
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error('Остановлено пользователем');
    }
    signal.addEventListener('abort', abortHandler, { once: true });
  }

  try {
    const body = {
      model: model.modelId,
      messages,
      stream: Boolean(model.streaming && onDelta)
    };
    if (maxTokens > 0) {
      body.max_tokens = maxTokens;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: timeoutController.signal
    });

    if (!res.ok) {
      const errRaw = await res.text().catch(() => '');
      let errMsg = `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(errRaw);
        errMsg = parsed.error?.message || parsed.message || errMsg;
      } catch {
        if (errRaw) errMsg += `: ${errRaw.slice(0, 140)}`;
      }
      const error = new Error(errMsg);
      error.status = res.status;
      throw error;
    }

    const ctype = res.headers.get('content-type') || '';
    if (body.stream && res.body && ctype.includes('text/event-stream')) {
      return await readSSEStream(res, onDelta, timeoutController.signal);
    }

    const json = await res.json();
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new Error('Провайдер вернул пустой ответ');
    }
    if (onDelta) onDelta(content);
    return content;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', abortHandler);
  }
}

export const OpenAIAdapter = {
  // Запрос с автоматическим бесшовным переключением на Fallback-модель при сбое (ТЗ 3.2)
  async completeWithFallback({ primaryModelId, fallbackModelId, messages, maxTokens = 0, onDelta, onFallback, signal }) {
    const primaryModel = AppState.data.models.find(m => m.id === primaryModelId);
    if (!primaryModel) throw new Error('Основная модель агента не найдена');
    const primaryProvider = AppState.data.providers.find(p => p.id === primaryModel.providerId);
    if (!primaryProvider) throw new Error('Провайдер основной модели не найден');

    try {
      const text = await executeSingleRequest({
        model: primaryModel,
        provider: primaryProvider,
        messages,
        maxTokens,
        onDelta,
        signal
      });
      return { text, usedFallback: false, modelName: primaryModel.title };
    } catch (primaryErr) {
      if (signal?.aborted) throw primaryErr;

      if (!fallbackModelId) throw primaryErr;
      const fbModel = AppState.data.models.find(m => m.id === fallbackModelId);
      const fbProvider = fbModel ? AppState.data.providers.find(p => p.id === fbModel.providerId) : null;
      if (!fbModel || !fbProvider) throw primaryErr;

      if (onFallback) {
        onFallback(primaryErr.message, fbModel.title);
      }

      const text = await executeSingleRequest({
        model: fbModel,
        provider: fbProvider,
        messages,
        maxTokens,
        onDelta,
        signal
      });
      return { text, usedFallback: true, modelName: fbModel.title };
    }
  }
};

