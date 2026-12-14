// ==========================================
// ИСТОРИЯ КОММИТОВ GITHUB
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ghRequest } from '/Prism/services/github-core.js';

export async function getBranchCommits() {
  const { repo, branch } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');

  const targetBranch = branch || 'main';
  const list = await ghRequest(`/repos/${repo}/commits?sha=${targetBranch}&per_page=15`);

  if (!Array.isArray(list)) {
    throw new Error('GitHub вернул неверный формат истории коммитов.');
  }

  return list.map((c) => ({
    sha: c.sha,
    shortSha: c.sha.slice(0, 7),
    message: c.commit?.message || 'Без описания',
    date: c.commit?.author?.date
      ? new Date(c.commit.author.date).toLocaleString('ru-RU')
      : 'Неизвестно'
  }));
}

export async function rollbackBranchTo(targetSha) {
  const { repo, branch } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');
  const targetBranch = branch || 'main';

  try {
    const refData = await ghRequest(`/repos/${repo}/git/ref/heads/${targetBranch}`);
    const currentSha = refData.object.sha;

    const targetCommit = await ghRequest(`/repos/${repo}/git/commits/${targetSha}`);

    const rollbackCommit = await ghRequest(`/repos/${repo}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({
        message: `Rollback to ${targetSha.slice(0, 7)} via Prism`,
        tree: targetCommit.tree.sha,
        parents: [currentSha]
      })
    });

    await ghRequest(`/repos/${repo}/git/refs/heads/${targetBranch}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: rollbackCommit.sha })
    });

    return rollbackCommit.sha.slice(0, 7);
  } catch (e) {
    if (e.message.includes('404')) {
      throw new Error(`Ветка "${targetBranch}" не найдена на GitHub. Проверьте настройки.`);
    }
    throw e;
  }
}