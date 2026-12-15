// ==========================================
// СТРАНИЦА: НАСТРОЙКИ (ГЛАВНЫЙ ФАЙЛ)
// ==========================================

import { $ } from '../tools/dom.js';
import { openModal } from '../components/modal.js';
import { createTabs } from '../components/tabs.js';
import { renderProviders, bindProviders } from './providers.js';
import { renderRules, bindRules } from './rules.js';
import { renderGithub, bindGithub } from './github.js';
import { renderData, bindData } from './data.js';

const TABS = ['Провайдеры', 'Правила', 'GitHub', 'Данные'];
let activeTab = 0;

export const SettingsPage = {
  init() {
    const btn = $('btnSettings');
    if (!btn) return;

    btn.onclick = () => {
      this.open();
    };

    const modal = $('settingsModal');
    if (modal) {
      const closeBtn = modal.querySelector('[data-close-modal]');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          if (window.__updateTopSelectors) window.__updateTopSelectors();
        });
      }
    }
  },

  open() {
    const body = $('settingsModalBody');
    if (!body) return;

    body.innerHTML = '';
    const tabsContainer = $('settingsTabs');
    if (!tabsContainer) return;

    tabsContainer.innerHTML = '';
    tabsContainer.style.justifyContent = 'center';

    const tabs = createTabs({
      tabs: TABS,
      active: activeTab,
      onChange: (i) => {
        activeTab = i;
        this.renderTab();
      }
    });
    tabs.style.maxWidth = '760px';
    tabs.style.width = '100%';
    tabsContainer.appendChild(tabs);

    this.renderTab();
    openModal('settingsModal');
  },

  renderTab() {
    const body = $('settingsModalBody');
    if (!body) return;
    body.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.className = 'settings-wrap';
    wrap.style.cssText = 'width:100%; max-width:760px; margin:0 auto; display:flex; flex-direction:column; gap:12px;';

    if (activeTab === 0) {
      wrap.appendChild(renderProviders());
      bindProviders(wrap);
    } else if (activeTab === 1) {
      wrap.appendChild(renderRules());
      bindRules(wrap);
    } else if (activeTab === 2) {
      wrap.appendChild(renderGithub());
      bindGithub(wrap);
    } else if (activeTab === 3) {
      wrap.appendChild(renderData());
      bindData(wrap);
    }

    body.appendChild(wrap);
  }
};
