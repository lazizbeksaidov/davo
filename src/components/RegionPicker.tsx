// Hududni tanlash oynasi (pastdan chiqadigan varaq, LimitSheet va LoginSheet uslubida) va uni ochadigan ikki tugma: «Advokat» bo'limidagi
// RegionBar va suhbatdagi «Advokatga ulanish» oynasidagi RegionLine. Hudud kirishda so'ralmaydi — advokat kerak bo'lgan joyda shu tugmalar turadi.
// Oyna document.body ga chiziladi: ota-elementlardagi transform (sahifaning kirish animatsiyasi) fixed oynani o'z ichiga qamab qo'ymasin.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronRight, MapPin, X } from 'lucide-react';
import { LAW_REGIONS } from '../domain/lawyers';
import { t } from '../i18n';
import { useLang } from '../lang';
import { setRegion, useRegion } from '../region';
import { breakable, REGION_TEXT } from './region-text';

/** Tab oynadan chiqib ketmaydi: oxirgi tugmadan keyin birinchisiga qaytadi (Shift+Tab bilan — aksincha) */
function trapTab(e: ReactKeyboardEvent<HTMLDivElement>) {
  if (e.key !== 'Tab') return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled])'));
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const at = document.activeElement;
  if (e.shiftKey && (at === first || at === e.currentTarget)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

export function RegionPicker({ open, onClose }: { open: boolean; onClose(): void }) {
  const R = REGION_TEXT[useLang()];
  const current = useRegion();
  const calm = !!useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  // onClose har chizishda yangi funksiya bo'lib keladi: Escape tinglovchisi shu sabab qayta ulanmasin
  const close = useRef(onClose);
  close.current = onClose;
  const id = useId();

  // Ochilganda fokus oynaga o'tadi, yopilganda uni ochgan tugmaga qaytadi (klaviatura va ekran o'quvchi uchun); Escape yopadi
  useLayoutEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  // Tanlash oynani yopadi: ochgan tugma yangi hududni darhol ko'rsatadi
  const choose = (region: string | null) => {
    setRegion(region);
    onClose();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        // tg-top: oyna Telegram to'liq ekranidagi tepa panel ostidan boshlanadi (yopish tugmasi uning ortida qolmaydi)
        <motion.div key="region" className="tg-top fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={calm ? undefined : { opacity: 0 }} onClick={onClose}>
          {/* Kichik telefonda oyna ekrandan baland chiqsa, o'zining ichida suriladi; pastki tugma telefon chizig'i ostida qolmaydi */}
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-line`}
            tabIndex={-1}
            onKeyDown={trapTab}
            onClick={(e) => e.stopPropagation()}
            initial={calm ? false : { y: 60 }}
            animate={{ y: 0 }}
            exit={calm ? undefined : { y: 60 }}
            className="glass glass-blur max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[2rem] !bg-cream/90 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom),var(--tg-safe-area-inset-bottom,0px))] focus-visible:outline-none md:rounded-[2rem]"
          >
            {/* Sarlavha va yopish tugmasi ro'yxat surilganda ham tepada turadi: kichik telefonda oyna butun ekranni egallaydi (bosadigan fon qolmaydi).
                -top-6 va -m-6 oynaning p-6 ichki chetini qoplaydi; yumaloq burchaklar sarlavhani o'zi qirqadi */}
            <div className="sticky -top-6 z-10 -mx-6 -mt-6 mb-2 flex items-start justify-between gap-3 bg-cream px-6 pt-6 pb-2">
              <h2 id={`${id}-title`} className="font-display text-3xl leading-tight font-bold">
                {R.title}
              </h2>
              <button type="button" onClick={onClose} aria-label={R.close} className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand">
                <X className="size-6" aria-hidden />
              </button>
            </div>
            <p id={`${id}-line`} className="text-[1.02rem] leading-snug text-ink/80">
              {R.line}
            </p>
            {/* Ikki ustun; 340px dan tor ekranda bitta — uzun nom («Ташкентская область») ikki qatorga bo'linsa ham tugma tor bo'lib qolmaydi */}
            <div className="mt-4 grid grid-cols-1 gap-2 min-[340px]:grid-cols-2">
              {LAW_REGIONS.map((r) => {
                const on = r === current;
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={on}
                    onClick={() => choose(r)}
                    className={`relative flex min-h-12 items-center rounded-2xl border px-3.5 py-2 text-left text-[0.95rem] leading-tight font-bold transition-colors ${on ? 'on-deep border-deep bg-deep' : 'border-sand bg-field hover:border-leaf'}`}
                  >
                    <span className="min-w-0 flex-1 break-words">{breakable(t(r))}</span>
                    {/* Belgi burchakda, matn yonida emas: tanlanganda nomning eni torayib, «Самарканд» kabi nom so'z o'rtasidan bo'linib qolardi */}
                    {on && (
                      <span aria-hidden className="on-gold absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-gold shadow-sm">
                        <Check className="size-4" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {current && (
              <button type="button" onClick={() => choose(null)} className="mt-3 min-h-12 w-full rounded-2xl px-5 py-3 text-lg font-semibold text-leaf">
                {R.remove}
              </button>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * «Advokat» bo'limidagi hudud tugmasi: tanlanmagan bo'lsa — izohli keng tugma, tanlangan bo'lsa — ixcham qator «Toshkent shahri · O'zgartirish».
 * Ikkala holatda ham bitta tugma elementi: tanlovdan keyin ko'rinishi o'zgarsa ham oyna yopilgach fokus unga qaytadi
 */
export function RegionBar() {
  const R = REGION_TEXT[useLang()];
  const region = useRegion();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`glass flex w-full items-center rounded-2xl text-left ${region ? 'min-h-12 gap-2.5 px-3.5 py-2' : 'min-h-16 gap-3 p-3'}`}>
        {region ? (
          <>
            <MapPin className="size-5 shrink-0 text-leaf" aria-hidden />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="sr-only">{R.yours}: </span>
              <span className="font-bold">{t(region)}</span>
            </span>
            <span className="shrink-0 text-[0.92rem] font-semibold text-leaf">{R.change}</span>
          </>
        ) : (
          <>
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-mint text-leaf">
              <MapPin className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block leading-tight font-bold">{R.choose}</span>
              <span className="mt-0.5 block text-[0.88rem] leading-snug text-muted">{R.chooseHint}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
          </>
        )}
      </button>
      <RegionPicker open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * Suhbatdagi «Advokatga ulanish» oynasidagi kichik qator: «Toshkent shahri · O'zgartirish», tanlanmagan bo'lsa — «Hududingizni tanlang».
 * Tugma ikkala holatda bir xil o'rinda turadi (oldidagi nom qo'shilsa ham element o'sha): oyna yopilgach fokus unga qaytadi
 */
export function RegionLine() {
  const R = REGION_TEXT[useLang()];
  const region = useRegion();
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.95rem] leading-snug">
        <MapPin className="size-4 shrink-0 text-leaf" aria-hidden />
        {/* «Hududingiz:» faqat ekran o'quvchiga (ro'yxatdagi tugma kabi): ko'rinadigan bo'lsa, telefonda «O'zgartirish» ikkinchi qatorga tushardi */}
        {region && (
          <span className="min-w-0 font-bold">
            <span className="sr-only">{R.yours}: </span>
            {t(region)}
          </span>
        )}
        {/* -my: bosiladigan joy 44px, qator esa past bo'lib qoladi */}
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="-my-2 inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-2">
          {region ? R.change : R.choose}
        </button>
      </p>
      <RegionPicker open={open} onClose={() => setOpen(false)} />
    </>
  );
}
