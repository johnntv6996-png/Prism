// ==========================================
// РОТАЦИЯ API-КЛЮЧЕЙ
// ==========================================

export const KeyHealth = {};
const pointers = {};

export const KeyRotator = {
  next(provider) {
    const keys = provider.apiKeys || [];
    if (!keys.length) throw new Error(`У "${provider.title}" не добавлены API-ключи.`);
    pointers[provider.id] = pointers[provider.id] || 0;
    const idx = pointers[provider.id] % keys.length;
    pointers[provider.id] = (idx + 1) % keys.length;
    return { key: keys[idx], idx };
  },

  mark(providerId, idx, status) {
    KeyHealth[`${providerId}_${idx}`] = status;
  },

  status(providerId, idx) {
    return KeyHealth[`${providerId}_${idx}`] || 'ok';
  }
};