// "Davo sferasi" — suyuq shisha shar (mikrofon tugmasi).
// Animatsiyalar CSS'da (styles.css: .orb*), ovoz darajasi --mic o'zgaruvchisi orqali keladi — React har kadrda qayta chizmaydi.
import { t } from '../i18n';
import { useEffect, useRef, type CSSProperties } from 'react';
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

export function LiquidOrb({ status, live, onClick, size = 'lg' }: { status: VoiceStatus; live?: boolean; onClick(): void; size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  const px = big ? 184 : 56;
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
        <Icon className={`relative z-10 drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)] ${big ? 'h-14 w-14' : 'h-6 w-6'} ${busy ? 'animate-spin' : ''}`} strokeWidth={2.2} />
      </button>
    </div>
  );
}

/** Holat matnlari ilova tilida (uz/ru/en) */
export const statusLabel = (s: VoiceStatus) => TEXTS[getLang()].label[s];
export const statusHint = (s: VoiceStatus, live = false) => (live && TEXTS[getLang()].live[s]) || TEXTS[getLang()].hint[s];
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
