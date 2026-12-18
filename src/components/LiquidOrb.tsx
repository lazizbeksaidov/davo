// "Davo sferasi" — suyuq shisha shar (mikrofon tugmasi).
// Animatsiyalar CSS'da (styles.css: .orb*), ovoz darajasi --mic o'zgaruvchisi orqali keladi — React har kadrda qayta chizmaydi.
import type { CSSProperties } from 'react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { VoiceStatus } from '../store';

const LABEL: Record<VoiceStatus, string> = {
  idle: 'Bosing va gapiring',
  listening: 'Tinglayapman…',
  transcribing: 'Tushunyapman…',
  thinking: "O'ylayapman…",
  speaking: 'Gapiryapman',
};
const HINT: Record<VoiceStatus, string> = {
  idle: "O'zbekcha, o'z so'zingiz bilan. Yozsangiz ham bo'ladi.",
  listening: "Gapirib bo'lgach jim turing — o'zi to'xtaydi.",
  transcribing: 'Bir soniya…',
  thinking: 'Kerakli vositani ochyapman.',
  speaking: "To'xtatish uchun sferani bosing.",
};

// Har holat uchun: [asosiy, ikkinchi, chuqur rang] va aylanish tezligi
const LOOK: Record<VoiceStatus, { c: [string, string, string]; speed: string }> = {
  idle: { c: ['#27a877', '#e9c46a', '#0b3d2e'], speed: '14s' },
  listening: { c: ['#f0714f', '#f6c56a', '#a8361f'], speed: '5s' },
  transcribing: { c: ['#35c193', '#d9efe4', '#12523e'], speed: '3s' },
  thinking: { c: ['#35c193', '#d9efe4', '#12523e'], speed: '3s' },
  speaking: { c: ['#e9c46a', '#27a877', '#9a7412'], speed: '8s' },
};

export function LiquidOrb({ status, onClick, size = 'lg' }: { status: VoiceStatus; onClick(): void; size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  const px = big ? 172 : 56;
  const { c, speed } = LOOK[status];
  const listening = status === 'listening';
  const busy = status === 'thinking' || status === 'transcribing';
  const Icon = listening ? Square : busy ? Loader2 : status === 'speaking' ? Volume2 : Mic;
  const vars = { '--o1': c[0], '--o2': c[1], '--o3': c[2], '--orb-speed': speed, width: px, height: px } as CSSProperties;

  return (
    <div className="orb-wrap shrink-0" style={vars}>
      {big && <span aria-hidden className="orb-glow" />}
      {(listening || status === 'speaking') && (
        <>
          <span aria-hidden className="orb-ring" />
          <span aria-hidden className="orb-ring" />
        </>
      )}
      <button type="button" onClick={onClick} aria-label={listening ? "To'xtatish" : 'Gapirish'} className="orb grid h-full w-full place-items-center">
        <span aria-hidden className="orb-base" />
        <span aria-hidden className="orb-liquid" />
        <span aria-hidden className="orb-blobs" />
        <span aria-hidden className="orb-shine" />
        <Icon className={`relative z-10 drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)] ${big ? 'h-14 w-14' : 'h-6 w-6'} ${busy ? 'animate-spin' : ''}`} strokeWidth={2.2} />
      </button>
    </div>
  );
}

export const statusLabel = (s: VoiceStatus) => LABEL[s];
export const statusHint = (s: VoiceStatus) => HINT[s];
