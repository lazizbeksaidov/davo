// Kirishda tanlangan toifa (fuqaro, advokat/yurist, tadbirkor): brauzerda saqlanadi, statistikaga anonim yoziladi.
import { useSyncExternalStore } from 'react';
import { track } from './analytics';
import type { Role } from './components/Onboarding';

const ROLE_KEY = 'davo_role';
const DONE_KEY = 'davo_onboarded';
const subs = new Set<() => void>();
const get = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const asRole = (v: string | null): Role | undefined => (v === 'citizen' || v === 'lawyer' || v === 'business' ? v : undefined);

export const getRole = () => asRole(get(ROLE_KEY));
export const isOnboarded = () => get(DONE_KEY) === '1';

export function saveRole(role: Role) {
  try {
    localStorage.setItem(ROLE_KEY, role);
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* noop */
  }
  track('onboard', role);
  subs.forEach((f) => f());
}

export function useRole(): Role | undefined {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getRole,
  );
}
