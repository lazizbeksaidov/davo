import { useState } from 'react';
import { SendHorizonal } from 'lucide-react';
import { MicOrb, statusLabel } from './MicOrb';
import type { VoiceStatus } from '../store';

export function Dock({ status, level, onMic, onSend }: { status: VoiceStatus; level: number; onMic(): void; onSend(t: string): void }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  return (
    <div className="sticky bottom-0 z-30 border-t border-sand bg-cream/90 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-3">
        <MicOrb status={status} level={level} onClick={onMic} size="sm" />
        <div className="flex flex-1 items-center gap-2 rounded-full border-2 border-sand bg-white pl-5 pr-2 focus-within:border-leaf">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={status === 'idle' ? 'Yoki shu yerga yozing…' : statusLabel(status)}
            className="h-14 flex-1 bg-transparent text-lg outline-none placeholder:text-muted"
            aria-label='Savolingizni yozing'
          />
          <button type="button" onClick={submit} aria-label="Yuborish" className="grid h-11 w-11 place-items-center rounded-full bg-ink text-white disabled:opacity-40" disabled={!text.trim()}>
            <SendHorizonal className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
