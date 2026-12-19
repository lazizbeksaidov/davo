// "Davo sferasi" — suyuq shisha shar (mikrofon tugmasi).
// Animatsiyalar CSS'da (styles.css: .orb*), ovoz darajasi --mic o'zgaruvchisi orqali keladi — React har kadrda qayta chizmaydi.
import { t } from '../i18n';
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { Lang } from '../domain/lang';
import { getLang } from '../lang';
import type { VoiceStatus } from '../store';

type Texts = { label: Record<VoiceStatus, string>; hint: Record<VoiceStatus, string>; live: Partial<Record<VoiceStatus, string>> };
const TEXTS: Record<Lang, Texts> = {
  uz: {
    label: { idle: 'Bosing va gapiring', connecting: 'Ulanyapman…', listening: 'Tinglayapman…', transcribing: 'Tushunyapman…', thinking: "O'ylayapman…", speaking: 'Gapiryapman' },
    hint: { idle: "Jonli suhbat: bepul sinab ko'ring.", connecting: 'Bir soniya…', listening: "Gapirib bo'lgach jim turing — o'zi to'xtaydi.", transcribing: 'Bir soniya…', thinking: 'Kerakli vositani ochyapman.', speaking: "To'xtatish uchun sferani bosing." },
    live: { listening: 'Bemalol gapiring. Tugatish uchun sferani bosing.', thinking: 'Kerakli vositani ochyapman.', speaking: "Gapimni bo'lsangiz ham bo'ladi." },
  },
  ru: {
    label: { idle: 'Нажмите и говорите', connecting: 'Подключаюсь…', listening: 'Слушаю…', transcribing: 'Распознаю…', thinking: 'Думаю…', speaking: 'Говорю' },
    hint: { idle: 'Живой разговор: попробуйте бесплатно.', connecting: 'Секунду…', listening: 'Договорите и помолчите — запись остановится сама.', transcribing: 'Секунду…', thinking: 'Открываю нужный инструмент.', speaking: 'Чтобы остановить, нажмите на сферу.' },
    live: { listening: 'Говорите свободно. Чтобы закончить, нажмите на сферу.', thinking: 'Открываю нужный инструмент.', speaking: 'Можно перебивать.' },
  },
  en: {
    label: { idle: 'Tap and speak', connecting: 'Connecting…', listening: 'Listening…', transcribing: 'Transcribing…', thinking: 'Thinking…', speaking: 'Speaking' },
    hint: { idle: 'Live voice: try it free.', connecting: 'One second…', listening: 'Finish and stay quiet — it stops by itself.', transcribing: 'One second…', thinking: 'Opening the right tool.', speaking: 'Tap the orb to stop.' },
    live: { listening: 'Speak freely. Tap the orb to finish.', thinking: 'Opening the right tool.', speaking: 'You can interrupt me.' },
  },
};

// Har holat uchun: [asosiy, ikkinchi, chuqur rang] va aylanish tezligi
const LOOK: Record<VoiceStatus, { c: [string, string, string]; speed: string }> = {
  idle: { c: ['#17c486', '#46e3ad', '#05603f'], speed: '16s' }, // sof zumrad shisha
  connecting: { c: ['#35c193', '#d9efe4', '#12523e'], speed: '3s' },
  listening: { c: ['#f0714f', '#f6c56a', '#a8361f'], speed: '5s' },
  transcribing: { c: ['#35c193', '#d9efe4', '#12523e'], speed: '3s' },
  thinking: { c: ['#35c193', '#d9efe4', '#12523e'], speed: '3s' },
  speaking: { c: ['#e9c46a', '#27a877', '#9a7412'], speed: '8s' },
};

/** Sichqoncha (kompyuter) yoki telefon qiyaligiga qarab --tx/--ty o'zgaruvchilarini yangilaydi. React qayta chizmaydi. */
function useTilt() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const set = (x: number, y: number) => {
      el.style.setProperty('--tx', Math.max(-1, Math.min(1, x)).toFixed(3));
      el.style.setProperty('--ty', Math.max(-1, Math.min(1, y)).toFixed(3));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = el.getBoundingClientRect();
      set((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), (e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2));
    };
    // Telefon: qurilma qiyaligi (Android'da ruxsatsiz ishlaydi; iOS'da ruxsat so'ralmaydi — u yerda sfera faqat suzadi)
    const onTilt = (e: DeviceOrientationEvent) => e.gamma != null && e.beta != null && set(e.gamma / 28, (e.beta - 45) / 28);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('deviceorientation', onTilt, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('deviceorientation', onTilt);
    };
  }, []);
  return ref;
}

