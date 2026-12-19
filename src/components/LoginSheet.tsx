// Telegram orqali kirish oynasi (Login Widget). Server imzoni tekshiradi.
import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { BOT_USERNAME, loginWithWidget } from '../account';
import { getLang } from '../lang';

export function LoginSheet({ open, reason, onClose }: { open: boolean; reason?: string; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  // onClose har chizishda yangi funksiya bo'lib keladi: vidjet qayta yuklanib, tugma miltillamasligi uchun ref orqali chaqiriladi
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open || !box.current) return;
    setError('');
    (window as unknown as { onDavoTelegramAuth?: (u: unknown) => void }).onDavoTelegramAuth = (user) => {
      loginWithWidget(user)
        .then(() => close.current())
        .catch(() => setError(t("Telegram tasdig'i o'tmadi. Qaytadan urinib ko'ring.")));
    };
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', BOT_USERNAME);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '14');
    s.setAttribute('data-lang', getLang());
    s.setAttribute('data-request-access', 'write');
    s.setAttribute('data-onauth', 'onDavoTelegramAuth(user)');
    box.current.replaceChildren(s);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-label={t('Kirish')}
            className="glass glass-blur w-full max-w-md rounded-t-[2rem] !bg-cream/90 p-6 md:rounded-[2rem]"
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-display text-3xl font-bold">{t('Telegram orqali kirish')}</h2>
              <button type="button" onClick={onClose} aria-label={t('Yopish')} className="grid h-11 w-11 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>
            <p className="text-lg text-ink/80">{reason || t("Bir marta bosing — ro'yxatdan o'tasiz. Parol ham, telefon raqam ham kerak emas.")}</p>
            <p className="mt-3 text-base text-ink/75">{t("Kirganingizdan keyin tayyor arizani Telegram'ingizga fayl qilib yubora olamiz.")}</p>
            <div ref={box} className="mt-5 flex min-h-12 justify-center" />
            {error && <p className="mt-3 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{error}</p>}
            <p className="mt-4 text-sm text-muted">{t("Kirish orqali ismingiz va Telegram username'ingiz Davoda saqlanishiga rozilik bildirasiz. Saytdagi savollaringiz matni saqlanmaydi; botdagi suhbat bir sutkadan keyin o'chiriladi.")}</p>
            <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer" className="mt-3 block text-center text-base font-semibold text-leaf underline">
              {t("Tugma ko'rinmasa, botni oching:")} @{BOT_USERNAME}
            </a>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
