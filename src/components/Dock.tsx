import { t } from '../i18n';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SendHorizonal, X } from 'lucide-react';
import { LiquidOrb, clock, statusLabel } from './LiquidOrb';
import type { VoiceStatus } from '../store';

/** Javob tasmasi shuncha turadi: ikki qatorni shoshmasdan o'qishga yetadi, lekin ochiq oyna matnini uzoq to'sib turmaydi */
const NOTE_MS = 6000;

export function Dock({
  status,
  live,
  showClock,
  reply,
  replyId,
  chat,
  onReplyTap,
  onMic,
  onSend,
}: {
  status: VoiceStatus;
  live?: number;
  /** Qolgan vaqtni ko'rsatish: faqat obunachiga */
  showClock?: boolean;
  /** Yordamchining oxirgi javobi: vosita ochiq turganda suhbat pastda qolib ketadi, javob shu yerda qisqa ko'rinadi */
  reply?: string;
  /** Javob xabarining raqami: tasma har xabarda bir marta chiqadi (jonli suhbatda matn bo'lak-bo'lak keladi, raqam o'zgarmaydi) */
  replyId?: number;
  /** Suhbat bo'limi: javobning o'zi ekranda ko'rinib turganini bilish uchun */
  chat?: RefObject<HTMLElement | null>;
  onReplyTap?(): void;
  onMic(): void;
  onSend(t: string): void;
}) {
  const [text, setText] = useState('');
  const dock = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  // ---------- Javob tasmasi ----------
  // Har javob bir marta ko'rsatiladi: yopilgach (o'zi, tugma, ekranga tegish) o'sha javob qayta chiqmaydi.
  const noteKey = replyId ?? reply;
  const [open, setOpen] = useState<number | string>(); // tasma shu javob uchun ochiq
  const decided = useRef<number | string>(undefined); // shu javob bo'yicha qaror qabul qilingan
  const noteOn = !!reply && noteKey !== undefined && open === noteKey;
  const close = () => setOpen(undefined);

  // Chizilishdan oldin hal qilinadi (tasma kechikib yoki bir lahzaga chiqib qolmaydi).
  // Javobning o'zi ekranda ko'rinib turgan bo'lsa — odam suhbatni o'qiyapti — tasma uni takrorlab ustini to'smaydi.
  useLayoutEffect(() => {
    if (!reply || noteKey === undefined || decided.current === noteKey) return;
    decided.current = noteKey;
    const end = chat?.current?.getBoundingClientRect().bottom; // suhbat oxiri — oxirgi javobning oxiri
    const top = dock.current?.getBoundingClientRect().top;
    if (end !== undefined && top !== undefined && end > 0 && end <= top) return;
    setOpen(noteKey);
  }, [reply, noteKey, chat]);

  // Vosita yopilsa tasma ham ketadi: keyin o'sha oyna qayta ochilganda eski javob qaytib chiqmasin
  useEffect(() => {
    if (!reply) setOpen(undefined);
  }, [reply]);

  // Tasma ochiq oyna matnini to'sib turmasin: bir necha soniyadan keyin o'zi yo'qoladi, odam oynaga tegsa yoki uni aylantirsa — darhol.
  // Sahifani ilovaning o'zi aylantirganda (oyna ochilishi) yopilmaydi: faqat odamning harakati (tegish, g'ildirak) hisobga olinadi.
  // Sanoq tasma chiqqan paytdan boshlanadi: yangi javobda qaytadan, lekin o'sha javob matni o'sganda (jonli suhbat) emas —
  // uzun javobda ham tasma turib qolmaydi.
  useEffect(() => {
    if (!noteOn) return;
    const timer = setTimeout(close, NOTE_MS);
    const away = (e: Event) => {
      if (!(e.target instanceof Node && dock.current?.contains(e.target))) close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
    };
  }, [noteOn, noteKey]);

  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
    close(); // yangi savol ketdi: eski javob endi kerak emas
  };
  return (
    <div ref={dock} className="safe-bottom sticky bottom-0 z-30 px-3 pt-2">
      {/* Tasma oqimdan tashqarida (absolute): chiqqanda ham, yo'qolganda ham sahifa balandligi o'zgarmaydi va matn sakramaydi.
          Past ekranda (klaviatura ochiq, telefon yotqizilgan) chiqmaydi: u yerda oynaning birinchi qatorlarini to'sib qo'yardi. */}
      <AnimatePresence>
        {noteOn && (
          <motion.div
            key={noteKey}
            initial={reduced ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
            transition={{ duration: reduced ? 0 : 0.22, ease: 'easeOut' }}
            className="glass glass-blur absolute inset-x-3 bottom-full mx-auto flex max-w-4xl items-center gap-1 rounded-3xl py-1.5 pl-3 pr-1.5 lg:hidden [@media(max-height:540px)]:hidden"
          >
            <button
              type="button"
              onClick={() => {
                onReplyTap?.(); // suhbatga o'tiladi: to'liq javob o'sha yerda
                close();
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 py-1 text-left"
            >
              <img src="/img/logo.webp" alt="" aria-hidden className="h-7 w-7 shrink-0" />
              <span className="line-clamp-2 text-base leading-snug">{reply}</span>
            </button>
            <button type="button" onClick={close} aria-label={t('Javobni yopish')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sand">
              <X className="h-5 w-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="glass glass-blur mx-auto flex max-w-4xl items-center gap-2 rounded-full py-1.5 pl-1.5 pr-2">
        <LiquidOrb status={status} live={live !== undefined} onClick={onMic} size="sm" />
        {showClock && live !== undefined && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ${live <= 20 ? 'bg-coral/15 text-coral' : 'bg-mint text-ink'}`} aria-label={t('Jonli suhbatda qolgan vaqt')}>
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
