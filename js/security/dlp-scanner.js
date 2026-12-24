/**
 * @fileoverview DLP-сканер утечек API-ключей и токенов перед экспортом или публикацией (ТЗ 11, 15).
 * @module security/dlp-scanner
 */

const SECRET_PATTERNS = [
  { name: 'OpenAI / Secret Key (sk-...)', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g },
  { name: 'Google API Key (AIza...)', regex: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { name: 'GitHub Token (ghp_/gho_/github_pat_)', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: 'Anthropic API Key (sk-ant-...)', regex: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'Bearer Token', regex: /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi },
  { name: 'PEM Private Key', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g }
];

export function scanForSecretLeaks(input) {
  const serialized = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  const findings = [];

  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    let match;
    while ((match = rule.regex.exec(serialized)) !== null) {
      const raw = match[0];
      const preview = raw.length > 10 ? `${raw.slice(0, 6)}••••${raw.slice(-4)}` : '••••';
      findings.push({
        type: rule.name,
        preview,
        index: match.index
      });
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
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(apiKey|apiKeys|token|secret|password|masterPassword|vault_secrets)$/i.test(k)) {
        continue;
      }
      clean[k] = deepStripSecrets(v);
    }
    return clean;
  }
  return value;
}
