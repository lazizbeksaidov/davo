// Bepul jonli suhbat vaqti tugaganda chiqadigan oyna: mehmonga — kirish, kirganga — obuna so'rovi.
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Send, X } from 'lucide-react';
import { getAccount, requestLogin } from '../account';
import { api, uid } from '../analytics';
import type { Paywall } from '../store';

const PRICE = "29 000 so'm";

export function LimitSheet({ tier, onClose }: { tier?: Paywall; onClose(): void }) {
  const [sent, setSent] = useState(false);
  const interest = async () => {
    setSent(true);
    await api('/api/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'interest', uid: uid(), session: getAccount()?.session }) }).catch(() => {});
  };

  return (
    <AnimatePresence>
      {tier && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-label="Jonli suhbat vaqti" className="glass glass-blur w-full max-w-md rounded-t-[2rem] !bg-cream/90 p-6 md:rounded-[2rem]" initial={{ y: 60 }} animate={{ y: 0 }} exit={{ y: 60 }} onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="font-display text-3xl font-bold leading-tight">
                {tier === 'busy' ? 'Jonli suhbat hozir band' : tier === 'guest' ? 'Bepul 3 daqiqa tugadi' : 'Bepul vaqtingiz tugadi'}
              </h2>
              <button type="button" onClick={onClose} aria-label="Yopish" className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>

            {tier === 'busy' && <p className="text-lg text-ink/80">Bugungi umumiy jonli suhbat vaqti tugadi. Savolingizni yozib yuboring — yozish doim bepul va cheklanmagan.</p>}

            {tier === 'guest' && (
              <>
                <p className="text-lg text-ink/80">Telegram orqali kirsangiz, yana 5 daqiqa jonli suhbat bepul. Yozib so'rash esa doim bepul.</p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    requestLogin('Kiring — yana 5 daqiqa jonli suhbat bepul.');
                  }}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-deep px-5 py-4 text-lg font-bold text-white"
                >
                  <Send className="h-5 w-5" /> Telegram orqali kirish
                </button>
              </>
            )}

            {(tier === 'user' || tier === 'pro') && (
              <>
                <p className="text-lg text-ink/80">
                  Davo obunasi — oyiga {PRICE}: har kuni 30 daqiqagacha jonli suhbat. Yozib so'rash, kalkulyatorlar va arizalar bepul qoladi.
                </p>
                {sent ? (
                  <p className="mt-5 flex items-center gap-2 rounded-2xl bg-mint px-4 py-3 text-lg font-semibold">
                    <Check className="h-5 w-5 text-leaf" /> So'rovingiz qabul qilindi. To'lov ulangach, Telegram orqali xabar beramiz.
                  </p>
                ) : (
                  <button type="button" onClick={interest} className="mt-5 w-full rounded-2xl bg-gold px-5 py-4 text-lg font-bold text-[#0b3d2e]">
                    Obuna bo'lmoqchiman
                  </button>
                )}
                <p className="mt-3 text-sm text-muted">To'lov hozircha ulanmagan: tugma faqat so'rov qoldiradi, pul yechilmaydi.</p>
              </>
            )}

            <button type="button" onClick={onClose} className="mt-3 w-full rounded-2xl px-5 py-3 text-lg font-semibold text-leaf">
              Yozib davom etaman
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
