// ==========================================
// УПРАВЛЕНИЕ ТЕМОЙ
// ==========================================

const KEY = 'prism_theme';
const MODES = ['auto', 'dark', 'light'];

export const THEME_LABEL = {
  auto: '🌓 Тема: авто',
  dark: '🌙 Тема: тёмная',
  light: '☀️ Тема: светлая'
};

const META = { dark: '#0f1012', light: '#fafafb' };

export function getTheme() {
  const t = localStorage.getItem(KEY);
  return MODES.includes(t) ? t : 'dark';
}

export function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const dark = mode === 'auto' ? !window.matchMedia('(prefers-color-scheme: light)').matches : mode === 'dark';
    meta.setAttribute('content', dark ? META.dark : META.light);
  }
}

export function cycleTheme() {
  const next = MODES[(MODES.indexOf(getTheme()) + 1) % MODES.length];
  localStorage.setItem(KEY, next);
  applyTheme(next);
  return next;
} 
