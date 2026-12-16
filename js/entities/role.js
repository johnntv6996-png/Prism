// ==========================================
// СУЩНОСТЬ: РОЛЬ / ПРЕСЕТ ПРОМПТА (ТЗ 4.1)
// ==========================================

export function createRole(data = {}) {
  return {
    id: data.id || 'role_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name: String(data.name || 'Новая роль').trim(),
    category: String(data.category || 'Общее').trim(),
    corePrompt: String(data.corePrompt || '').trim(),
    formatRules: String(data.formatRules || '').trim()
  };
}

