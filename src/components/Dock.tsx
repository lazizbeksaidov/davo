import { t } from '../i18n';
import { useState } from 'react';
import { SendHorizonal, X } from 'lucide-react';
import { LiquidOrb, clock, statusLabel } from './LiquidOrb';
import type { VoiceStatus } from '../store';

export function Dock({ status, live, showClock, reply, onReplyTap, onMic, onSend }: { status: VoiceStatus; live?: number; /** Qolgan vaqtni ko'rsatish: faqat obunachiga */ showClock?: boolean; reply?: string; onReplyTap?(): void; onMic(): void; onSend(t: string): void }) {
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState<string>(); // yopilgan javob matni (yangi javob kelsa yana ko'rinadi)
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  return (
    <div className="safe-bottom sticky bottom-0 z-30 px-3 pt-2">
      {reply && reply !== hidden && (
        <div className="glass glass-blur mx-auto mb-2 flex w-full max-w-4xl items-start gap-2 rounded-3xl py-2 pl-3 pr-1.5 lg:hidden">
          <button type="button" onClick={onReplyTap} className="flex min-w-0 flex-1 items-start gap-2.5 text-left">
            <img src="/img/logo.webp" alt="" aria-hidden className="mt-0.5 h-7 w-7 shrink-0" />
            <span className="line-clamp-2 text-base leading-snug">{reply}</span>
          </button>
          <button type="button" onClick={() => setHidden(reply)} aria-label={t('Javobni yopish')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-sand">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className="glass glass-blur mx-auto flex max-w-4xl items-center gap-2 rounded-full py-1.5 pl-1.5 pr-2">
        <LiquidOrb status={status} live={live !== undefined} onClick={onMic} size="sm" />
        {showClock && live !== undefined && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ${live <= 20 ? 'bg-coral/15 text-coral' : 'bg-mint text-ink'}`} aria-label="Jonli suhbatda qolgan vaqt">
            {clock(live)}
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-field/80 pl-5 pr-1.5 ring-1 ring-sand focus-within:ring-2 focus-within:ring-leaf">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={status === 'idle' ? t('Shu yerga yozing…') : statusLabel(status)}
            className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted focus-visible:outline-none"
            aria-label={t('Savolingizni yozing')}
          />
          <button type="button" onClick={submit} aria-label={t('Yuborish')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-deep-2 to-deep text-white shadow-md transition disabled:opacity-35" disabled={!text.trim()}>
            <SendHorizonal className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
