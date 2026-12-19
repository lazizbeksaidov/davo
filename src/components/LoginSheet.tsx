// Telegram orqali kirish oynasi (Login Widget). Server imzoni tekshiradi.
// Vidjet faqat BotFather'da ko'rsatilgan domenda ishlaydi; boshqa manzilda Telegram tugma o'rniga «Bot domain invalid» deb yozadi.
// Shuning uchun avval serverdan so'raladi: tugma shu manzilda ishlamasa, uning o'rniga botga o'tish tugmasi ko'rsatiladi.
import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Send, X } from 'lucide-react';
import { BOT_USERNAME, loginWithWidget } from '../account';
import { getLang } from '../lang';

/** Vidjet shu manzilda ishlaydimi: sahifa ochiq turganda bir marta so'raladi. Tekshirib bo'lmasa — avvalgidek tugma ko'rsatiladi. */
let widgetOk: Promise<boolean> | undefined;
const checkWidget = () =>
  (widgetOk ??= fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'widget' }) })
    .then((r) => r.json())
    .then((j: { ok?: boolean | null }) => j.ok !== false)
    .catch(() => true));

export function LoginSheet({ open, reason, onClose }: { open: boolean; reason?: string; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [widget, setWidget] = useState<boolean | null>(null); // null — hali tekshirilmoqda
  // onClose har chizishda yangi funksiya bo'lib keladi: vidjet qayta yuklanib, tugma miltillamasligi uchun ref orqali chaqiriladi
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void checkWidget().then((ok) => alive && setWidget(ok));
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || widget !== true || !box.current) return;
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
  }, [open, widget]);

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
            {widget === false ? (
              <>
                <p className="mt-3 text-base text-ink/75">{t("Saytda Telegram orqali kirish hozircha yoqilmagan. Botni oching: u yerda Davo to'liq ishlaydi va hisobingiz o'zi ochiladi.")}</p>
                <a href={`https://t.me/${BOT_USERNAME}?start=site`} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-5 py-4 text-lg font-bold text-white">
                  <Send className="h-5 w-5" aria-hidden /> {t('Telegram botni ochish')}
                </a>
              </>
            ) : (
              <>
                <p className="mt-3 text-base text-ink/75">{t("Kirganingizdan keyin tayyor arizani Telegram'ingizga fayl qilib yubora olamiz.")}</p>
                <div ref={box} className="mt-5 flex min-h-12 justify-center" />
              </>
            )}
            {error && <p className="mt-3 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{error}</p>}
            <p className="mt-4 text-sm text-muted">{t("Kirish orqali ismingiz va Telegram username'ingiz Davoda saqlanishiga rozilik bildirasiz. Saytdagi savollaringiz matni saqlanmaydi; botdagi suhbat bir sutkadan keyin o'chiriladi.")}</p>
            {widget !== false && (
              <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer" className="mt-3 block text-center text-base font-semibold text-leaf underline">
                {t("Tugma ko'rinmasa, botni oching:")} @{BOT_USERNAME}
              </a>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
