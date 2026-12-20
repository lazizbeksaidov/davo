// Bitta yozishma: fuqaro va so'rovni qabul qilgan advokat Davo ichida yozishadi. Tepada so'rov matni va AI xulosasi (yig'iladigan karta),
// o'rtada xabarlar, pastda yozish maydoni. Yangi xabarlar CHAT_POLL_MS da bir so'raladi — faqat sahifa ko'rinib turganda va odam
// yaqinda ekranga tekkan bo'lsa (unutilgan ochiq oyna bazani o'qib turmaydi). Yuborilgan xabar darhol ko'rinadi, yetib bormasa — «Qayta yuborish».
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, BadgeCheck, ChevronDown, Clock, Hourglass, Lock, MapPin, RefreshCw, Send, Sparkles, TriangleAlert, WifiOff } from 'lucide-react';
import { requestLogin } from '../../account';
import { CHAT_TEXT_MAX, type ChatMessage, type ChatThread } from '../../domain/chat';
import type { Lang } from '../../domain/lang';
import { LAW_AREAS } from '../../domain/lawyers';
import { t } from '../../i18n';
import { IDLE_MS } from '../cabinet/logic';
import { loadMessages, sendMessage } from './api';
import { cleanMessage, lastAt, mergeMessages, msgTime, pollEvery, showCounter } from './logic';
import { CHAT_TEXT, type ChatText } from './text';

type Phase = 'loading' | 'ready' | 'forbidden' | 'gone' | 'auth' | 'error';
/** Hali serverga yetmagan (yoki yetmay qolgan) o'z xabarim */
interface Pending {
  key: string;
  text: string;
  state: 'sending' | 'failed';
}

/** Kompyuterda Enter yuboradi (Shift+Enter — yangi qator); telefonda Enter doim yangi qator */
const enterSends = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

