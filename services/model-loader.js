// ==========================================
// ЗАГРУЗКА СПИСКА МОДЕЛЕЙ
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { KeyRotator } from '/Prism/services/key-rotator.js';
import { parseHeaders } from '/Prism/services/ai-client.js';
import { resolveEndpoint } from '/Prism/services/proxy-helper.js';

function fetchWithTimeout(url, options = {}, ms = 30000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timeout));
}

export async function fetchModelsList(providerId) {
  const prov = Storage.state.providers.find((p) => p.id === providerId);
  if (!prov) throw new Error('Провайдер не найден.');
  if (!prov.baseUrl) throw new Error('Укажите Base URL провайдера.');

  const apiKey = prov.apiKeys?.[0];
  if (!apiKey) throw new Error('Добавьте хотя бы один API-ключ для загрузки моделей.');

  const baseUrl = prov.baseUrl.replace(/\/+$/, '');
  const isGemini = baseUrl.includes('generativelanguage.googleapis.com');

  let url = '';
  const headers = { ...parseHeaders(prov) };

  if (isGemini) {
    url = `${baseUrl}/models?key=${apiKey}`;
  } else {
    url = `${baseUrl}/models`;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  if (prov.useProxy && Storage.state.corsProxy) {
    const proxy = Storage.state.corsProxy.replace(/\/+$/, '');
    url = `${proxy}/?url=${encodeURIComponent(url)}`;
  }

  try {
    const res = await fetchWithTimeout(url, { headers });

    if (!res.ok) {
      if (res.status === 401) throw new Error('Неверный API-ключ (401).');
      if (res.status === 404) throw new Error(`Эндпоинт ${url} не найден. Проверьте Base URL.`);
      throw new Error(`Сервер вернул ${res.status}`);
    }

    const data = await res.json();

    let list = [];

    if (isGemini) {
      list = (data.models || []).map(m => m.name.replace('models/', ''));
    } else if (Array.isArray(data.data)) {
      list = data.data.map(m => m.id || m.name).filter(Boolean);
    } else if (Array.isArray(data.models)) {
      list = data.models.map(m => typeof m === 'string' ? m : m.id || m.name).filter(Boolean);
    } else if (Array.isArray(data)) {
      list = data.map(m => typeof m === 'string' ? m : m.id || m.name).filter(Boolean);
    }

    if (!list.length) {
      throw new Error('Сервер ответил, но список моделей пуст. Возможно, формат не поддерживается.');
    }

    return list.sort();

  } catch (e) {
    if (e.name === 'AbortError') {
      throw new Error('Таймаут: сервер не ответил за 30 секунд. Проверьте интернет или CORS-прокси.');
    }
    if (e.name === 'TypeError' && e.message.includes('fetch')) {
      throw new Error('Ошибка сети или CORS. Проверьте интернет или настройки прокси.');
    }
    throw e;
  }
}

export async function pingProviderKeys(providerId, onStep) {
  const prov = Storage.state.providers.find((p) => p.id === providerId);
  if (!prov) return;

  const baseHeaders = parseHeaders(prov);
  const keys = prov.apiKeys || [];
  if (!keys.length) return;

  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetchWithTimeout(resolveEndpoint(prov, '/chat/completions'), {
        method: 'POST',
        headers: { ...baseHeaders, Authorization: `Bearer ${keys[i]}` },
        body: JSON.stringify({
          model: prov.model || 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1
        })
      }, 15000);

      KeyRotator.mark(prov.id, i, res.ok ? 'ok' : (res.status === 429 ? 'warn' : 'err'));
    } catch {
      KeyRotator.mark(prov.id, i, 'err');
    }
    if (onStep) onStep();
  }
}