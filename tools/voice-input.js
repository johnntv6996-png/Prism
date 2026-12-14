// ==========================================
// ГОЛОСОВОЙ ВВОД
// ==========================================

import { toast } from '/Prism/tools/toast.js';

export function startVoiceInput(onText) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    toast('Голосовой ввод не поддерживается этим браузером.', 'error');
    return;
  }
  const rec = new SpeechRec();
  rec.lang = 'ru-RU';
  rec.onstart = () => toast('Слушаю...');
  rec.onerror = (e) => toast(`Ошибка голосового ввода: ${e.error}`, 'error');
  rec.onresult = (e) => {
    const transcript = e.results?.[0]?.[0]?.transcript || '';
    if (transcript && onText) onText(transcript);
  };
  rec.start();
} 
