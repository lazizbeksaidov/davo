// Tun/kun rejimi. Tanlov brauzerda saqlanadi; tanlanmagan bo'lsa qurilma sozlamasiga ergashadi.
import { paintMiniApp } from './miniapp';
import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'davo_theme';
const listeners = new Set<() => void>();

const system = (): Theme => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export function currentTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || t === 'light' ? t : system();
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#08120f' : '#f8f4ec');
  paintMiniApp();
  listeners.forEach((l) => l());
}

export function toggleTheme() {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* noop */
  }
  apply(next);
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    currentTheme,
    () => 'light',
  );
}
