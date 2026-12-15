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
  },

  open() {
    const body = $('settingsModalBody');
    if (!body) return;

    body.innerHTML = '';
    const tabsContainer = $('settingsTabs');
    if (!tabsContainer) return;

    tabsContainer.innerHTML = '';

    const tabs = createTabs({
      tabs: TABS,
      active: activeTab,
      onChange: (i) => {
        activeTab = i;
        this.renderTab();
      }
    });
    tabsContainer.appendChild(tabs);

    this.renderTab();
    openModal('settingsModal');
  },

  renderTab() {
    const body = $('settingsModalBody');
    if (!body) return;
    body.innerHTML = '';

    if (activeTab === 0) {
      body.appendChild(renderProviders());
      bindProviders(body);
    } else if (activeTab === 1) {
      body.appendChild(renderRules());
      bindRules(body);
    } else if (activeTab === 2) {
      body.appendChild(renderGithub());
      bindGithub(body);
    } else if (activeTab === 3) {
      body.appendChild(renderData());
      bindData(body);
    }
  }
};
