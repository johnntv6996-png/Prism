// ==========================================
// КЛИЕНТ ДЛЯ НЕЙРОСЕТЕЙ (ADAPTIVE WRAPPER)
// ==========================================

import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project-fs.js';
import { Capabilities, CAPABILITY_DEFS } from '../core/capabilities.js';
import { KeyRotator } from './key-rotator.js';
import { resolveEndpoint } from './proxy-helper.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildSystemPrompt(roleKey, provider) {
  const proj = ProjectFS.active();
  const profName = proj.ruleProfile || 'Универсальный';
  const rules = (Storage.state.ruleProfiles[profName] || new Array()).filter((r) => r.enabled);
  const baseRole = Storage.state.roles[roleKey] || Storage.state.roles.universal;

  let prompt = baseRole;

  if (proj.instructions && proj.instructions.trim()) {
    prompt += `\n\n=== ИНСТРУКЦИИ ПРОЕКТА «${proj.name || Storage.state.activeProject}» ===\n${proj.instructions.trim()}`;
  }

  const union = Capabilities.getActiveUnion().map(id => CAPABILITY_DEFS[id]?.label).filter(Boolean);
  if (union.length) {
    prompt += `\n\n=== СРЕДА PRISM (ДОСТУПНЫЕ ИНСТРУМЕНТЫ ОБЪЕДИНЁННЫХ ИИ) ===\n${union.join(', ')}. Все модели в этом проекте видят общие файлы и изменения друг друга.`;
  }

  if (Capabilities.activeToggles.thinking) {
    prompt += `\n\nРЕЖИМ ГЛУБОКОГО МЫШЛЕНИЯ ВКЛЮЧЕН: перед итоговым ответом или кодом проведи глубокий пошаговый анализ, проверь граничные случаи и архитектуру.`;
  }

  if (Capabilities.activeToggles.webSearch) {
    prompt += `\n\nРЕЖИМ ПОИСКА / АКТУАЛИЗАЦИИ ВКЛЮЧЕН: опирайся на самые свежие стандарты и явно отмечай, если требуются актуальные внешние данные.`;
  }

  if (provider?.useCustomRules && provider.customRules) {
    const custom = provider.customRules.split(';').map(s => s.trim()).filter(Boolean);
    prompt += '\n\nИНДИВИДУАЛЬНЫЕ ПРАВИЛА ПРОВАЙДЕРА:\n' + custom.map((r, i) => `${i + 1}. ${r}`).join('\n');
  }

  if (rules.length) {
    const formatted = rules.map((r, i) => `${i + 1}. ${r.text}`).join('\n');
    prompt += `\n\nСТРОГИЕ ПРАВИЛА ПРОЕКТА (${profName}):\n${formatted}`;
  }

  return prompt;
}

export function parseHeaders(prov) {
  const headers = { 'Content-Type': 'application/json' };
  if (prov.customHeaders && prov.customHeaders.trim()) {
    try { Object.assign(headers, JSON.parse(prov.customHeaders)); } catch {}
  }
  return headers;
}

function abortError(partial) {
  const e = new Error('Генерация остановлена');
  e.name = 'AbortError';
  e.partial = partial || '';
  return e;
}

function translateApiError(raw) {
  if (raw.includes('余额不足') || raw.includes('无可用资源包')) {
    return 'Недостаточно средств на балансе или неверный тип API (попробуйте переключить шаблон провайдера на «Z.ai (Coding Plan)» в Настройках)';
  }
  return raw;
}

async function readStream(res, onDelta) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let text = '';
  let finish = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const ch = JSON.parse(data).choices?.at(0);
        const d = ch?.delta?.content || ch?.message?.content || '';
        if (d) { text += d; onDelta(text); }
        if (ch?.finish_reason) finish = ch.finish_reason;
      } catch {}
    }
  }
  return { text, finish };
}

export async function callAI(modelId, roleKey, history, onStatus, opts = {}) {
  const model = Storage.state.models.find(m => m.id === modelId);
  if (!model) throw new Error('Модель не найдена.');
  const prov = Storage.state.providers.find(p => p.id === model.providerId);
  if (!prov) throw new Error('Провайдер не найден.');

  const sysPrompt = buildSystemPrompt(roleKey, prov);
  const ctx = ProjectFS.getSelectedContext();
  const userPrompt = `АКТИВНЫЙ ПРОЕКТ: ${Storage.state.activeProject}\n${ctx}\n\n=== ИСТОРИЯ ===\n${history.join('\n\n')}`;

  const messages = [
    { role: 'system', content: sysPrompt },
    { role: 'user', content: userPrompt }
  ];

  const baseHeaders = parseHeaders(prov);
  const { onToken, signal } = opts;
  let fullReply = '';
  let lastErrorDetail = '';

  const attempts = Math.max((prov.apiKeys?.length || 1) * 2, 3);

  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) throw abortError(fullReply);
    const { key, idx } = KeyRotator.next(prov);
    try {
      const res = await fetch(resolveEndpoint(prov, '/chat/completions'), {
        method: 'POST',
        headers: { ...baseHeaders, Authorization: `Bearer ${key}` },
        signal,
        body: JSON.stringify({
          model: model.name,
          messages,
          temperature: 0.3,
          ...(onToken ? { stream: true } : {})
        })
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let cleanErr = errText.slice(0, 180);
        try {
          const parsed = JSON.parse(errText);
          cleanErr = parsed.error?.message || parsed.message || cleanErr;
        } catch {}

        cleanErr = translateApiError(cleanErr);

        if (res.status === 400) {
          throw new Error(`Ошибка параметров (400): ${cleanErr}`);
        }

        KeyRotator.mark(prov.id, idx, res.status === 429 ? 'warn' : 'err');
        lastErrorDetail = `HTTP ${res.status}: ${cleanErr}`;
        if (onStatus) onStatus(`Ключ #${idx + 1}: ${lastErrorDetail}`);
        if (res.status === 429) await sleep(Math.min(1200 * (i + 1), 4000));
        continue;
      }

      KeyRotator.mark(prov.id, idx, 'ok');
      const ctype = res.headers.get('content-type') || '';
      if (onToken && res.body && ctype.includes('text/event-stream')) {
        const r = await readStream(res, (t) => { fullReply = t; onToken(t); });
        return r.text;
      } else {
        const data = await res.json();
        const choice = data?.choices?.at(0);
        if (!choice) throw new Error('Пустой ответ от модели');
        return choice.message?.content || '';
      }
    } catch (err) {
      if (err.name === 'AbortError' || signal?.aborted) throw abortError(fullReply);
      if (err.message.startsWith('Ошибка параметров (400)')) throw err;
      KeyRotator.mark(prov.id, idx, 'err');
      lastErrorDetail = err.message;
      if (onStatus) onStatus(`Ключ #${idx + 1}: ${lastErrorDetail}`);
    }
  }

  throw new Error(`Все ключи для "${prov.title}" недоступны. Причина: ${lastErrorDetail}`);
}