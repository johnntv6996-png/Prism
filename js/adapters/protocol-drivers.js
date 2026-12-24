/**
 * @fileoverview Декларативные драйверы протоколов (ТЗ 7):
 * OpenAI-Compatible, Google Gemini Native, Anthropic Messages, Custom REST/SSE и Mock Simulator.
 * @module adapters/protocol-drivers
 */

import { mapModelParameters, deepMergeParams } from './parameter-mapper.js';

/**
 * Создаёт HTTP-запрос и парсер SSE-потока для выбранного драйвера протокола.
 * @param {string} protocol
 */
export function getProtocolDriver(protocol) {
  switch (protocol) {
    case 'gemini-native':
      return geminiNativeDriver;
    case 'anthropic-messages':
      return anthropicMessagesDriver;
    case 'custom-rest':
      return customRestDriver;
    case 'openai-compatible':
    default:
      return openaiCompatibleDriver;
  }
}

/**
 * Драйвер 1: OpenAI-Compatible (/chat/completions + /models)
 */
export const openaiCompatibleDriver = {
  id: 'openai-compatible',
  name: 'OpenAI-Compatible',

  buildChatRequest({ baseUrl, apiKey, modelId, systemPrompt, messages, params, customMapping, stream = true }) {
    const cleanBase = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const url = `${cleanBase}/chat/completions`;

    const formattedMessages = [];
    if (systemPrompt) {
      formattedMessages.push({ role: 'system', content: systemPrompt });
    }
    for (const m of messages) {
      formattedMessages.push({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.text
      });
    }

    const mapped = mapModelParameters({ protocol: 'openai-compatible', params, customMapping });
    const body = deepMergeParams(
      {
        model: modelId,
        messages: formattedMessages,
        stream: Boolean(stream)
      },
      mapped
    );

    const headers = {
      'Content-Type': 'application/json'
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    return { url, method: 'POST', headers, body };
  },

  buildModelsRequest({ baseUrl, apiKey }) {
    const cleanBase = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const headers = {};
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return { url: `${cleanBase}/models`, method: 'GET', headers };
  },

  parseModelsResponse(json) {
    const list = Array.isArray(json?.data) ? json.data : [];
    return list.map((item) => ({
      id: item.id,
      name: item.id,
      capabilities: {
        vision: /vision|gpt-4o|gpt-4\.1|claude-3|gemini|vl/i.test(item.id),
        json: true,
        reasoning: /o1|o3|r1|reasoner|thinking/i.test(item.id)
      },
      contextWindow: Number(item.context_length || item.context_window || 128000)
    }));
  },

  parseStreamChunk(rawData) {
    if (!rawData || rawData === '[DONE]') {
      return { done: true, deltaText: '', usage: null };
    }
    const parsed = JSON.parse(rawData);
    const choice = parsed.choices?.[0];
    const deltaText = choice?.delta?.content ?? choice?.message?.content ?? '';
    const reasoningText = choice?.delta?.reasoning_content ?? '';
    const usage = parsed.usage
      ? {
          inputTokens: Number(parsed.usage.prompt_tokens || 0),
          outputTokens: Number(parsed.usage.completion_tokens || 0)
        }
      : null;

    return {
      done: Boolean(choice?.finish_reason),
      deltaText,
      reasoningText,
      usage
    };
  }
};

/**
 * Драйвер 2: Google Gemini Native (generateContent / streamGenerateContent)
 */
export const geminiNativeDriver = {
  id: 'gemini-native',
  name: 'Google Gemini Native',

  buildChatRequest({ baseUrl, apiKey, modelId, systemPrompt, messages, params, customMapping, stream = true }) {
    const cleanBase = String(baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const url = `${cleanBase}/models/${encodeURIComponent(modelId)}:${action}`;

    const contents = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    const mapped = mapModelParameters({ protocol: 'gemini-native', params, customMapping });
    const body = deepMergeParams(
      {
        ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
        contents
      },
      mapped
    );

    const headers = {
      'Content-Type': 'application/json'
    };
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
    }

    return { url, method: 'POST', headers, body };
  },

  buildModelsRequest({ baseUrl, apiKey }) {
    const cleanBase = String(baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const headers = {};
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
    }
    return { url: `${cleanBase}/models`, method: 'GET', headers };
  },

  parseModelsResponse(json) {
    const list = Array.isArray(json?.models) ? json.models : [];
    return list
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => {
        const shortId = String(m.name || '').replace(/^models\//, '');
        return {
          id: shortId,
          name: m.displayName || shortId,
          capabilities: {
            vision: true,
            json: true,
            reasoning: /thinking|2\.5|pro/i.test(shortId)
          },
          contextWindow: Number(m.inputTokenLimit || 1048576)
        };
      });
  },

  parseStreamChunk(rawData) {
    if (!rawData || rawData === '[DONE]') {
      return { done: true, deltaText: '', usage: null };
    }
    const parsed = JSON.parse(rawData);
    const candidate = parsed.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const deltaText = parts.map((p) => p.text || '').join('');
    const usageMeta = parsed.usageMetadata;
    const usage = usageMeta
      ? {
          inputTokens: Number(usageMeta.promptTokenCount || 0),
          outputTokens: Number(usageMeta.candidatesTokenCount || 0)
        }
      : null;

    return {
      done: Boolean(candidate?.finishReason),
      deltaText,
      usage
    };
  }
};

/**
 * Драйвер 3: Anthropic Messages (/v1/messages)
 */
export const anthropicMessagesDriver = {
  id: 'anthropic-messages',
  name: 'Anthropic Messages',

  buildChatRequest({ baseUrl, apiKey, modelId, systemPrompt, messages, params, customMapping, stream = true }) {
    const cleanBase = String(baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const url = `${cleanBase}/messages`;

    const formattedMessages = messages.map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text
    }));

    const mapped = mapModelParameters({ protocol: 'anthropic-messages', params, customMapping });
    const body = deepMergeParams(
      {
        model: modelId,
        max_tokens: params?.maxTokens || 2048,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: formattedMessages,
        stream: Boolean(stream)
      },
      mapped
    );

    const headers = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }

    return { url, method: 'POST', headers, body };
  },

  buildModelsRequest({ baseUrl, apiKey }) {
    const cleanBase = String(baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const headers = {
      'anthropic-version': '2023-06-01'
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }
    return { url: `${cleanBase}/models`, method: 'GET', headers };
  },

  parseModelsResponse(json) {
    const list = Array.isArray(json?.data) ? json.data : [];
    return list.map((m) => ({
      id: m.id,
      name: m.display_name || m.id,
      capabilities: {
        vision: /claude-3|claude-4/i.test(m.id),
        json: true,
        reasoning: /sonnet|opus/i.test(m.id)
      },
      contextWindow: 200000
    }));
  },

  parseStreamChunk(rawData) {
    if (!rawData || rawData === '[DONE]') {
      return { done: true, deltaText: '', usage: null };
    }
    const parsed = JSON.parse(rawData);
    if (parsed.type === 'content_block_delta') {
      return {
        done: false,
        deltaText: parsed.delta?.text || '',
        usage: null
      };
    }
    if (parsed.type === 'message_stop') {
      return { done: true, deltaText: '', usage: null };
    }
    if (parsed.type === 'message_delta' && parsed.usage) {
      return {
        done: false,
        deltaText: '',
        usage: {
          inputTokens: Number(parsed.usage.input_tokens || 0),
          outputTokens: Number(parsed.usage.output_tokens || 0)
        }
      };
    }
    return { done: false, deltaText: '', usage: null };
  }
};

/**
 * Драйвер 4: Custom REST / SSE (универсальный шаблон)
 */
export const customRestDriver = {
  ...openaiCompatibleDriver,
  id: 'custom-rest',
  name: 'Custom REST / SSE'
};
