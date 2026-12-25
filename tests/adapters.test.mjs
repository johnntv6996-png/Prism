import test from 'node:test';
import assert from 'node:assert/strict';
import { mapModelParameters } from '../js/adapters/parameter-mapper.js';
import { openaiCompatibleDriver, geminiNativeDriver, anthropicMessagesDriver } from '../js/adapters/protocol-drivers.js';
import { generateCloudflareWorkerScript, validateWorkerScriptSyntax } from '../js/adapters/worker-generator.js';

test('Parameter Mapper: нормализация под OpenAI Reasoning, Gemini и Anthropic', () => {
  const oai = mapModelParameters({ protocol: 'openai-reasoning', params: { temperature: 0.7, maxTokens: 500, reasoning: 'high' } });
  assert.equal(oai.max_completion_tokens, 500);
  assert.equal(oai.reasoning_effort, 'high');
  assert.equal(oai.temperature, undefined);

  const gem = mapModelParameters({ protocol: 'gemini-native', params: { temperature: 0.3, maxTokens: 1024, reasoning: 'medium' } });
  assert.equal(gem.generationConfig.maxOutputTokens, 1024);
  assert.equal(gem.generationConfig.thinkingConfig.thinkingBudget, 8192);

  const ant = mapModelParameters({ protocol: 'anthropic-messages', params: { maxTokens: 2048, reasoning: 'low' } });
  assert.equal(ant.thinking.budget_tokens, 1024);
});

test('Protocol Drivers: разбор SSE-чанков OpenAI, Gemini и Anthropic', () => {
  const c1 = openaiCompatibleDriver.parseStreamChunk(JSON.stringify({ choices: [{ delta: { content: 'Ок' } }] }));
  assert.equal(c1.deltaText, 'Ок');

  const c2 = geminiNativeDriver.parseStreamChunk(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Гем' }] } }] }));
  assert.equal(c2.deltaText, 'Гем');

  const c3 = anthropicMessagesDriver.parseStreamChunk(JSON.stringify({ type: 'content_block_delta', delta: { text: 'Ант' } }));
  assert.equal(c3.deltaText, 'Ант');
});

test('Worker Generator: генерация и проверка синтаксиса скрипта Cloudflare Worker', () => {
  const script = generateCloudflareWorkerScript({ allowedOrigin: 'https://example.github.io', enableRateLimit: true });
  const check = validateWorkerScriptSyntax(script);
  assert.equal(check.valid, true);
});
