import { useState } from 'react';
import { SendHorizonal } from 'lucide-react';
import { LiquidOrb, statusLabel } from './LiquidOrb';
import type { VoiceStatus } from '../store';

export function Dock({ status, level, onMic, onSend }: { status: VoiceStatus; level: number; onMic(): void; onSend(t: string): void }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  return (
    <div className="sticky bottom-0 z-30 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2">
      <div className="glass mx-auto flex max-w-4xl items-center gap-2 rounded-full py-1 pl-1 pr-2">
        <LiquidOrb status={status} level={level} onClick={onMic} size="sm" />
        <div className="flex flex-1 items-center gap-2 rounded-full bg-white/70 pl-5 pr-1.5 ring-1 ring-white focus-within:ring-2 focus-within:ring-leaf">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={status === 'idle' ? 'Yoki shu yerga yozing…' : statusLabel(status)}
            className="h-14 flex-1 bg-transparent text-lg outline-none placeholder:text-muted"
            aria-label='Savolingizni yozing'
          />
          <button type="button" onClick={submit} aria-label="Yuborish" className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-leaf to-ink text-white shadow-md transition disabled:opacity-35" disabled={!text.trim()}>
            <SendHorizonal className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
