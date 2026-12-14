// ==========================================
// ВКЛАДКА: ДАННЫЕ
// ==========================================

import { Storage } from '/Prism/core/storage.js';
import { ProjectFS } from '/Prism/core/project-fs.js';
import { toast } from '/Prism/tools/toast.js';
import { dialogConfirm } from '/Prism/components/dialog.js';
import { createCard } from '/Prism/components/card.js';
import { createIconButton } from '/Prism/components/button.js';

export function renderData() {
  const container = document.createElement('div');
  container.className = 'data-container';

  container.appendChild(createCard({
    title: 'Экспорт настроек',
    subtitle: 'Скачать JSON со всеми настройками',
    actions: [createIconButton({ icon: 'download', title: 'Экспорт', onClick: () => {
      Storage.exportJson(false);
      toast('Конфигурация экспортирована', 'success');
    }})]
  }));

  const importCard = createCard({
    title: 'Импорт настроек',
    subtitle: 'Загрузить JSON-файл',
    actions: [createIconButton({ icon: 'upload', title: 'Импорт', onClick: () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.onchange = async (e) => {
        if (e.target.files[0]) {
          try {
            await Storage.importJson(e.target.files[0]);
            toast('Настройки импортированы!', 'success');
            setTimeout(() => location.reload(), 1000);
          } catch (err) {
            toast(`Ошибка импорта: ${err.message}`, 'error');
          }
        }
      };
      input.click();
    }})]
  });
  container.appendChild(importCard);

  container.appendChild(createCard({
    title: 'Скачать ZIP проекта',
    subtitle: 'Все файлы, workspace и бэкапы',
    actions: [createIconButton({ icon: 'download', title: 'ZIP', onClick: () => {
      ProjectFS.downloadZip().catch(e => toast(e.message, 'error'));
    }})]
  }));

  container.appendChild(createCard({
    title: 'Сбросить всё',
    subtitle: 'Удалить все настройки, ключи и проекты',
    actions: [createIconButton({ icon: 'warning', title: 'Сброс', onClick: async () => {
      if (await dialogConfirm('Точно сбросить ВСЁ до заводских настроек?', { danger: true, okText: 'Сбросить' })) {
        Storage.reset();
        toast('Настройки сброшены', 'success');
        setTimeout(() => location.reload(), 1000);
      }
    }})]
  }));

  return container;
}

export function bindData(container) {
  // Всё привязано при создании
} 
