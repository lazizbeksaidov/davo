// "Davo sferasi" — suyuq shisha shar. Ovoz darajasiga qarab to'lqinlanadi, holatga qarab rangi o'zgaradi.
import { motion } from 'motion/react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { VoiceStatus } from '../store';

const LABEL: Record<VoiceStatus, string> = {
  idle: 'Bosing va gapiring',
  listening: 'Tinglayapman… gapirib bo\'lgach jim turing',
  transcribing: 'Tushunyapman…',
  thinking: "O'ylayapman…",
  speaking: 'Gapiryapman',
};

// Har holat uchun uchta suyuq qatlam rangi
const PALETTE: Record<VoiceStatus, [string, string, string]> = {
  idle: ['#1f8a63', '#e9c46a', '#0b3d2e'],
  listening: ['#e0603f', '#f6c56a', '#b8402a'],
  transcribing: ['#2fb488', '#d9efe4', '#12523e'],
  thinking: ['#2fb488', '#d9efe4', '#12523e'],
  speaking: ['#e9c46a', '#1f8a63', '#d9a520'],
};

export function LiquidOrb({ status, level, onClick, size = 'lg' }: { status: VoiceStatus; level: number; onClick(): void; size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  const px = big ? 188 : 60;
  const [a, b, c] = PALETTE[status];
  const busy = status === 'thinking' || status === 'transcribing';
  const listening = status === 'listening';
  const spin = busy ? 3 : listening ? 5 : 12;
  const Icon = listening ? Square : busy ? Loader2 : status === 'speaking' ? Volume2 : Mic;
  const pulse = listening ? 1 + level * 0.22 : 1;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative grid place-items-center" style={{ width: px * (big ? 1.55 : 1.25), height: px * (big ? 1.55 : 1.25) }}>
        {/* Tashqi nur */}
        <motion.div
          aria-hidden
          className="absolute rounded-full blur-2xl"
          style={{ width: px * 1.25, height: px * 1.25, background: `radial-gradient(circle, ${a}88 0%, ${b}44 45%, transparent 70%)` }}
          animate={{ scale: listening ? 1 + level * 0.6 : [1, 1.12, 1], opacity: listening ? 0.9 : [0.6, 0.9, 0.6] }}
          transition={listening ? { duration: 0.12 } : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
        />
        {/* To'lqin halqalari (tinglash yoki gapirish paytida) */}
        {(listening || status === 'speaking') &&
          [0, 1].map((i) => (
            <motion.span
              key={i}
              aria-hidden
              className="absolute rounded-full border-2"
              style={{ width: px, height: px, borderColor: `${a}66` }}
              animate={{ scale: [1, 1.6], opacity: [0.7, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.8, ease: 'easeOut' }}
            />
          ))}

        <motion.button
          type="button"
          onClick={onClick}
          aria-label={listening ? "To'xtatish" : 'Gapirish'}
          whileHover={{ scale: 1.04 }}
          whileTap={{ scale: 0.95 }}
          animate={{ scale: pulse }}
          transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          className="relative isolate overflow-hidden rounded-full shadow-[0_30px_80px_-20px_rgba(11,61,46,0.7)]"
          style={{ width: px, height: px }}
        >
          {/* Suyuq qatlamlar */}
          <span aria-hidden className="absolute inset-0 rounded-full" style={{ background: `radial-gradient(circle at 50% 60%, ${c}, #072a20)` }} />
          <motion.span
            aria-hidden
            className="absolute -inset-1/4 rounded-full"
            style={{ background: `conic-gradient(from 0deg, ${a}, ${c}, ${b}, ${c}, ${a})`, filter: 'blur(12px)', opacity: 0.95 }}
            animate={{ rotate: 360 }}
            transition={{ duration: spin, repeat: Infinity, ease: 'linear' }}
          />
          <motion.span
            aria-hidden
            className="absolute -inset-[10%] rounded-[42%]"
            style={{ background: `radial-gradient(circle at 30% 70%, ${b}cc, transparent 45%), radial-gradient(circle at 75% 25%, ${a}cc, transparent 42%)`, mixBlendMode: 'soft-light' }}
            animate={{ rotate: -360, borderRadius: ['42%', '48%', '38%', '42%'] }}
            transition={{ duration: spin * 1.4, repeat: Infinity, ease: 'linear' }}
          />
          {/* Shisha yaltirashi */}
          <span aria-hidden className="absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_34%_18%,rgba(255,255,255,0.7),rgba(255,255,255,0.08)_24%,transparent_40%)]" />
          <span aria-hidden className="absolute inset-0 rounded-full shadow-[inset_0_-12px_30px_rgba(0,0,0,0.25),inset_0_2px_0_rgba(255,255,255,0.6)] ring-1 ring-white/50" />
          <span className="relative z-10 grid h-full w-full place-items-center text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)]">
            <Icon className={`${big ? 'h-14 w-14' : 'h-6 w-6'} ${busy ? 'animate-spin' : ''}`} strokeWidth={2.2} />
          </span>
        </motion.button>
      </div>
      {big && (
        <motion.p key={status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="glass rounded-full px-5 py-2 text-lg font-semibold text-ink" aria-live="polite">
          {LABEL[status]}
        </motion.p>
      )}
    </div>
  );
}

export const statusLabel = (s: VoiceStatus) => LABEL[s];