/**
 * Bosh sahifadagi sahna: sfera, atrofidagi nur va ingichka halqalar.
 * Sahna qotib qolgan o'lchamda emas — sarlavha, matn va tugmalardan bo'sh qolgan balandlikni egallaydi (104–300px). Shu sabab qisqa
 * ekranda, Telegram panellari joy olganda yoki tarjima uzunroq chiqqanda sahifa aylanmaydi: sfera biroz kichrayadi, xolos.
 * Bo'sh joyni brauzerning o'zi (flex) hisoblaydi; biz uni o'lchab --stage o'zgaruvchisiga yozamiz — React qayta chizmaydi.
 * Faqat CSS bilan qilinmadi: konteyner birliklari (cqh) har brauzerda bir xil ishlamaydi, sfera esa har telefonda to'g'ri chiqishi shart.
 * Nur va halqalar sferaga nisbatan foizda chizilgan — u bilan birga kichrayadi.
 */
export function OrbStage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const side = Math.floor(Math.min(r.width, r.height));
      if (side > 0) el.style.setProperty('--stage', `${side}px`); // o'lchab bo'lmasa (sahna hali chizilmagan) oldingi qiymat qoladi
    };
    fit(); // birinchi chizilishdan oldin: sfera noto'g'ri o'lchamda ko'rinib qolmaydi
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
    }
    // Ekran, til, xato matni, Telegram chegaralari — nima o'zgarsa ham sahna qutisi o'zgaradi va o'lcham yangilanadi
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    // basis-0 va aniq min/max: sahna balandligi ichidagi narsaga emas, faqat bo'sh joyga bog'liq (o'lchash aylanib qolmaydi)
    <div ref={ref} className="my-auto flex max-h-[300px] min-h-[104px] w-full grow basis-0 items-center justify-center">
      {/* --orb-d — sfera diametri: sahnaning 69,7 foizi, eng ko'pi 184px (LiquidOrb shu o'zgaruvchidan o'lcham oladi) */}
      <div className="relative grid size-[var(--stage,200px)] shrink-0 place-items-center [--orb-d:min(69.7%,184px)]">
        <span aria-hidden className="pointer-events-none absolute -inset-[6%] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-leaf)_20%,transparent)_0%,color-mix(in_srgb,var(--color-leaf)_8%,transparent)_45%,transparent_70%)]" />
        {/* Halqalar sahna doirasidan chiqmaydi: tashqi halqa faqat keng sahnada ko'rinadi, qisqa ekranda matn ustiga tushmaydi */}
        <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden rounded-full">
          <span className="relative size-(--orb-d)">
            <span className="absolute -inset-[9.78%] rounded-full border border-leaf/22" />
            <span className="absolute -inset-[20.11%] rounded-full border border-leaf/15" />
            <span className="absolute -inset-[30.43%] rounded-full border border-leaf/9" />
          </span>
        </span>
        {children}
      </div>
    </div>
  );
}

export function LiquidOrb({ status, live, onClick, size = 'lg' }: { status: VoiceStatus; live?: boolean; onClick(): void; size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  // Katta sfera sahna bergan o'lchamni oladi (sahnadan tashqarida — 184px); pastki tasmadagi kichigi doim 56px
  const px = big ? 'var(--orb-d, 184px)' : 56;
  const { c, speed } = LOOK[status];
  const listening = status === 'listening';
  const busy = status === 'thinking' || status === 'transcribing' || status === 'connecting';
  const Icon = listening ? Square : busy ? Loader2 : status === 'speaking' ? Volume2 : Mic;
  const tilt = useTilt();
  const vars = { '--o1': c[0], '--o2': c[1], '--o3': c[2], '--orb-speed': speed, width: px, height: px } as CSSProperties;

  return (
    <div ref={big ? tilt : undefined} className={`orb-wrap shrink-0 ${big ? 'orb-3d' : ''}`} style={vars}>
      {big && <span aria-hidden className="orb-glow" />}
      {(listening || status === 'speaking') && (
        <>
          <span aria-hidden className="orb-ring" />
          <span aria-hidden className="orb-ring" />
        </>
      )}
      <button type="button" onClick={onClick} aria-label={live ? t('Suhbatni tugatish') : listening ? t("To'xtatish") : t('Gapirish')} className="orb grid h-full w-full place-items-center">
        <span aria-hidden className="orb-base" />
        <span aria-hidden className="orb-liquid" />
        <span aria-hidden className="orb-blobs" />
        <span aria-hidden className="orb-shine" />
        <Icon className={`relative z-10 drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)] ${big ? 'h-[34%] w-[34%]' : 'h-6 w-6'} ${busy ? 'animate-spin' : ''}`} strokeWidth={2.2} />
      </button>
    </div>
  );
}

/** Holat matnlari ilova tilida (uz/ru/en) */
export const statusLabel = (s: VoiceStatus) => TEXTS[getLang()].label[s];
export const statusHint = (s: VoiceStatus, live = false) => (live && TEXTS[getLang()].live[s]) || TEXTS[getLang()].hint[s];
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
