// Dark unless this browser chose light. The system setting does not decide.

import { useEffect, useState } from 'preact/hooks';

export type Theme = 'dark' | 'light';
const KEY = 'hyvault.theme';
const PAGE: Record<Theme, string> = { dark: '#100e12', light: '#f8f3eb' };
const listeners = new Set<(t: Theme) => void>();
let current: Theme = 'dark';

function apply(theme: Theme) {
  current = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', PAGE[theme]);
  document.querySelector('meta[name=color-scheme]')?.setAttribute('content', theme);
}

export function loadTheme() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* Storage is optional. */ }
  apply(saved === 'light' ? 'light' : 'dark');
}

export function setTheme(theme: Theme) {
  apply(theme);
  try { localStorage.setItem(KEY, theme); } catch { /* Kept until the page closes. */ }
  for (const tell of listeners) tell(theme);
}

export function useTheme(): Theme {
  const [theme, set] = useState(current);
  useEffect(() => {
    listeners.add(set);
    return () => { listeners.delete(set); };
  }, []);
  return theme;
}
