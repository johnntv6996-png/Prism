// ==========================================
// СУЩНОСТЬ: ЧЕКПОИНТ / ВЕХА ДИАЛОГА (ТЗ 7.2)
// ==========================================

export function createCheckpoint(data = {}) {
  return {
    id: data.id || 'cp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    title: String(data.title || 'Контрольная точка').trim(),
    summary: String(data.summary || '').trim(),
    messageId: data.messageId || null, // ID последнего сообщения на момент фиксации
    time: data.time || new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
    timestamp: data.timestamp || Date.now()
  };
}

