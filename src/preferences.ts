export type Theme = 'light' | 'dark';
export const MIN_HISTORY_WIDTH = 260;
export const MAX_HISTORY_WIDTH = 420;
export const DEFAULT_HISTORY_WIDTH = 326;
export function readPreference(key: string) {
  try { return window.localStorage.getItem('clipbridge.' + key); }
  catch { return null; }
}
export function savePreference(key: string, value: string) {
  try { window.localStorage.setItem('clipbridge.' + key, value); }
  catch { /* Managed browsers may disable storage: use session preferences. */ }
}
export function initialTheme(): Theme {
  const value = readPreference('theme');
  return value === 'light' || value === 'dark' ? value : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
export function clampWidth(width: number) { return Math.min(MAX_HISTORY_WIDTH, Math.max(MIN_HISTORY_WIDTH, Math.round(width))); }
export function initialHistoryWidth() {
  const raw = readPreference('historyWidth');
  const number = raw === null ? DEFAULT_HISTORY_WIDTH : Number(raw);
  return Number.isFinite(number) ? clampWidth(number) : DEFAULT_HISTORY_WIDTH;
}
