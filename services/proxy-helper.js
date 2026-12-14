// ==========================================
// ПОМОЩНИК ДЛЯ CORS-ПРОКСИ
// ==========================================

import { Storage } from '/Prism/core/storage.js';

export function resolveEndpoint(provider, path) {
  const cleanBase = provider.baseUrl.replace(/\/+$/, '');
  const targetUrl = `${cleanBase}${path}`;
  const proxyUrl = (Storage.state.corsProxy || '').trim().replace(/\/+$/, '');

  if (provider.useProxy && proxyUrl) {
    return `${proxyUrl}/?url=${encodeURIComponent(targetUrl)}`;
  }
  return targetUrl;
} 
