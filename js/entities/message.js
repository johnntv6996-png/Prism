// ==========================================
// СУЩНОСТЬ: СООБЩЕНИЕ В ЛЕНТЕ (ТЗ 7.4, 8.2)
// ==========================================

export function createMessage(data = {}) {
  const now = new Date();
  return {
    id: data.id || 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    senderType: data.senderType || 'user', // 'user' | 'agent' | 'system'
    agentId: data.agentId || null,
    authorName: String(data.authorName || 'Пользователь'),
    roleName: String(data.roleName || ''),
    isJudge: Boolean(data.isJudge),
    content: String(data.content || ''),
    files: Array.isArray(data.files) ? data.files : [], // [{ name, ext, content }]
    time: data.time || now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    timestamp: data.timestamp || Date.now(),
    tokensEstimate: Number(data.tokensEstimate) || Math.ceil(String(data.content || '').length / 3.5),
    isArchived: Boolean(data.isArchived),
    transferredFromPrivate: Boolean(data.transferredFromPrivate)
  };
}

