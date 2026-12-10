export function startVoiceInput(onText) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    alert('Голосовой ввод не поддерживается этим браузером.');
    return;
  }
  const rec = new SpeechRec();
  rec.lang = 'ru-RU';
  rec.onresult = (e) => {
    const transcript = e.results?.[0]?.[0]?.transcript || '';
    if (transcript && onText) onText(transcript);
  };
  rec.start();
}
