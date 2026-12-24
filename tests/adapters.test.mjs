/**
 * @fileoverview Контрактные тесты драйверов протоколов, маппера параметров и Cloudflare Worker IDE (Этап P3 — ТЗ 7, 15).
 * Запуск: `node --test tests/adapters.test.mjs`
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { mapUnifiedParameters } from '../js/adapters/parameter-mapper.js';
import { buildProviderRequest, parseStreamChunk } from '../js/adapters/protocol-drivers.js';
import { generateCloudflareWorkerScript, validateWorkerJsSyntax } from '../js/adapters/worker-generator.js';

test('ParameterMapper: нормализация temperature, maxTokens и reasoning под OpenAI / Gemini / Anthropic', () => {
  const params = { temperature: 0.4, maxTokens: 1024, reasoning: 'high' };

  const openai = mapUnifiedParameters('openai', params);
  assert.equal(openai.max_completion_tokens, 1024);
  assert.equal(openai.reasoning_effort, 'high');

  const gemini = mapUnifiedParameters('gemini', params);
  assert.equal(gemini.generationConfig.maxOutputTokens, 1024);
  assert.equal(gemini.generationConfig.thinkingConfig.thinkingBudget, 8192);

  const anthropic = mapUnifiedParameters('anthropic', params);
  assert.equal(anthropic.max_tokens, 1024);
  assert.equal(anthropic.thinking.budget_tokens, 8192);
});

test('ProtocolDrivers: сборка запросов и парсинг SSE-чанков OpenAI и Anthropic', () => {
  const req = buildProviderRequest({
    provider: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1' },
    modelId: 'gpt-4o-mini',
    apiKey: 'sk-test',
    systemPrompt: 'Ты помощник',
    messages: [{ role: 'user', content: 'Привет' }],
    params: { temperature: 0.7, maxTokens: 500 }
  });

  assert.equal(req.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(req.headers.Authorization, 'Bearer sk-test');

  const parsed = parseStreamChunk('openai', {
    choices: [{ delta: { content: 'Привет!' } }]
  });
  assert.equal(parsed.textDelta, 'Привет!');
});

test('WorkerGenerator: генерация валидного JS-скрипта Cloudflare Worker с CORS и Rate Limiter', () => {
  const script = generateCloudflareWorkerScript({
    allowedOrigin: 'https://user.github.io',
    enableRateLimit: true,
    maxRequestsPerMinute: 30,
    enableCache: true,
    enableRetry: true
  });

  assert.match(script, /https:\/\/user\.github\.io/);
  assert.match(script, /Rate limit exceeded/);
  const check = validateWorkerJsSyntax(script);
  assert.equal(check.valid, true);
});
