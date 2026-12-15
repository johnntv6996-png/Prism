// ==========================================
// ВКЛАДКА: ДАННЫЕ
// ==========================================

import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project-fs.js';
import { toast } from '../tools/toast.js';
import { dialogConfirm } from '../components/dialog.js';
import { createCard } from '../components/card.js';
import { createIconButton } from '../components/button.js';

export function renderData() {
  const container = document.createElement('div');
  container.style.cssText = 'display:flex; flex-direction:column; gap:12px;';

  const exportCard = document.createElement('div');
  exportCard.className = 'card';
  exportCard.innerHTML = `
    <div class="card-row">
      <div class="card-info">
        <div class="card-title">Экспорт конфигурации</div>
        <div class="card-sub">Скачать JSON со всеми настройками и проектами</div>
      </div>
      <div class="card-actions">
        <button type="button" class="btn btn-primary" id="btnExportCfg">📥 Экспорт JSON</button>
      </div>
    </div>
    <label class="row-group" style="margin-top:10px; padding-top:10px; border-top:1px solid var(--border); cursor:pointer; font-size:12.5px; color:var(--text-muted);">
      <input type="checkbox" id="chkIncludeSecrets" style="width:auto;" /> Включить API-ключи и GitHub Token в файл резервной копии
    </label>
  `;
  exportCard.querySelector('#btnExportCfg').onclick = () => {
    const withSecrets = exportCard.querySelector('#chkIncludeSecrets').checked;
    Storage.exportJson(withSecrets);
    toast(withSecrets ? 'Экспортировано вместе с ключами' : 'Экспортировано (без ключей)', 'success');
  };
  container.appendChild(exportCard);

  container.appendChild(createCard({
    title: 'Импорт конфигурации',
    subtitle: 'Восстановить настройки и проекты из JSON-файла',
    actions: [createIconButton({ icon: 'upload', title: 'Импорт', onClick: () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.onchange = async (e) => {
        if (e.target.files[0]) {
          try {
            await Storage.importJson(e.target.files[0]);
            toast('Настройки импортированы!', 'success');
            setTimeout(() => location.reload(), 900);
          } catch (err) {
            toast(`Ошибка импорта: ${err.message}`, 'error');
          }
        }
      };
      input.click();
    }})]
  }));

  container.appendChild(createCard({
    title: 'Скачать ZIP проекта',
    subtitle: 'Все файлы проекта, workspace и бэкапы',
    actions: [createIconButton({ icon: 'download', title: 'ZIP', onClick: () => {
      ProjectFS.downloadZip().catch(e => toast(e.message, 'error'));
    }})]
  }));

  container.appendChild(createCard({
    title: 'Сбросить всё',
    subtitle: 'Удалить все настройки, ключи, чаты и проекты',
    actions: [createIconButton({ icon: 'warning', title: 'Сброс', onClick: async () => {
      if (await dialogConfirm('Точно сбросить ВСЁ до заводских настроек?', { danger: true, okText: 'Сбросить' })) {
        Storage.reset();
        localStorage.removeItem('prism_chats_v1');
        toast('Приложение сброшено', 'success');
        setTimeout(() => location.reload(), 900);
      }
    }})]
  }));

  return container;
}

export function bindData(container) {}
