import { Storage } from '../core/storage.js';

const GH_API = atob('aHR0cHM6Ly9hcGkuZ2l0aHViLmNvbQ==');

export async function ghRequest(endpoint, options = {}) {
  const token = Storage.state.github.token;
  if (!token) throw new Error('Не указан GitHub Token.');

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
    const err = await res.json().catch(() => ({}));
    throw new Error(`GitHub (${res.status}): ${err.message || res.statusText}`);
  }
  return res.json();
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
