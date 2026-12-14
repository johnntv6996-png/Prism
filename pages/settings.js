// ==========================================
// СТРАНИЦА: НАСТРОЙКИ (ГЛАВНЫЙ ФАЙЛ)
// ==========================================

import { $ } from '/Prism/tools/dom.js';
import { openModal } from '/Prism/components/modal.js';
import { createTabs } from '/Prism/components/tabs.js';
import { renderProviders, bindProviders } from '/Prism/pages/providers.js';
import { renderRules, bindRules } from '/Prism/pages/rules.js';
import { renderGithub, bindGithub } from '/Prism/pages/github.js';
import { renderData, bindData } from '/Prism/pages/data.js';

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

    // Очищаем старые вкладки, чтобы активный класс не «залипал»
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