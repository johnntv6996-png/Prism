// ==========================================
// СИНХРОНИЗАЦИЯ С GITHUB (PULL / PUSH)
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ProjectFS } from '/Prism/core/project-fs.js';
import { ghRequest } from '/Prism/services/github-core.js';

const TEXT_EXTS = new Set(['.html', '.css', '.js', '.json', '.md', '.txt', '.py', '.svg', '.bat']);

export async function pullRepoTree(commitSha = null) {
  const { repo, branch, rootPath } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');
  const ref = commitSha || branch || 'main';
  const prefix = rootPath ? rootPath.replace(/^\/+|\/+$/g, '') + '/' : '';

  const commit = await ghRequest(`/repos/${repo}/git/commits/${ref}`).catch(async () => {
    const refData = await ghRequest(`/repos/${repo}/git/ref/heads/${ref}`);
    return ghRequest(`/repos/${repo}/git/commits/${refData.object.sha}`);
  });

  const treeData = await ghRequest(`/repos/${repo}/git/trees/${commit.tree.sha}?recursive=1`);
  let count = 0;

  for (const item of treeData.tree) {
    if (item.type !== 'blob') continue;
    if (prefix && !item.path.startsWith(prefix)) continue;

    const relPath = prefix ? item.path.slice(prefix.length) : item.path;
    const ext = relPath.slice(relPath.lastIndexOf('.')).toLowerCase();
    if (!TEXT_EXTS.has(ext)) continue;

    const blob = await ghRequest(`/repos/${repo}/git/blobs/${item.sha}`);
    const base64 = blob.content.replace(/\n/g, '');
    const binaryStr = atob(base64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const decoded = new TextDecoder('utf-8').decode(bytes);

    ProjectFS.saveToProject(relPath, decoded, true);
    count++;
  }
  return count;
}

export async function pushWorkspaceAtomically(message = 'Update from Prism') {
  const { repo, branch, rootPath } = Storage.state.github;
  if (!repo) throw new Error('Выберите репозиторий.');
  const targetBranch = branch || 'main';
  const prefix = rootPath ? rootPath.replace(/^\/+|\/+$/g, '') + '/' : '';

  const pName = Storage.state.activeProject;
  const files = Object.entries(Storage.state.workspace[pName] || {});
  if (!files.length) throw new Error('В рабочей папке (workspace) нет утвержденных файлов.');

  const refData = await ghRequest(`/repos/${repo}/git/ref/heads/${targetBranch}`);
  const headSha = refData.object.sha;
  const headCommit = await ghRequest(`/repos/${repo}/git/commits/${headSha}`);

  const tree = files.map(([path, content]) => ({
    path: `${prefix}${path}`,
    mode: '100644',
    type: 'blob',
    content
  }));

  const newTree = await ghRequest(`/repos/${repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ base_tree: headCommit.tree.sha, tree })
  });

  const newCommit = await ghRequest(`/repos/${repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message, tree: newTree.sha, parents: [headSha] })
  });

  await ghRequest(`/repos/${repo}/git/refs/heads/${targetBranch}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: newCommit.sha })
  });

  return newCommit.sha.slice(0, 7);
} 
