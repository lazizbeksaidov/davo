import { t } from '../i18n';
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ShieldCheck } from 'lucide-react';
import { DISCLAIMER } from '../domain/legal';
import type { Message, VoiceStatus } from '../store';

export function Chat({ messages, status, error, autoScroll = true }: { messages: Message[]; status: VoiceStatus; error?: string; autoScroll?: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoScroll) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, status, autoScroll]);
  return (
    <div className="flex flex-col gap-4">
      <AnimatePresence initial={false}>
        {messages.map((m) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className={m.role === 'user' ? 'self-end max-w-[85%]' : 'self-start max-w-full md:max-w-[92%]'}>
            {m.role === 'user' ? (
              <div className="rounded-3xl rounded-br-lg bg-gradient-to-br from-deep-2 to-deep px-4 py-3 text-lg text-white shadow-[0_12px_30px_-14px_rgba(11,61,46,0.7)] md:px-5">{m.text}</div>
            ) : (
              <div className="flex gap-2.5 md:gap-3">
                <img src="/img/logo.webp" alt="Davo" className="mt-1 h-9 w-9 shrink-0 drop-shadow" />
                <div>
                  <div className="glass rounded-3xl rounded-tl-lg px-4 py-3 text-lg leading-relaxed md:px-5">{m.text}</div>
                  <p className="mt-1.5 flex items-center gap-1.5 pl-2 text-sm text-muted">
                    <ShieldCheck className="h-4 w-4" /> {t(DISCLAIMER)}
                  </p>
                </div>
              </div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
      {(status === 'thinking' || status === 'transcribing') && (
        <div className="flex items-center gap-2 pl-12 text-muted" aria-live="polite">
          {[0, 1, 2].map((i) => (
            <motion.span key={i} className="h-2.5 w-2.5 rounded-full bg-leaf" animate={{ y: [0, -6, 0] }} transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.15 }} />
          ))}
        </div>
      )}
      {error && <div className="rounded-2xl bg-coral/10 px-4 py-3 text-coral">{error}</div>}
      <div ref={end} />
    </div>
  );
}
