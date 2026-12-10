import { Storage } from '../core/storage.js';
import { KeyRotator } from './key_rotator.js';
import { parseHeaders } from './ai_client.js';

export async function fetchModelsList(providerId) {
  const prov = Storage.state.providers.find((p) => p.id === providerId);
  if (!prov || !prov.baseUrl) throw new Error('Укажите Base URL провайдера.');
  const apiKey = prov.apiKeys?.[0];
  if (!apiKey) throw new Error('Добавьте хотя бы один API-ключ для загрузки моделей.');

  const baseUrl = prov.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/models`, {
    headers: { ...parseHeaders(prov), Authorization: `Bearer ${apiKey}` }
  });

  if (!res.ok) throw new Error(`Сервер вернул ${res.status} при запросе /models`);
  const data = await res.json();
  const list = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : [];
  return list.map((m) => m.id || m.name).filter(Boolean).sort();
}

export async function pingProviderKeys(providerId, onStep) {
  const prov = Storage.state.providers.find((p) => p.id === providerId);
  if (!prov) return;
  const baseUrl = prov.baseUrl.replace(/\/+$/, '');
  const baseHeaders = parseHeaders(prov);

  for (let i = 0; i < prov.apiKeys.length; i++) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { ...baseHeaders, Authorization: `Bearer ${prov.apiKeys[i]}` },
        body: JSON.stringify({
          model: prov.model || 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 5
        })
      });
      KeyRotator.mark(prov.id, i, res.ok ? 'ok' : (res.status === 429 ? 'warn' : 'err'));
    } catch {
      KeyRotator.mark(prov.id, i, 'err');
    }
    if (onStep) onStep();
  }
}
