import { Storage } from '../core/storage.js';
import { ProjectFS } from '../core/project_fs.js';

export function renderDataAccordion() {
  return `
    <details class="acc-block">
      <summary class="acc-head">4. Данные, экспорт и сброс</summary>
      <div class="acc-body">
        <label class="row-group" style="font-size:12px;">
          <input type="checkbox" id="chkExportKeys" checked style="width:auto;" />
          Включать API-ключи и GitHub-токен при экспорте JSON
        </label>
        <div class="row-group" style="margin-top:6px;">
          <button class="small" id="btnCfgExport">⬇️ Экспорт JSON</button>
          <button class="small" id="btnCfgImport">⬆️ Импорт JSON</button>
          <input type="file" id="hiddenCfgFile" accept=".json" hidden />
          <button class="small success" id="btnBundleZip">📦 Скачать ZIP проекта</button>
        </div>
        <button class="small danger" id="btnFactoryReset" style="margin-top:8px;">⚠️ Сбросить все настройки по умолчанию</button>
      </div>
    </details>
  `;
}

export function bindDataEvents(container, saveAll, rerender) {
  container.querySelector('#btnCfgExport').onclick = () => {
    if (saveAll) saveAll();
    Storage.exportJson(container.querySelector('#chkExportKeys').checked);
  };

  container.querySelector('#btnCfgImport').onclick = () => container.querySelector('#hiddenCfgFile').click();
  container.querySelector('#hiddenCfgFile').onchange = async (e) => {
    if (e.target.files[0]) {
      await Storage.importJson(e.target.files[0]);
      rerender();
      alert('Настройки импортированы!');
    }
  };

  container.querySelector('#btnBundleZip').onclick = () => ProjectFS.downloadZip().catch((e) => alert(e.message));

  container.querySelector('#btnFactoryReset').onclick = () => {
    if (confirm('Точно сбросить все настройки, ключи и проекты до заводских?')) {
      Storage.reset();
      rerender();
    }
  };
}
