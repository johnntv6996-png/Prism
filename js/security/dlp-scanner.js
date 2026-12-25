/**
 * @fileoverview DLP-сканер утечек секретов перед экспортом или публикацией (ТЗ 11).
 * @module security/dlp-scanner
 */

const SECRET_PATTERNS = [
  { name: 'OpenAI / Secret Key (sk-...)', regex: new RegExp('\\bsk-[a-zA-Z0-9_-]{12,}\\b', 'g') },
  { name: 'Google API Key (AIza...)', regex: new RegExp('\\bAIza[0-9A-Za-z_-]{20,}\\b', 'g') },
  { name: 'GitHub Token (ghp_/gho_/github_pat_)', regex: new RegExp('\\b(?:ghp|gho|ghu|ghs|github_pat)_[a-zA-Z0-9_]{16,}\\b', 'g') },
  { name: 'Anthropic API Key (sk-ant-...)', regex: new RegExp('\\bsk-ant-[a-zA-Z0-9_-]{16,}\\b', 'g') },
  { name: 'Bearer Token', regex: new RegExp('\\bBearer\\s+[a-zA-Z0-9._-]{16,}\\b', 'gi') },
  { name: 'Private Key PEM', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g }
];

const SENSITIVE_KEY_NAMES = /^(apiKey|apiKeys|token|accessToken|githubToken|masterPassword|secret|password|cipherText)$/i;

export function scanForSecretLeaks(input) {
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  const findings = [];

  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    let match;
    while ((match = rule.regex.exec(text)) !== null) {
      const raw = match[0];
      const preview = raw.length > 10 ? `${raw.slice(0, 6)}••••${raw.slice(-4)}` : '••••';
      findings.push({ type: rule.name, preview });
    }
  }

  return {
    hasLeaks: findings.length > 0,
    findings
  };
}

export function redactSecretsInText(text) {
  let result = String(text ?? '');
  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    result = result.replace(rule.regex, '[REDACTED_SECRET]');
  }
  return result;
}

export function deepStripSecrets(value) {
  if (typeof value === 'string') {
    return redactSecretsInText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepStripSecrets(item));
  }
  if (value && typeof value === 'object') {
    const cleanObj = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_NAMES.test(k)) {
        continue;
      }
      cleanObj[k] = deepStripSecrets(v);
    }
    return cleanObj;
  }
  return value;
}

export const redactSecretsDeep = deepStripSecrets;
