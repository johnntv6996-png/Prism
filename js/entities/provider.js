// ==========================================
// СУЩНОСТЬ: ПРОВАЙДЕР И МОДЕЛЬ (ТЗ 3.1, 3.2)
// ==========================================

export function createProvider(data = {}) {
  return {
    id: data.id || 'prov_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: String(data.name || 'Новый провайдер').trim(),
    baseUrl: String(data.baseUrl || '').trim().replace(/\/+$/, ''),
    apiKey: String(data.apiKey || '').trim(),
    headers: Array.isArray(data.headers) ? data.headers : [], // [{ key, value }]
    timeoutSec: Math.max(5, Number(data.timeoutSec) || 60)
  };
}

export function createModel(data = {}) {
  const defaultExts = ['.js', '.html', '.css', '.json', '.txt', '.md'];
  return {
    id: data.id || 'mod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    providerId: data.providerId || '',
    modelId: String(data.modelId || '').trim(), // например: gemini-2.5-pro, glm-4-plus
    title: String(data.title || data.modelId || 'Модель').trim(),
    streaming: data.streaming !== false,
    supportedExtensions: Array.isArray(data.supportedExtensions) ? data.supportedExtensions : defaultExts
  };
}

