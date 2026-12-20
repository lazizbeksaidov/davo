// «Suhbatlarim» ekrani: Advokat bo'limi ustida butun ekranni egallaydi (pastki menyu ham yopiladi — yozish maydoni klaviatura ustida turadi).
// Kirilmagan bo'lsa ilovaning o'z kirish oynasi ochiladi; kirilgach shu ekran o'zi davom etadi.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Lock, MessagesSquare, Send, X } from 'lucide-react';
import { requestLogin, useAccount } from '../../account';
import type { Lang } from '../../domain/lang';
import { ChatList } from './ChatList';
import { ChatView } from './ChatView';
import { CHAT_TEXT } from './text';

/** list — suhbatlar ro'yxati; chat — bitta yozishma (`back`: orqaga bosilsa ro'yxatga qaytiladimi yoki ekran yopiladimi) */
export type ChatRoute = { view: 'list' } | { view: 'chat'; id: string; back: 'list' | 'close' };

export function ChatScreen({ route, lang, onRoute }: { route: ChatRoute; lang: Lang; onRoute(next: ChatRoute | null): void }) {
  const C = CHAT_TEXT[lang];
  const session = useAccount()?.session ?? null;
  const close = () => onRoute(null);
  const back = () => onRoute(route.view === 'chat' && route.back === 'list' ? { view: 'list' } : null);

  // Ekran ochiq paytda orqadagi sahifa surilmaydi; Esc — orqaga
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Portal: sahifa animatsiyasi (main.rise) ota elementga transform beradi — fixed qatlam aks holda ekranni emas, sahifani to'ldirardi
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={C.list.title} className="tg-top fixed inset-0 z-40 flex justify-center bg-cream">
      <div className="flex h-full w-full max-w-md min-w-0 flex-col">
        {!session ? (
          <>
            <header className="flex items-center justify-end p-2">
              <button type="button" onClick={close} aria-label={C.list.close} title={C.list.close} className="grid size-11 place-items-center rounded-full hover:bg-sand">
                <X className="size-6" aria-hidden />
              </button>
            </header>
            <div className="grid flex-1 content-center justify-items-center gap-2 px-6 pb-16 text-center">
              <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-gold-soft">
                <Lock className="size-8" />
              </span>
              <p className="text-xl leading-tight font-bold">{C.view.authTitle}</p>
              <p className="max-w-xs leading-snug text-muted">{C.view.auth}</p>
              <button type="button" onClick={() => requestLogin(C.view.loginReason)} className="on-deep mt-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 leading-tight font-bold">
                <Send className="size-5 shrink-0" aria-hidden /> {C.view.login}
              </button>
            </div>
          </>
        ) : route.view === 'chat' ? (
          // Sessiya almashsa (boshqa hisob) yozishma noldan yuklanadi: oldingi hisobning xabarlari ekranda qolmaydi
          <ChatView key={`${session}:${route.id}`} session={session} id={route.id} lang={lang} onBack={back} />
        ) : (
          <ChatList key={session} session={session} lang={lang} onOpen={(id) => onRoute({ view: 'chat', id, back: 'list' })} onClose={close} />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Advokat bo'limidagi «Suhbatlarim» tugmasi (kirgan foydalanuvchiga: fuqaroga ham, advokatga ham) */
export function ChatEntry({ lang, onOpen }: { lang: Lang; onOpen(): void }) {
  const T = CHAT_TEXT[lang].entry;
  return (
    <button type="button" onClick={onOpen} className="card flex min-h-16 w-full items-center gap-3 p-3.5 text-left">
      <span aria-hidden className="tint-mehnat tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
        <MessagesSquare className="size-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg leading-tight font-bold">{T.title}</span>
        <span className="block text-[0.9rem] leading-snug text-muted">{T.sub}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
    </button>
  );
}
