// Telegram orqali kirgan foydalanuvchi (brauzerda saqlanadi) va kirish funksiyalari.
import { useSyncExternalStore } from 'react';
import { api, uid } from './analytics';

export const BOT_USERNAME = 'mydavo_bot';

export interface Account {
  id: number;
  name: string;
  username: string | null;
  session: string;
  /** Obuna faol (serverdan yangilanadi) */
  pro?: boolean;
  proUntil?: number | null;
}

const KEY = 'davo_account';
const listeners = new Set<() => void>();
let cached: Account | null | undefined;

function read(): Account | null {
  if (cached !== undefined) return cached;
  try {
    cached = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    cached = null;
  }
  return cached ?? null;
}

function write(a: Account | null) {
  cached = a;
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  listeners.forEach((l) => l());
}

export const getAccount = read;
export const logout = () => write(null);

export function useAccount(): Account | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );
}

async function login(payload: { widget?: unknown; initData?: string }): Promise<Account> {
  const res = await api('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, uid: uid() }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Kirishda xatolik');
  const acc: Account = { ...j.user, session: j.session };
  write(acc);
  void refreshAccount();
  return acc;
}

export const loginWithWidget = (user: unknown) => login({ widget: user });

/** Sayt Telegram ichida (Mini App) ochilgan bo'lsa, foydalanuvchi avtomatik kiradi */
export async function loginFromMiniApp(): Promise<Account | null> {
  const initData = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
  if (!initData) return null;
  // Telegram oynasini to'liq ochish (skript yuklanmasa ham ilova ishlayveradi)
  const s = document.createElement('script');
  s.src = 'https://telegram.org/js/telegram-web-app.js';
  s.async = true;
  s.onload = () => {
    const wa = (window as unknown as { Telegram?: { WebApp?: { ready(): void; expand(): void } } }).Telegram?.WebApp;
    wa?.ready();
    wa?.expand();
  };
  document.head.appendChild(s);
  try {
    return await login({ initData });
  } catch {
    return null;
  }
}

/** Obuna holatini serverdan yangilaydi (masalan, to'lov tasdiqlangandan keyin) */
export async function refreshAccount(): Promise<void> {
  const acc = read();
  if (!acc) return;
  try {
    const res = await api('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'me', session: acc.session }) });
    if (res.status === 401) return write(null); // sessiya eskirgan
    if (!res.ok) return;
    const j = await res.json();
    if (j.pro !== acc.pro || j.proUntil !== acc.proUntil) write({ ...acc, pro: !!j.pro, proUntil: j.proUntil ?? null });
  } catch {
    /* tarmoq xatosi — keyingi safar */
  }
}

/** Kirish oynasini ochish so'rovi (istalgan komponentdan) */
export const requestLogin = (reason?: string) => window.dispatchEvent(new CustomEvent('davo:login', { detail: reason }));
