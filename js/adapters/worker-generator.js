/**
 * @fileoverview Генератор, валидатор и деплойер скриптов Cloudflare Worker (Worker IDE — ТЗ 7).
 * @module adapters/worker-generator
 */

export function generateCloudflareWorkerScript(config = {}) {
  const {
    allowedOrigin = '*',
    defaultTargetBase = 'https://api.openai.com/v1',
    enableRateLimit = true,
    rateLimitPerMinute = 60,
    maxRequestsPerMinute = rateLimitPerMinute,
    enableRetry = true,
    enableCache = false
  } = config;

  const cleanDefaultBase = String(defaultTargetBase || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const limitVal = enableRateLimit ? Math.max(1, Number(maxRequestsPerMinute) || 60) : 0;

  return [
    '// Сгенерировано в PRISM v1.0 Worker Studio',
    `const ALLOWED_ORIGIN = ${JSON.stringify(allowedOrigin)};`,
    `const DEFAULT_TARGET_BASE = ${JSON.stringify(cleanDefaultBase)};`,
    `const RATE_LIMIT_PER_MIN = ${limitVal};`,
    `const ENABLE_RETRY = ${Boolean(enableRetry)};`,
    `const ENABLE_CACHE = ${Boolean(enableCache)};`,
    '',
    'const ipBuckets = new Map();',
    '',
    'function corsHeaders(origin) {',
    "  const allow = ALLOWED_ORIGIN === '*' ? '*' : (origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN);",
    '  return {',
    "    'Access-Control-Allow-Origin': allow,",
    "    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',",
    "    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, x-goog-api-key, anthropic-version, X-Prism-Target-Base',",
    "    'Access-Control-Max-Age': '86400'",
    '  };',
    '}',
    '',
    'function checkRateLimit(ip) {',
    '  if (!RATE_LIMIT_PER_MIN) return true;',
    '  const now = Date.now();',
    '  const entry = ipBuckets.get(ip) || { count: 0, resetAt: now + 60000 };',
    '  if (now > entry.resetAt) {',
    '    entry.count = 0;',
    '    entry.resetAt = now + 60000;',
    '  }',
    '  entry.count += 1;',
    '  ipBuckets.set(ip, entry);',
    '  return entry.count <= RATE_LIMIT_PER_MIN;',
    '}',
    '',
    'export default {',
    '  async fetch(request) {',
    "    const origin = request.headers.get('Origin') || '*';",
    "    if (request.method === 'OPTIONS') {",
    '      return new Response(null, { status: 204, headers: corsHeaders(origin) });',
    '    }',
    '',
    "    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';",
    '    if (!checkRateLimit(clientIp)) {',
    "      return new Response(JSON.stringify({ error: 'Rate limit exceeded in PRISM Worker' }), {",
    '        status: 429,',
    "        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }",
    '      });',
    '    }',
    '',
    '    const url = new URL(request.url);',
    "    const rawBase = request.headers.get('X-Prism-Target-Base') || DEFAULT_TARGET_BASE;",
    "    const targetBase = rawBase.replace(new RegExp('/+$'), '');",
    '    const upstreamUrl = targetBase + url.pathname + url.search;',
    '',
    '    const headers = new Headers(request.headers);',
    "    headers.delete('Host');",
    "    headers.delete('Origin');",
    "    headers.delete('Referer');",
    "    headers.delete('X-Prism-Target-Base');",
    '',
    '    const init = {',
    '      method: request.method,',
    '      headers,',
    "      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer()",
    '    };',
    '',
    "    if (ENABLE_CACHE && request.method === 'GET') {",
    '      const cache = caches.default;',
    '      const cached = await cache.match(upstreamUrl);',
    '      if (cached) {',
    '        const resHeaders = new Headers(cached.headers);',
    '        Object.entries(corsHeaders(origin)).forEach(([k, v]) => resHeaders.set(k, v));',
    '        return new Response(cached.body, { status: cached.status, headers: resHeaders });',
    '      }',
    '    }',
    '',
    '    let response;',
    '    const maxAttempts = ENABLE_RETRY ? 2 : 1;',
    '    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {',
    '      response = await fetch(upstreamUrl, init);',
    '      if (![429, 502, 503].includes(response.status) || attempt === maxAttempts) {',
    '        break;',
    '      }',
    '      await new Promise((r) => setTimeout(r, 500 * attempt));',
    '    }',
    '',
    '    const outHeaders = new Headers(response.headers);',
    '    Object.entries(corsHeaders(origin)).forEach(([k, v]) => outHeaders.set(k, v));',
    '',
    '    return new Response(response.body, {',
    '      status: response.status,',
    '      statusText: response.statusText,',
    '      headers: outHeaders',
    '    });',
    '  }',
    '};'
  ].join(String.fromCharCode(10));
}

export function validateWorkerScriptSyntax(scriptCode) {
  const code = String(scriptCode || '').trim();
  if (!code) {
    return { valid: false, error: 'Код скрипта воркера пуст.' };
  }
  if (!/export\s+default\s*\{[\s\S]*fetch\s*\(/.test(code)) {
    return { valid: false, error: 'Скрипт должен экспортировать объект по умолчанию с методом fetch(request).' };
  }
  try {
    const withoutExport = code.replace(/export\s+default\s+/, 'const __worker = ');
    new Function(withoutExport);
    return { valid: true };
  } catch (err) {
    return { valid: false, error: `Синтаксическая ошибка: ${err.message}` };
  }
}

export const validateWorkerJsSyntax = validateWorkerScriptSyntax;

export async function deployWorkerViaProxy(options) {
  const {
    accountId,
    apiToken,
    scriptName,
    scriptContent,
    proxyWorkerUrl,
    fetchImpl = globalThis.fetch.bind(globalThis)
  } = options;

  if (!accountId || !apiToken || !scriptName) {
    throw new Error('Укажите Account ID, API Token и имя скрипта воркера.');
  }
  if (!proxyWorkerUrl) {
    throw new Error('Для обхода CORS api.cloudflare.com укажите URL активного базового воркер-прокси.');
  }

  const cleanProxy = String(proxyWorkerUrl).replace(/\/+$/, '');
  const endpoint = `${cleanProxy}/client/v4/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`;

  const formData = new FormData();
  formData.append(
    'metadata',
    new Blob([JSON.stringify({ main_module: 'worker.js', compatibility_date: '2026-01-01' })], {
      type: 'application/json'
    })
  );
  formData.append(
    'worker.js',
    new Blob([scriptContent], { type: 'application/javascript+module' }),
    'worker.js'
  );

  const response = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'X-Prism-Target-Base': 'https://api.cloudflare.com'
    },
    body: formData
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    const msg = data.errors?.[0]?.message || `HTTP ${response.status}`;
    throw new Error(`Ошибка деплоя Cloudflare Worker: ${msg}`);
  }

  return {
    ok: true,
    scriptName,
    result: data.result
  };
}

export const deployCloudflareWorkerViaProxy = deployWorkerViaProxy;