export function ChatView({ session, id, lang, onBack }: { session: string; id: string; lang: Lang; onBack(): void }) {
  const C = CHAT_TEXT[lang];
  const T = C.view;
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState<'busy' | 'notTaken' | null>(null);
  const [draft, setDraft] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [showReq, setShowReq] = useState<boolean | null>(null);
  const alive = useRef(true);
  const seq = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Pastda turibmizmi: yangi xabar kelganda faqat shunda pastga suriladi (eski xabarni o'qiyotgan odamni sakratmaymiz) */
  const stick = useRef(true);
  const lastActive = useRef(Date.now());

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Ekranga tegish — «odam shu yerda»: uzoq tegilmasa yangilanish to'xtaydi, tegilishi bilan qayta boshlanadi
  useEffect(() => {
    const touch = () => {
      lastActive.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
    };
  }, []);

  // Yuklash va yangilash. `after` — faqat yangilanishda kelgan eng yangi xabar vaqti: o'zim yuborgan xabar vaqti olinmaydi,
  // aks holda shu orada suhbatdosh yozgan (vaqti biroz oldinroq) xabar o'tkazib yuborilardi. Bir xil xabar ikki marta chiqmaydi (ID bo'yicha)
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let stopped = false;
    let polled = 0;
    let status: ChatThread['status'] = 'taken';
    setPhase('loading');
    setThread(null);
    setMessages([]);
    setPending([]);
    setOffline(false);

    const schedule = () => {
      clearTimeout(timer);
      if (live && !stopped) timer = setTimeout(() => void tick(false), pollEvery(status));
    };
    const tick = async (first: boolean) => {
      if (!live || stopped || busy) return;
      if (!first && (document.visibilityState !== 'visible' || Date.now() - lastActive.current > IDLE_MS)) return schedule();
      busy = true;
      const out = await loadMessages(session, id, first ? 0 : polled);
      busy = false;
      if (!live) return;
      if (out.kind === 'ok') {
        polled = Math.max(polled, lastAt(out.messages));
        status = out.thread.status;
        setThread(out.thread);
        setMessages((prev) => mergeMessages(prev, out.messages));
        setOffline(false);
        setPhase('ready');
        if (out.thread.status === 'taken') setNotice((n) => (n === 'notTaken' ? null : n));
      } else if (out.kind === 'forbidden' || out.kind === 'gone' || out.kind === 'auth') {
        stopped = true;
        setPhase(out.kind);
        return;
      } else if (first) {
        stopped = true;
        setPhase('error');
        return;
      } else setOffline(true);
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped) return;
      lastActive.current = Date.now();
      clearTimeout(timer);
      void tick(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    void tick(true);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, id, attempt]);

  // Yangi xabar yoki o'zim yozganim: pastda turgan bo'lsam pastga suriladi
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, pending, phase]);
  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  const deliver = async (key: string, text: string) => {
    setPending((list) => (list.some((p) => p.key === key) ? list.map((p) => (p.key === key ? { ...p, state: 'sending' } : p)) : [...list, { key, text, state: 'sending' }]));
    setNotice(null);
    stick.current = true;
    const out = await sendMessage(session, id, text);
    if (!alive.current) return;
    if (out.kind === 'ok') {
      setPending((list) => list.filter((p) => p.key !== key));
      setMessages((prev) => mergeMessages(prev, [out.message]));
      return;
    }
    if (out.kind === 'empty') return setPending((list) => list.filter((p) => p.key !== key));
    if (out.kind === 'forbidden' || out.kind === 'gone' || out.kind === 'auth') return setPhase(out.kind);
    setPending((list) => list.map((p) => (p.key === key ? { ...p, state: 'failed' } : p)));
    if (out.kind === 'not_taken') {
      setNotice('notTaken');
      setThread((th) => (th ? { ...th, status: 'open' } : th));
    } else if (out.kind === 'busy') setNotice('busy');
  };

  const canWrite = phase === 'ready' && thread?.status === 'taken';
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = cleanMessage(draft);
    if (!text || !canWrite) return;
    setDraft('');
    if (field.current) field.current.style.height = '';
    void deliver(`local-${++seq.current}`, text);
    field.current?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && enterSends()) {
      e.preventDefault();
      submit();
    }
  };
  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const peerRole = thread?.role === 'lawyer' ? C.list.client : C.list.lawyer;
  const title = thread?.peer?.name ?? (thread ? (thread.role === 'client' ? T.waitingTitle : C.list.client) : '');
  const area = thread?.area ? (LAW_AREAS[thread.area]?.[lang] ?? thread.area) : null;
  // So'rov kartasi: advokat uchun va hali xabar yo'q paytda ochiq turadi, keyin odamning o'zi yig'adi/ochadi
  const reqOpen = showReq ?? (thread?.role === 'lawyer' || messages.length === 0);
  const now = Date.now();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-sand px-2 py-2">
        <button type="button" onClick={onBack} aria-label={T.back} title={T.back} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand">
          <ArrowLeft className="size-6" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          {thread ? (
            <>
              <p className="text-[0.8rem] leading-tight font-semibold tracking-wider text-muted uppercase">{peerRole}</p>
              <h2 className="flex min-w-0 items-center gap-1.5 text-lg leading-tight font-bold">
                <span className="truncate">{title}</span>
                {thread.peer?.verified && (
                  <span title={T.verified} className="shrink-0 text-leaf">
                    <BadgeCheck className="size-5" aria-hidden />
                    <span className="sr-only">{T.verified}</span>
                  </span>
                )}
              </h2>
            </>
          ) : (
            <div aria-hidden className="h-9 w-40 rounded-xl bg-sand motion-safe:animate-pulse" />
          )}
        </div>
      </header>

      {phase === 'ready' && thread ? (
        <>
          <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
            <section className="card mb-3 overflow-hidden">
              <button type="button" aria-expanded={reqOpen} aria-controls="chat-request" onClick={() => setShowReq(!reqOpen)} className="flex min-h-12 w-full items-center gap-2 px-4 text-left font-semibold">
                <span className="min-w-0 flex-1 truncate">
                  {T.request}
                  {area && <span className="font-normal text-muted"> · {area}</span>}
                </span>
                <ChevronDown className={`size-5 shrink-0 transition-transform ${reqOpen ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {reqOpen && (
                <div id="chat-request" className="grid gap-2.5 px-4 pb-4">
                  {thread.region && (
                    <p className="flex items-center gap-1.5 text-[0.9rem] text-muted">
                      <MapPin className="size-4 shrink-0" aria-hidden /> {t(thread.region)}
                    </p>
                  )}
                  {thread.summary && <Summary label={T.summary} note={T.summaryNote} text={thread.summary} />}
                  <p className={`leading-relaxed whitespace-pre-line wrap-anywhere ${thread.text ? '' : 'text-muted'}`}>{thread.text || T.noText}</p>
                </div>
              )}
            </section>

            {thread.status === 'open' && (
              <p role="status" className="mb-3 flex items-start gap-2 rounded-2xl bg-gold-soft px-3.5 py-3 leading-snug">
                <Hourglass className="mt-0.5 size-5 shrink-0" aria-hidden /> {T.openNote}
              </p>
            )}
            {thread.status === 'taken' && !messages.length && !pending.length && <p className="px-4 py-6 text-center leading-snug text-muted">{T.empty}</p>}

            <ol aria-live="polite" aria-relevant="additions" className="grid gap-1.5">
              {messages.map((m) => (
                <Bubble key={m.id} mine={m.from === thread.role} text={m.text} meta={msgTime(m.at, now)} />
              ))}
              {pending.map((p) => (
                <Bubble key={p.key} mine text={p.text} meta={p.state === 'sending' ? T.sending : T.failed} failed={p.state === 'failed'} sending={p.state === 'sending'}>
                  {p.state === 'failed' && (
                    <span className="mt-1.5 flex flex-wrap justify-end gap-1.5">
                      <button type="button" onClick={() => void deliver(p.key, p.text)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-paper px-3.5 text-[0.9rem] font-bold text-ink">
                        <RefreshCw className="size-4 shrink-0" aria-hidden /> {T.retry}
                      </button>
                      <button type="button" onClick={() => setPending((list) => list.filter((x) => x.key !== p.key))} className="inline-flex min-h-11 items-center rounded-full px-3 text-[0.9rem] font-semibold underline underline-offset-2">
                        {T.remove}
                      </button>
                    </span>
                  )}
                </Bubble>
              ))}
            </ol>
          </div>

          {(offline || notice) && (
            <p role="status" className="mx-3 mb-1 flex items-start gap-2 rounded-2xl bg-coral/10 px-3.5 py-2 text-[0.9rem] leading-snug text-coral">
              {offline ? <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
              {notice === 'notTaken' ? T.notTaken : notice === 'busy' ? T.busy : T.offline}
            </p>
          )}

          <form onSubmit={submit} className="safe-bottom border-t border-sand px-3 pt-2">
            {canWrite ? (
              <div className="flex items-end gap-2">
                <label htmlFor="chat-input" className="sr-only">
                  {T.placeholder}
                </label>
                <textarea
                  id="chat-input"
                  ref={field}
                  rows={1}
                  maxLength={CHAT_TEXT_MAX}
                  value={draft}
                  placeholder={T.placeholder}
                  aria-describedby={showCounter(draft.length) ? 'chat-count' : undefined}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    grow(e.target);
                  }}
                  onKeyDown={onKey}
                  className="field max-h-40 min-h-12 flex-1 resize-none py-2.5 text-base leading-snug"
                />
                <button type="submit" disabled={!cleanMessage(draft)} aria-label={T.send} title={T.send} className="on-deep grid size-12 shrink-0 place-items-center rounded-full bg-deep transition-opacity disabled:opacity-50">
                  <Send className="size-5" aria-hidden />
                </button>
              </div>
            ) : (
              <p className="flex min-h-12 items-center gap-2 text-[0.92rem] leading-snug text-muted">
                <Lock className="size-4 shrink-0" aria-hidden /> {T.openNote}
              </p>
            )}
            {canWrite && showCounter(draft.length) && (
              <p id="chat-count" className={`mt-1 text-right text-sm tabular-nums ${draft.length >= CHAT_TEXT_MAX - 50 ? 'font-bold text-coral' : 'text-muted'}`}>
                {T.counter(draft.length, CHAT_TEXT_MAX)}
              </p>
            )}
          </form>
        </>
      ) : phase === 'loading' || phase === 'ready' ? (
        <div role="status" aria-busy className="grid flex-1 content-start gap-2.5 p-3">
          <span className="sr-only">{T.loading}</span>
          {[0, 1, 2].map((i) => (
            <div key={i} aria-hidden className={`h-14 w-3/4 rounded-2xl bg-sand motion-safe:animate-pulse ${i % 2 ? 'ml-auto' : ''}`} />
          ))}
        </div>
      ) : (
        <Problem phase={phase} T={T} reload={C.list.retry} onBack={onBack} onRetry={() => setAttempt((n) => n + 1)} />
      )}
    </div>
  );
}

function Summary({ label, note, text }: { label: string; note: string; text: string }) {
  return (
    <div className="rounded-2xl bg-mint px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[0.85rem] font-bold tracking-wider text-leaf uppercase">
        <Sparkles className="size-4 shrink-0" aria-hidden /> {label}
      </p>
      <p className="mt-1 leading-relaxed whitespace-pre-line wrap-anywhere">{text}</p>
      <p className="mt-1.5 text-[0.8rem] leading-snug text-muted">{note}</p>
    </div>
  );
}

function Bubble({ mine, text, meta, failed, sending, children }: { mine: boolean; text: string; meta: string; failed?: boolean; sending?: boolean; children?: ReactNode }) {
  const tone = failed ? 'bg-coral/10 text-ink border border-coral/40' : mine ? 'on-deep bg-deep' : 'card';
  return (
    <li className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[85%] min-w-0 rounded-3xl px-3.5 py-2 ${mine ? 'rounded-br-md' : 'rounded-bl-md'} ${tone}`}>
        <p className="leading-snug whitespace-pre-line wrap-anywhere">{text}</p>
        <p className={`mt-0.5 flex items-center justify-end gap-1 text-[0.75rem] tabular-nums ${failed ? 'font-bold text-coral' : 'opacity-75'}`}>
          {sending && <Clock className="size-3 shrink-0" aria-hidden />}
          {meta}
        </p>
        {children}
      </div>
    </li>
  );
}

