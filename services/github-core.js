// ==========================================
// БАЗОВЫЕ ЗАПРОСЫ К GITHUB API
// ==========================================

import { Storage } from '/Prism/core/storage.js';

const GH_API = 'https://api.github.com';

export async function ghRequest(endpoint, options = {}) {
  const token = Storage.state.github.token;
  if (!token) throw new Error('Не указан GitHub Token. Откройте Настройки → GitHub.');

  const res = await fetch(`${GH_API}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {})
    }
  });

  if (!res.ok) {
    let errMsg = res.statusText;
    try {
      const err = await res.json();
      errMsg = err.message || errMsg;
    } catch {}

    if (res.status === 401) throw new Error('Ошибка авторизации (401): Токен недействителен или истек.');
    if (res.status === 403 && errMsg.includes('rate limit')) throw new Error('Превышен лимит запросов к GitHub (403). Подождите немного.');
    if (res.status === 404) throw new Error('Не найдено (404): Проверьте правильность имени репозитория или ветки.');
    if (res.status === 409) throw new Error('Конфликт (409): Возможно, ветка была изменена кем-то другим.');

    throw new Error(`GitHub API (${res.status}): ${errMsg}`);
  }

  const text = await res.text();
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Ошибка парсинга ответа от GitHub. Возможно, сервер вернул HTML вместо JSON.');
  }
}

export async function getUserRepos() {
  const list = await ghRequest('/user/repos?per_page=100&sort=updated');
  return list.map((r) => r.full_name);
}

export async function getRepoBranches(repo) {
  if (!repo) return [];
  const list = await ghRequest(`/repos/${repo}/branches?per_page=100`);
  return list.map((b) => b.name);
} 
