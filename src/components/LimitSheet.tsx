// Bepul jonli suhbat vaqti (1 daqiqa) tugaganda chiqadigan oyna: hammaga — obuna; mehmonga qo'shimcha — obunasi bo'lsa kirish.
import { t } from '../i18n';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Send, X } from 'lucide-react';
import { BOT_USERNAME, getAccount, requestLogin } from '../account';
import { api, uid } from '../analytics';
import type { Paywall } from '../store';
import { useSheet } from './useSheet';

const PRICE = "29 000 so'm";

/** onWrite — «Yozib davom etaman»: oyna yopilgach yozish maydoni ochiladi (bosh sahifada) yoki unga fokus beriladi (suhbatda) */
export function LimitSheet({ tier, onClose, onWrite }: { tier?: Paywall; onClose(): void; onWrite?(): void }) {
  const [sent, setSent] = useState(false);
  const dialog = useSheet<HTMLDivElement>(!!tier, onClose);
  const interest = async () => {
    setSent(true);
    await api('/api/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'interest', uid: uid(), session: getAccount()?.session }) }).catch(() => {});
  };

  return (
    <AnimatePresence>
      {tier && (
        // tg-top: oyna Telegram to'liq ekranidagi tepa panel ostidan boshlanadi
        <motion.div className="tg-top fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          {/* Kichik telefonda oyna ekrandan baland chiqsa, o'zining ichida suriladi: sarlavha va yopish tugmasi ekrandan tashqarida qolmaydi */}
          <motion.div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('Jonli suhbat vaqti')} className="glass glass-blur outline-none max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[2rem] !bg-cream/90 p-6 md:rounded-[2rem]" initial={{ y: 60 }} animate={{ y: 0 }} exit={{ y: 60 }} onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="font-display text-3xl font-bold leading-tight">
                {tier === 'busy' ? t('Jonli suhbat hozir band') : tier === 'pro' ? t('Obunadagi jonli suhbat vaqti tugadi') : t('Bepul vaqtingiz tugadi')}
              </h2>
              <button type="button" onClick={onClose} aria-label={t('Yopish')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>

            {tier === 'busy' && <p className="text-lg text-ink/80">{t('Bugungi umumiy jonli suhbat vaqti tugadi. Savolingizni yozib yuboring.')}</p>}

            {(tier === 'guest' || tier === 'user' || tier === 'pro') && (
              <>
                <p className="text-lg text-ink/80">
                  {t("Davo PRO — 30 kunga 29 000 so'm: 15 daqiqa jonli suhbat, to'liq hujjat tahlili va ta'til kalkulyatori. Qolgan kalkulyatorlar va arizalar bepul.")}
                </p>
                <a
                  href={`https://t.me/${BOT_USERNAME}?start=sub`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={interest}
                  // Yozuv tor ekranda ikki qatorga tushadi: o'rtada, zich qatorlar bilan; belgi siqilmaydi
                  className="on-gold mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gold px-5 py-4 text-center text-lg leading-tight font-bold"
                >
                  <Send className="h-5 w-5 shrink-0" aria-hidden /> {t("Obunani Telegram'da yoqish")}
                </a>
                <p className="mt-3 text-sm text-muted">
                  {sent ? <><Check className="mr-1 inline h-4 w-4 text-leaf" />{t('Bot ochildi: u yerda karta raqami va keyingi qadam yozilgan.')} </> : null}
                  {t("To'lov kartaga o'tkazma orqali: chekni botga yuborasiz, tekshirilgach obuna yoqiladi.")}
                </p>
                {tier === 'guest' && (
                  // Kirish yangi bepul daqiqa bermaydi (voice-quota.ts), lekin obunasi bor odam faqat kirgach davom etadi. Umumiy Wi-Fi'dagi
                  // mehmonlar chegarasi tugagan bo'lsa ham kirgan odam o'z daqiqasini ishlata oladi
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      requestLogin();
                    }}
                    className="glass mt-4 w-full rounded-2xl px-5 py-3 text-center text-base leading-snug font-semibold"
                  >
                    {t('Obunangiz bormi? Telegram orqali kiring')}
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onWrite?.();
              }}
              className="mt-3 w-full rounded-2xl px-5 py-3 text-lg font-semibold text-leaf"
            >
              {t('Yozib davom etaman')}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
