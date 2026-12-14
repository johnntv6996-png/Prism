// ==========================================
// СТРАНИЦА: ПРЕДПРОСМОТР
// ==========================================

import { buildSandboxHtml } from '/Prism/tools/sandbox.js';
import { $ } from '/Prism/tools/dom.js';
import { openModal, closeModal } from '/Prism/components/modal.js';

let lastPreviewError = '';

export const PreviewPage = {
  init() {
    const btn = $('btnPreview');
    if (!btn) return;

    btn.onclick = () => {
      lastPreviewError = '';
      const errBox = $('previewErrorBox');
      if (errBox) errBox.style.display = 'none';
      const frame = $('previewFrame');
      if (frame) frame.srcdoc = buildSandboxHtml('projects');
      openModal('previewModal');
    };

    const toggleBtn = $('btnToggleMobile');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        const frame = $('previewFrame');
        if (frame) frame.classList.toggle('mobile');
      };
    }

    const fixBtn = $('btnFixError');
    if (fixBtn) {
      fixBtn.onclick = () => {
        closeModal('previewModal');
        const chatPage = window.__chatPage;
        if (chatPage) {
          chatPage.handleSend(`В песочнице возникла ошибка JS: "${lastPreviewError}". Исправь её в файлах проекта.`);
        }
      };
    }

    window.addEventListener('message', (e) => {
      if (e.data?.type === 'PREVIEW_ERROR') {
        lastPreviewError = e.data.error;
        const errText = $('previewErrorText');
        const errBox = $('previewErrorBox');
        if (errText) errText.textContent = lastPreviewError;
        if (errBox) errBox.style.display = 'flex';
      }
    });
  }
}; 
