import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';
import { ChatStore } from '../core/chat_store.js';
import { extractFiles, stripCodeBlocks } from '../tools/code_parser.js';
import { buildDiffHtml } from '../tools/diff_engine.js';
import { pushWorkspaceAtomically } from '../services/github_sync.js';
import { $, escapeHtml } from './dom.js';

export const ChatUI = {
  renderAll(onFilesUpdated) {
    const chat = ChatStore.active();
    $('chatArea').innerHTML = '';
    chat.messages.forEach((m) => this.append(m, onFilesUpdated));
  },

  append(msg, onFilesUpdated) {
    const card = document.createElement('div');
    card.className = `msg ${msg.roleClass}`;
    const files = extractFiles(msg.text);
    const cleanText = stripCodeBlocks(msg.text);

    card.innerHTML = `
      <div class="msg-header"><span>${escapeHtml(msg.title)}</span><span>${msg.time}</span></div>
      <div class="msg-body">${escapeHtml(cleanText || (files.length ? 'Сгенерированы файлы:' : msg.text))}</div>
    `;

    files.forEach((f) => {
      const fBox = document.createElement('div');
      fBox.className = 'file-card';
      fBox.innerHTML = `
        <div class="file-card-head">
          <span>${escapeHtml(f.path)}</span>
          <div class="row-group">
            <button class="small btn-diff">Diff</button>
            <button class="small btn-draft">В проект</button>
            <button class="small success btn-approve">Утвердить</button>
          </div>
        </div>
        <pre>${escapeHtml(f.content)}</pre>
      `;

      fBox.querySelector('.btn-diff').onclick = () => {
        const old = ProjectFS.active().files[f.path]?.content || '';
        $('diffBody').innerHTML = buildDiffHtml(old, f.content);
        $('diffModal').classList.add('open');
      };

      fBox.querySelector('.btn-draft').onclick = () => {
        ProjectFS.saveToProject(f.path, f.content, true);
        if (onFilesUpdated) onFilesUpdated();
        alert(`Сохранено в исходники: ${f.path}`);
      };

      fBox.querySelector('.btn-approve').onclick = async () => {
        ProjectFS.approveToWorkspace(f.path, f.content, msg.modelTitle || msg.title);
        if (onFilesUpdated) onFilesUpdated();

        if (Storage.state.github.autoPush && Storage.state.github.token && Storage.state.github.repo) {
          try {
            $('statusBar').textContent = '⏳ Авто-пуш на GitHub...';
            const sha = await pushWorkspaceAtomically(`Approve ${f.path}`);
            $('statusBar').textContent = `✅ Утверждено и отправлено на GitHub [${sha}]`;
          } catch (e) {
            alert(`Утверждено локально, но ошибка GitHub: ${e.message}`);
          }
        } else {
          alert(`Утверждено в workspace/${Storage.state.activeProject}/${f.path}`);
        }
      };

      card.appendChild(fBox);
    });

    $('chatArea').appendChild(card);
    $('chatArea').scrollTop = $('chatArea').scrollHeight;
  }
};