function Problem({ phase, T, reload, onBack, onRetry }: { phase: Exclude<Phase, 'loading' | 'ready'>; T: ChatText['view']; reload: string; onBack(): void; onRetry(): void }) {
  const info = {
    forbidden: { title: T.forbiddenTitle, text: T.forbidden, Icon: Lock },
    gone: { title: T.goneTitle, text: T.gone, Icon: TriangleAlert },
    auth: { title: T.authTitle, text: T.auth, Icon: Lock },
    error: { title: T.errorTitle, text: T.error, Icon: WifiOff },
  }[phase];
  const btn = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 leading-tight font-bold';
  return (
    <div role="alert" className="grid flex-1 content-center justify-items-center gap-2 px-6 py-8 text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-gold-soft">
        <info.Icon className="size-8" />
      </span>
      <p className="text-xl leading-tight font-bold">{info.title}</p>
      <p className="max-w-xs leading-snug text-muted">{info.text}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {phase === 'error' && (
          <button type="button" onClick={onRetry} className={`on-deep bg-deep ${btn}`}>
            <RefreshCw className="size-5 shrink-0" aria-hidden /> {reload}
          </button>
        )}
        {phase === 'auth' && (
          <button type="button" onClick={() => requestLogin(T.loginReason)} className={`on-deep bg-deep ${btn}`}>
            <Send className="size-5 shrink-0" aria-hidden /> {T.login}
          </button>
        )}
        <button type="button" onClick={onBack} className={`glass ${btn}`}>
          <ArrowLeft className="size-5 shrink-0" aria-hidden /> {T.back}
        </button>
      </div>
    </div>
  );
}
