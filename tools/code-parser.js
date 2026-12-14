// ==========================================
// ПАРСЕР КОДА (ИЗВЛЕЧЕНИЕ ФАЙЛОВ ИЗ ОТВЕТА ИИ)
// ==========================================

export function extractFiles(text) {
  const regex = /### ФАЙЛ:\s*([^\n]+)\n```[a-zA-Z0-9_-]*\n([\s\S]*?)```/gi;
  const files = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    files.push({
      path: match[1].trim().replace(/^\/+/, ''),
      content: match[2].trim()
    });
  }
  return files;
}

export function stripCodeBlocks(text) {
  return text.replace(/### ФАЙЛ:[^\n]+\n```[\s\S]*?```/g, '').trim();
} 
