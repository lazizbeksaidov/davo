import { useState } from 'react';
import { SendHorizonal } from 'lucide-react';
import { LiquidOrb, clock, statusLabel } from './LiquidOrb';
import type { VoiceStatus } from '../store';

export function Dock({ status, live, onMic, onSend }: { status: VoiceStatus; live?: number; onMic(): void; onSend(t: string): void }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  return (
    <div className="sticky bottom-0 z-30 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2">
      <div className="glass glass-blur mx-auto flex max-w-4xl items-center gap-2 rounded-full py-1.5 pl-1.5 pr-2">
        <LiquidOrb status={status} live={live !== undefined} onClick={onMic} size="sm" />
        {live !== undefined && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ${live <= 20 ? 'bg-coral/15 text-coral' : 'bg-mint text-ink'}`} aria-label="Jonli suhbatda qolgan vaqt">
            {clock(live)}
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-field/80 pl-5 pr-1.5 ring-1 ring-sand focus-within:ring-2 focus-within:ring-leaf">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={status === 'idle' ? 'Yoki shu yerga yozing…' : statusLabel(status)}
            className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted"
            aria-label='Savolingizni yozing'
          />
          <button type="button" onClick={submit} aria-label="Yuborish" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-deep-2 to-deep text-white shadow-md transition disabled:opacity-35" disabled={!text.trim()}>
            <SendHorizonal className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
