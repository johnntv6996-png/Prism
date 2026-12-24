/**
 * @fileoverview DLP-сканер утечек секретов перед экспортом или публикацией в GitHub Gist (ТЗ 11, 15).
 * @module security/dlp-scanner
 */

const SECRET_PATTERNS = [
  { name: 'OpenAI / Generic sk- Key', regex: /sk-[a-zA-Z0-9_-]{16,}/g },
  { name: 'Google AIza Key', regex: /AIza[0-9A-Za-z_-]{25,}/g },
  { name: 'GitHub Personal Token (ghp_/github_pat_)', regex: /(?:ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})/g },
  { name: 'Anthropic API Key', regex: /sk-ant-[a-zA-Z0-9_-]{16,}/g },
  { name: 'Bearer Authorization Header', regex: /Bearer\s+[a-zA-Z0-9._-]{16,}/gi },
  { name: 'Private Key Block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g }
];

/**
 * Сканирует произвольный объект или строку на наличие утечек API-ключей и токенов.
 * @param {any} payload
 * @returns {{ clean: boolean, findings: Array<{ type: string, preview: string }> }}
 */
export function scanForSecretLeaks(payload) {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  const findings = [];

  for (const rule of SECRET_PATTERNS) {
    const matches = serialized.match(rule.regex) || [];
    for (const match of matches) {
      const preview = match.length > 10 ? `${match.slice(0, 5)}••••${match.slice(-4)}` : '••••';
      findings.push({ type: rule.name, preview });
    }
  }

  return {
    clean: findings.length === 0,
    findings
  };
}

/**
 * Принудительно очищает объект экспорта от полей секретов и маскирует найденные токены.
 * @param {any} data
 * @returns {any}
 */
export function redactSecretsDeep(data) {
  if (typeof data === 'string') {
    let out = data;
    for (const rule of SECRET_PATTERNS) {
      out = out.replace(rule.regex, '[REDACTED_SECRET]');
    }
    return out;
  }
  if (Array.isArray(data)) {
    return data.map(redactSecretsDeep);
  }
  if (data && typeof data === 'object') {
    const copy = {};
    for (const [k, v] of Object.entries(data)) {
      if (/^(apiKey|apiKeys|token|githubToken|masterPassword|vault_secrets)$/i.test(k)) {
        continue;
      }
      copy[k] = redactSecretsDeep(v);
    }
    return copy;
  }
  return data;
}
