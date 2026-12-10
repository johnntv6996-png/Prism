import { Storage } from '../core/storage.js';
import { ghRequest } from './github_core.js';

export async function getBranchCommits() {
  const { repo, branch } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');
  const list = await ghRequest(`/repos/${repo}/commits?sha=${branch || 'main'}&per_page=15`);
  return list.map((c) => ({
    sha: c.sha,
    shortSha: c.sha.slice(0, 7),
    message: c.commit.message,
    date: new Date(c.commit.author?.date).toLocaleString('ru-RU')
  }));
}

export async function rollbackBranchTo(targetSha) {
  const { repo, branch } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');
  const targetBranch = branch || 'main';

  const refData = await ghRequest(`/repos/${repo}/git/ref/heads/${targetBranch}`);
  const currentSha = refData.object.sha;
  const targetCommit = await ghRequest(`/repos/${repo}/git/commits/${targetSha}`);

  const rollbackCommit = await ghRequest(`/repos/${repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: `Rollback to ${targetSha.slice(0, 7)} via AI Aggregator`,
      tree: targetCommit.tree.sha,
      parents: [currentSha]
    })
  });

  await ghRequest(`/repos/${repo}/git/refs/heads/${targetBranch}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: rollbackCommit.sha })
  });

  return rollbackCommit.sha.slice(0, 7);
}
