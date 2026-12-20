// «Suhbatlarim»: odamning barcha yozishmalari — fuqaro sifatida (o'z so'rovlari) ham, advokat sifatida (qabul qilganlari) ham.
// Hali hech bir advokat qabul qilmagan so'rov ham ro'yxatda turadi: «Advokat hali qabul qilmagan» deb ko'rsatiladi.
import { useEffect, useState } from 'react';
import { BadgeCheck, ChevronRight, Hourglass, Lock, MessagesSquare, RefreshCw, Send, WifiOff, X } from 'lucide-react';
import { requestLogin } from '../../account';
import type { ChatThread } from '../../domain/chat';
import type { Lang } from '../../domain/lang';
import { LAW_AREAS } from '../../domain/lawyers';
import { ago, tintOf } from '../cabinet/logic';
import { CABINET_TEXT } from '../cabinet/text';
import { loadThreads } from './api';
import type { ThreadsOutcome } from './logic';
import { CHAT_TEXT } from './text';

export function ChatList({ session, lang, onOpen, onClose }: { session: string; lang: Lang; onOpen(id: string): void; onClose(): void }) {
  const C = CHAT_TEXT[lang];
  const T = C.list;
  const A = CABINET_TEXT[lang].ago;
  const [out, setOut] = useState<ThreadsOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setOut(null);
    void loadThreads(session).then((r) => alive && setOut(r));
    return () => {
      alive = false;
    };
  }, [session, attempt]);

  const now = Date.now();
  const locale = lang === 'en' ? 'en-GB' : 'ru-RU';
  const when = (at: number) => {
    const a = ago(at, now);
    return a.unit === 'now' ? A.now : a.unit === 'date' ? new Date(at).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) : A[a.unit](a.n);
  };
  const btn = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 leading-tight font-bold';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-sand py-2 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate font-display text-[1.35rem] leading-tight font-bold tracking-tight">{T.title}</h2>
        <button type="button" onClick={onClose} aria-label={T.close} title={T.close} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand">
          <X className="size-6" aria-hidden />
        </button>
      </header>

      <div className="safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-3">
        {out === null ? (
          <div role="status" aria-busy className="grid gap-2.5">
            <span className="sr-only">{T.loading}</span>
            {[0, 1, 2].map((i) => (
              <div key={i} aria-hidden className="card h-20 motion-safe:animate-pulse" />
            ))}
          </div>
        ) : out.kind === 'ok' ? (
          out.threads.length ? (
            <ul className="grid gap-2.5">
              {out.threads.map((th) => (
                <li key={th.id}>
                  <ThreadRow th={th} lang={lang} when={when} onOpen={() => onOpen(th.id)} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="grid justify-items-center gap-2 px-5 py-10 text-center">
              <span aria-hidden className="tint-sud tint-badge grid size-16 place-items-center rounded-2xl">
                <MessagesSquare className="size-8" />
              </span>
              <p className="text-xl leading-tight font-bold">{T.emptyTitle}</p>
              <p className="max-w-xs leading-snug text-muted">{T.empty}</p>
              <button type="button" onClick={onClose} className={`glass mt-2 ${btn}`}>
                {T.close}
              </button>
            </div>
          )
        ) : out.kind === 'auth' ? (
          <div role="alert" className="grid justify-items-center gap-2 px-5 py-10 text-center">
            <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-gold-soft">
              <Lock className="size-8" />
            </span>
            <p className="text-xl leading-tight font-bold">{C.view.authTitle}</p>
            <p className="max-w-xs leading-snug text-muted">{C.view.auth}</p>
            <button type="button" onClick={() => requestLogin(C.view.loginReason)} className={`on-deep mt-2 bg-deep ${btn}`}>
              <Send className="size-5 shrink-0" aria-hidden /> {C.view.login}
            </button>
          </div>
        ) : (
          <div role="alert" className="grid justify-items-center gap-2 px-5 py-10 text-center">
            <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-coral/10 text-coral">
              <WifiOff className="size-8" />
            </span>
            <p className="text-xl leading-tight font-bold">{T.failedTitle}</p>
            <p className="max-w-xs leading-snug text-muted">{T.failed}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`on-deep mt-2 bg-deep ${btn}`}>
              <RefreshCw className="size-5 shrink-0" aria-hidden /> {T.retry}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ThreadRow({ th, lang, when, onOpen }: { th: ChatThread; lang: Lang; when(at: number): string; onOpen(): void }) {
  const T = CHAT_TEXT[lang].list;
  const area = th.area ? (LAW_AREAS[th.area]?.[lang] ?? th.area) : null;
  const role = th.role === 'lawyer' ? T.client : T.lawyer;
  const name = th.peer?.name ?? (th.role === 'client' ? CHAT_TEXT[lang].view.waitingTitle : T.client);
  const at = th.lastMsgAt ?? th.takenAt ?? th.createdAt;
  const line = th.status === 'open' ? T.waiting : th.lastMsgAt ? (th.lastFrom === th.role ? T.lastMine : '') : T.noMessages;
  return (
    <button type="button" onClick={onOpen} className="card flex min-h-20 w-full items-center gap-3 p-3.5 text-left">
      <span aria-hidden className={`${tintOf(th.area)} tint-badge grid size-12 shrink-0 place-items-center rounded-2xl`}>
        {th.status === 'open' ? <Hourglass className="size-6" /> : <MessagesSquare className="size-6" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[0.8rem] font-semibold tracking-wider text-muted uppercase">
            {role}
            {area && ` · ${area}`}
          </span>
          {at > 0 && <span className="shrink-0 text-[0.8rem] text-muted tabular-nums">{when(at)}</span>}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-lg leading-tight font-bold">
          <span className="truncate">{name}</span>
          {th.peer?.verified && <BadgeCheck className="size-5 shrink-0 text-leaf" aria-label={CHAT_TEXT[lang].view.verified} />}
        </span>
        {line && <span className={`mt-0.5 block truncate text-[0.9rem] ${th.status === 'open' ? 'text-muted' : 'text-leaf font-semibold'}`}>{line}</span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
    </button>
  );
}
