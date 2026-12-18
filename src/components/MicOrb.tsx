import { motion } from 'motion/react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { VoiceStatus } from '../store';

const LABEL: Record<VoiceStatus, string> = {
  idle: 'Bosing va gapiring',
  listening: 'Tinglayapman…',
  transcribing: 'Tushunyapman…',
  thinking: "O'ylayapman…",
  speaking: 'Gapiryapman',
};

export function MicOrb({ status, level, onClick, size = 'lg' }: { status: VoiceStatus; level: number; onClick(): void; size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  const dim = big ? 'h-36 w-36 md:h-44 md:w-44' : 'h-16 w-16';
  const listening = status === 'listening';
  const busy = status === 'thinking' || status === 'transcribing';
  const Icon = listening ? Square : busy ? Loader2 : status === 'speaking' ? Volume2 : Mic;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className={`relative grid place-items-center ${big ? 'h-64 w-64 md:h-72 md:w-72' : 'h-20 w-20'}`}>
        {/* Halqalar */}
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className={`absolute rounded-full ${listening ? 'bg-coral/20' : 'bg-leaf/15'} ${dim}`}
            animate={
              listening
                ? { scale: 1 + level * (0.5 + i * 0.35) + i * 0.08, opacity: 0.55 - i * 0.15 }
                : status === 'idle'
                  ? { scale: [1, 1.25 + i * 0.18, 1], opacity: [0.35, 0, 0.35] }
                  : { scale: 1.1 + i * 0.12, opacity: 0.25 - i * 0.06 }
            }
            transition={listening ? { duration: 0.12 } : { duration: 2.8, repeat: Infinity, delay: i * 0.5, ease: 'easeInOut' }}
          />
        ))}
        <motion.button
          type="button"
          onClick={onClick}
          aria-label={listening ? "To'xtatish" : 'Gapirish'}
          whileTap={{ scale: 0.94 }}
          className={`relative z-10 grid ${dim} place-items-center rounded-full text-white shadow-[0_20px_50px_-12px_rgba(11,61,46,0.6)] transition-colors ${
            listening ? 'bg-coral' : 'bg-gradient-to-br from-leaf via-ink-2 to-ink'
          }`}
        >
          <span className="absolute inset-1 rounded-full border border-white/15" />
          <Icon className={`${big ? 'h-14 w-14' : 'h-7 w-7'} ${busy ? 'animate-spin' : ''}`} strokeWidth={2.2} />
        </motion.button>
      </div>
      {big && (
        <motion.p key={status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="text-xl font-semibold text-ink">
          {LABEL[status]}
        </motion.p>
      )}
    </div>
  );
}

export const statusLabel = (s: VoiceStatus) => LABEL[s];
