// Pastdan chiqadigan oynalar (kirish, jonli suhbat chegarasi) uchun umumiy xatti-harakat: ochilganda fokus oyna ichiga o'tadi,
// Escape yopadi, Tab oynadan chiqib orqadagi tugmalarga o'tmaydi, yopilganda fokus avvalgi joyiga qaytadi.
// "Orqaga" (telefon, brauzer, Telegram) oynani App yopadi: ochiq oyna u yerda alohida daraja bo'lib sanaladi.
import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

export function useSheet<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  // onClose har chizishda yangi funksiya bo'lib keladi: tinglovchi qayta ulanmasligi uchun ref orqali chaqiriladi
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const box = ref.current;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Fokus oynaning birinchi tugmasiga (yopish) o'tadi: oynaning o'ziga emas — umumiy fokus halqasi (styles.css) uning burchaklarini o'zgartirib yuborardi
    (box?.querySelector<HTMLElement>(FOCUSABLE) ?? box)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (!box) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
      const active = document.activeElement;
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (active === first || active === box || !box.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !box.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // Fokus oynada qolgan bo'lsa, oynani ochgan tugmaga qaytadi. Yopilishda fokus boshqa joyga atayin o'tkazilgan bo'lsa
      // (masalan, «Yozib davom etaman» yozish maydonini ochdi), unga tegilmaydi
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body || box?.contains(now))) before.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
