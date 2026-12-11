import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';
import { KeyRotator } from './key_rotator.js';
import { resolveEndpoint } from './proxy_helper.js';

function buildSystemPrompt(roleKey) {
  const proj = ProjectFS.active();
  const profName = proj.ruleProfile || 'Универсальный';
  const rules = (Storage.state.ruleProfiles[profName] || []).filter((r) => r.enabled);
  const baseRole = Storage.state.roles[roleKey] || Storage.state.roles.universal;

  if (!rules.length) return baseRole;
  const formatted = rules.map((r, i) => `${i + 1}. ${r.text}`).join('\n');
  return `${baseRole}\n\nСТРОГИЕ ПРАВИЛА ПРОЕКТА (${profName}):\n${formatted}`;
}

export function parseHeaders(prov) {
  const headers = { 'Content-Type': 'application/json' };
  if (prov.customHeaders && prov.customHeaders.trim()) {
    try { Object.assign(headers, JSON.parse(prov.customHeaders)); } catch {}
  }
  return headers;
}

export async function callAI(providerId, roleKey, history, onStatus) {
  const prov = Storage.state.providers.find((p) => p.id === providerId);
  if (!prov) throw new Error('Провайдер не найден.');
  if (!prov.model) throw new Error(`У "${prov.title}" не выбрана модель.`);

  const sysPrompt = buildSystemPrompt(roleKey);
  const ctx = ProjectFS.getSelectedContext();
  const userPrompt = `АКТИВНЫЙ ПРОЕКТ: ${Storage.state.activeProject}\n${ctx}\n\n=== ИСТОРИЯ ===\n${history.join('\n\n')}`;

  const messages = [
    { role: 'system', content: sysPrompt },
    { role: 'user', content: userPrompt }
  ];

  const baseHeaders = parseHeaders(prov);
  const maxChunks = prov.autoContinue !== false ? 4 : 1;
  let fullReply = '';
  let lastErrorDetail = '';

  for (let chunk = 0; chunk < maxChunks; chunk++) {
    let chunkData = null;
    const attempts = Math.max((prov.apiKeys?.length || 1) * 2, 3);

    for (let i = 0; i < attempts; i++) {
      const { key, idx } = KeyRotator.next(prov);
      try {
        const res = await fetch(resolveEndpoint(prov, '/chat/completions'), {
          method: 'POST',
          headers: { ...baseHeaders, Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: prov.model,
            messages,
            temperature: Number(prov.temperature) || 0.3,
            max_tokens: Number(prov.maxTokens) || 8192
          })
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          KeyRotator.mark(prov.id, idx, res.status === 429 ? 'warn' : 'err');
          lastErrorDetail = `HTTP ${res.status}: ${errText.slice(0, 140)}`;
          if (onStatus) onStatus(`Ключ #${idx + 1}: ${lastErrorDetail}`);
          continue;
        }

        chunkData = await res.json();
        KeyRotator.mark(prov.id, idx, 'ok');
        break;
      } catch (err) {
        KeyRotator.mark(prov.id, idx, 'err');
        lastErrorDetail = `Сеть/CORS: ${err.message}`;
        if (onStatus) onStatus(`Ключ #${idx + 1}: ${lastErrorDetail}`);
      }
    }

    if (!chunkData?.choices?.[0]) {
      throw new Error(`Все ключи для "${prov.title}" недоступны. Причина: ${lastErrorDetail}`);
    }

    const choice = chunkData.choices[0];
    const part = choice.message?.content || '';
    fullReply += part;

    if (prov.autoContinue !== false && choice.finish_reason === 'length') {
      if (onStatus) onStatus(`Докачиваю длинный ответ (часть ${chunk + 2})...`);
      messages.push({ role: 'assistant', content: part });
      messages.push({ role: 'user', content: 'Продолжи строго с места обрыва, без повторов.' });
    } else {
      break;
    }
  }

  return fullReply;
}
