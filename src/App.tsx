import { useEffect, useRef, useState } from 'react';
import { track, trackVisit } from './analytics';
import { motion } from 'motion/react';
import { ArrowLeft, Keyboard, Moon, RotateCcw, SendHorizonal, Sun, User, FileSearch } from 'lucide-react';
import { inMiniApp, loginFromMiniApp, logout, refreshAccount, useAccount } from './account';
import { LoginSheet } from './components/LoginSheet';
import { useAgent } from './agent/useAgent';
import { BottomNav, type Tab } from './components/BottomNav';
import { Calculators } from './pages/Calculators';
import { Documents } from './pages/Documents';
import { Profile, PROFILE_TEXT } from './pages/Profile';
import { Chat } from './components/Chat';
import { Dock } from './components/Dock';
import { LimitSheet } from './components/LimitSheet';
import { LiquidOrb, OrbStage, clock, statusHint, statusLabel } from './components/LiquidOrb';
import { WorkspacePanel } from './components/Workspace';
import type { Workspace } from './store';
import { toggleTheme, useTheme } from './theme';
import { LANG_LABEL, nextLang, UI, useLang } from './lang';
import { Onboarding } from './components/Onboarding';
import { getRole, isOnboarded, saveRole } from './role';
import { setMiniAppBack } from './miniapp';
import { Lawyers } from './pages/Lawyers';
import { initialOf } from './components/cabinet/logic';
import { t } from './i18n';

// Bosh sahifa bir ekranga sig'ishi kerak, shuning uchun past ekranda zichlashadi va bo'shagan joy sferaga qoladi:
// 760px dan pastda oraliqlar torayadi, 660px dan pastda "Masalan:" yorlig'i ham tushib qoladi. Telegram ichida chegaralar 110px
// yuqori (870 va 770): uning tepa va pastki panellari shuncha joy oladi, ekran balandligi esa o'zgarmaydi.
// ROW_H — yozish maydoni va ikki tugma qatorining balandligi (bir xil: almashganda ekran siljimaydi).
const ROW_H = 'min-h-[3rem] [@media(min-height:760px)]:min-h-[3.6rem] [.in-telegram_&]:[@media(max-height:869px)]:min-h-[3rem]';
const SIDE_BTN = `glass glass-blur inline-flex items-center justify-center gap-1.5 rounded-2xl px-2.5 text-[17px] leading-tight font-bold ${ROW_H}`;

function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/img/logo.webp" alt="Davo" className="size-11 rounded-2xl" />
      <span aria-hidden className={`davo-word ${compact ? 'hidden sm:inline-block' : ''}`} />
    </span>
  );
}

export default function App() {
  const { state, dispatch, send, toggleVoice, stopVoice } = useAgent();
  // Botdagi «Kabinet» tugmasi ilovani ?open=cabinet bilan ochadi: advokat to'g'ridan-to'g'ri o'z bo'limiga tushadi
  const [tab, setTab] = useState<Tab>(() => (['cabinet', 'chat'].includes(new URLSearchParams(location.search).get('open') ?? '') ? 'lawyers' : 'home'));
  const [typing, setTyping] = useState(false); // bosh sahifada "Savolni yozish" bosilgach maydon ochiladi
  const [draft, setDraft] = useState('');
  const session = state.messages.length > 0 || !!state.workspace;
  // Birinchi xabargacha vosita yopilsa ham sfera orqali ovozni to‘xtatish mumkin.
  const voiceActive = state.status !== 'idle' || !!state.live;
  const showHome = tab === 'home' || voiceActive;
  const account = useAccount();
  const showClock = !!account?.pro;
  const theme = useTheme();
  const lang = useLang();
  const T = UI[lang];
  const [intro, setIntro] = useState(() => !isOnboarded()); // birinchi kirishda til, tanishtiruv va toifa
  const [login, setLogin] = useState<{ open: boolean; reason?: string }>({ open: false });
  // Xato matni tayyor tarjima bo'lib saqlanadi: til almashganda eski tildagi xato yangi tildagi ekranda qolib ketmasin — olib tashlanadi
  useEffect(() => dispatch({ t: 'error' }), [lang, dispatch]);
  useEffect(() => {
    const signedIn = loginFromMiniApp();
    // Telegram ichida tashrif kirish tugagach yuboriladi: yangi odamning tashrifi hisobi bilan sanaladi (analytics.ts, trackVisit)
    void trackVisit(signedIn, inMiniApp());
    signedIn.then((acc) => {
      // Kirgan bo'lsa, obuna va advokat holatini kirishning o'zi yangilaydi (account.ts): shu yerda ikkinchi so'rov yuborilmaydi
      if (!acc) refreshAccount();
      // Toifa kirishdan oldin tanlangan bo'lsa, hisobga endi yoziladi
      const role = getRole();
      if (acc && role) track('onboard', role);
    });
    const onFocus = () => document.visibilityState === 'visible' && refreshAccount();
    document.addEventListener('visibilitychange', onFocus);
    const onLogin = (e: Event) => setLogin({ open: true, reason: (e as CustomEvent<string>).detail });
    window.addEventListener('davo:login', onLogin);
    return () => {
      window.removeEventListener('davo:login', onLogin);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  const open = (ws: Workspace) => {
    track(ws.kind === 'service' ? 'service_open' : 'tool_open', ws.id);
    dispatch({ t: 'open', ws });
  };
  // Yozilgan savol ham, bosilgan namuna ham shu bitta yo'ldan ketadi: chegaralar, kirish taklifi va statistika bir xil
  const ask = (text: string) => {
    send(text);
    setDraft('');
    setTyping(false);
  };
  const submitDraft = () => {
    if (draft.trim()) ask(draft);
  };
  const selectTab = (next: Tab) => {
    setTab(next);
    setTyping(false);
    window.scrollTo(0, 0);
  };
  const reset = () => {
    stopVoice();
    dispatch({ t: 'reset' });
    setDraft('');
    selectTab('home');
  };
  const signOut = () => {
    if (account && confirm(`${account.name}\n${t('Hisobdan chiqasizmi?')}`)) {
      reset();
      logout();
    }
  };
  // ---------- Orqaga qaytish ----------
  // Daraja: 0 — bosh sahifa; 1 — bo'lim (Hisoblash, Hujjatlar, Profil) yoki suhbat; 2 — ochiq vosita.
  // Har darajaga brauzer tarixida bitta yozuv mos keladi: telefonning "orqaga" imosi, brauzer tugmasi,
  // Telegram'ning "Orqaga"si va ekrandagi tugma — hammasi bir xil ishlaydi va ilovadan chiqarib yubormaydi.
  // Ochiq oyna (kirish yoki chegara) yana bitta daraja: "orqaga" avval oynani yopadi, ostidagi hujjat yoki ekranga tegmaydi
  const sheetOpen = login.open || !!state.paywall;
  const screenLevel = session ? (state.workspace ? 2 : 1) : tab !== 'home' ? 1 : 0;
  const level = screenLevel + (sheetOpen ? 1 : 0);
  const stepBack = () => {
    if (login.open) return setLogin({ open: false });
    if (state.paywall) return dispatch({ t: 'paywall' });
    if (state.workspace) return dispatch({ t: 'close' }); // oldingi vositaga yoki suhbatga
    if (session) return reset();
    if (tab !== 'home') selectTab('home');
  };
  const stepBackRef = useRef(stepBack);
  stepBackRef.current = stepBack;
  const pushed = useRef(0);
  const skipPop = useRef(0);
  useEffect(() => {
    if (level > pushed.current) {
      for (let i = pushed.current; i < level; i++) history.pushState({ davo: i + 1 }, '');
    } else if (level < pushed.current) {
      // Ekrandagi tugma bilan yopilgan bo'lsa, tarixdagi ortiqcha yozuvlar ham olib tashlanadi
      skipPop.current++;
      history.go(level - pushed.current);
    }
    pushed.current = level;
    setMiniAppBack(level > 0);
  }); // har chizilganda: "orqaga"dan keyin daraja o'zgarmasa ham (vosita → oldingi vosita) tarix yozuvi tiklanadi
  useEffect(() => {
    const onPop = () => {
      if (skipPop.current > 0) return void skipPop.current--;
      if (pushed.current === 0) return;
      pushed.current--;
      stepBackRef.current();
    };
    // Sahifa qayta yuklangan bo'lsa, tarixdagi eski belgi olib tashlanadi (aks holda birinchi "orqaga" hech narsa qilmaydi)
    if (history.state?.davo) history.replaceState(null, '');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Telefonda vosita ochilganda ekran tepasiga qaytamiz (natija ko'rinsin); javob pastdagi tasmada bir necha soniya ko'rinib, o'zi yo'qoladi
  const chatRef = useRef<HTMLElement>(null);
  const wsKey = state.workspace ? `${state.workspace.kind}:${state.workspace.id}` : '';
  useEffect(() => {
    if (wsKey && window.matchMedia('(max-width: 1023px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [wsKey]);
  const lastMsg = state.messages[state.messages.length - 1];
  const mobileReply = state.workspace && lastMsg?.role === 'assistant' ? lastMsg.text : undefined;
  const pageTitle = !session && !showHome ? { calculators: T.calc, documents: T.docs, lawyers: T.lawyersTitle, profile: T.profile }[tab as 'calculators' | 'documents' | 'lawyers' | 'profile'] : undefined;
  const plainBtn = 'grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-sand/70';

  return (
    // Ovoz paytida pastki menyu ko'rinmaydi va bosilmaydi, lekin joyi saqlanadi: sfera bosilganda ekran sakramaydi
    <div className={`grain flex min-h-dvh flex-col ${voiceActive ? '[&>nav]:invisible' : ''}`}>
      <div className="aurora" aria-hidden>
        <span className="a1" />
        <span className="a2" />
        <span className="a3" />
      </div>

      <header className={`mx-auto flex w-full items-center justify-between gap-2 px-4 py-3 md:px-5 md:py-4 ${session ? 'max-w-6xl' : 'max-w-md'}`}>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {screenLevel > 0 && (
            <button type="button" onClick={() => history.back()} aria-label={T.back} title={T.back} className={`web-back -ml-2 ${plainBtn}`}>
              <ArrowLeft className="h-6 w-6" />
            </button>
          )}
          {pageTitle ? (
            // Ichki bo'limlarda logo o'rnida sahifa nomi turadi: kontent bir qator yuqoriroqdan boshlanadi
            <h1 className="truncate font-display text-[clamp(0.95rem,calc((100vw_-_14rem)/6.2),1.75rem)] leading-tight font-bold tracking-tight">{pageTitle}</h1>
          ) : session ? (
            <button type="button" onClick={reset} aria-label={t('Bosh sahifa')}>
              <Logo compact />
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          {session && (
            <button type="button" onClick={reset} aria-label={T.newq} className="glass mr-1 inline-flex h-11 items-center gap-2 rounded-full px-4 font-semibold transition hover:ring-2 hover:ring-leaf">
              <RotateCcw className="h-4 w-4" /> <span className="hidden sm:inline">{T.newq}</span>
            </button>
          )}
          <button type="button" onClick={nextLang} className={`${plainBtn} text-[15px] font-bold tracking-tight`} aria-label={`${T.language}: ${LANG_LABEL[lang].name}`} title={LANG_LABEL[lang].name}>
            {LANG_LABEL[lang].short}
          </button>
          <button type="button" onClick={toggleTheme} className={plainBtn} aria-label={theme === 'dark' ? t('Kunduzgi rejim') : t('Tungi rejim')} title={theme === 'dark' ? t('Kunduzgi rejim') : t('Tungi rejim')}>
            {theme === 'dark' ? <Sun className="h-[22px] w-[22px]" /> : <Moon className="h-[22px] w-[22px]" />}
          </button>
          {account ? (
            <button type="button" onClick={signOut} title={`${account.name} — ${PROFILE_TEXT[lang].logout}`} aria-label={t('Hisob')} className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-deep-2 to-deep font-bold on-deep">
              {/* Bosh harf butun belgi bo'yicha olinadi (Profildagi kabi): emoji bilan boshlangan ism yarmidan kesilib, buzuq belgi chiqmaydi */}
              {initialOf(account.name)}
              {account.pro && <span className="absolute -bottom-1 -right-1 rounded-full bg-gold px-1 py-0.5 text-[9px] font-bold leading-none on-gold">PRO</span>}
            </button>
          ) : (
            <button type="button" onClick={() => setLogin({ open: true })} aria-label={t('Kirish')} title={t('Telegram orqali kirish')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-sand bg-paper transition hover:border-leaf">
              <User className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {!session && !showHome && (
        <main key={tab} className="rise mx-auto w-full max-w-md flex-1 px-4 pt-1 pb-2">
          {tab === 'calculators' && <Calculators onOpen={open} />}
          {tab === 'documents' && <Documents draft={state.history.find((item) => item.kind === 'document')} onOpen={open} />}
          {tab === 'lawyers' && <Lawyers />}
          {tab === 'profile' && <Profile onLogout={signOut} onIntro={() => setIntro(true)} />}
        </main>
      )}

      {!session && showHome && (
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-5 pb-1 text-center">
          {/* Sarlavha ekran eniga ham, balandligiga ham qaraydi: past ekranda biroz kichrayib, sferaga joy beradi */}
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-[clamp(4px,calc(12dvh-80px),40px)] font-display text-[clamp(2rem,min(10.7vw,5.4dvh),2.6rem)] font-bold leading-[1.08] tracking-tight">
            {T.head1}
            <br />
            <span className="text-leaf">{T.head2}</span>
          </motion.h1>

          <OrbStage>
            <LiquidOrb status={state.status} live={!!state.live} onClick={toggleVoice} />
          </OrbStage>

          {/* Ovoz paytida blok balandligi qotiriladi: uzun izohning ikkinchi qatori pastdagi (shu payt ko'rinmaydigan) namunalar o'rniga tushadi, sfera qimirlamaydi */}
          <div aria-live="polite" className={`mt-1 ${voiceActive && !state.error ? 'h-[3.75rem]' : 'min-h-[3.75rem]'}`}>
            <p className="text-2xl font-bold tracking-tight">{state.status === 'idle' ? T.tap : statusLabel(state.status)}</p>
            {/* Qolgan vaqt faqat obunachiga ko'rinadi (u o'z daqiqalarini boshqaradi); bepul suhbatda sanoq yo'q — tugagach taklif chiqadi */}
            <p className={`mt-1 text-base ${showClock && state.live && state.live.left <= 20 ? 'font-bold text-coral' : 'text-muted'}`}>
              {state.live ? `${showClock ? `${clock(state.live.left)} ${T.left} · ` : ''}${statusHint(state.status, true)}` : state.status === 'idle' ? T.free : statusHint(state.status)}
            </p>
          </div>
          {state.error && <p className="mt-1.5 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{state.error}</p>}

          {/* Namuna savollar: bitta qator, sig'masa yon tomonga suriladi. Qator ustundan keng — ekran chetidan chetigacha (w-screen),
              keng ekranda esa sig'adi va o'rtada turadi. Faqat tinch holatda bosiladi; ovoz paytida ko'rinmaydi, lekin joyi saqlanadi — ekran sakramaydi */}
          <div role="group" aria-label={T.eg} className={`mt-2 w-screen max-w-[54rem] shrink-0 ${voiceActive ? 'invisible' : ''}`}>
            {/* Xato matni chiqqanda joy tor: yorliq vaqtincha tushib qoladi, namunalarning o'zi qoladi */}
            {!state.error && (
              <p aria-hidden className="mb-1 hidden px-5 text-left text-[14px] leading-4 font-semibold text-muted [@media(min-height:660px)_and_(max-width:639px)]:block [.in-telegram_&]:[@media(max-height:769px)]:hidden">
                {T.eg}
              </p>
            )}
            {/* py/-my: fokus halqasi qirqilmasin. Chetdagi bo'shliq ichki qatorda: oxirgi tugma ham ekran chetiga yopishmaydi */}
            <div className="-my-2 flex scroll-px-5 overflow-x-auto overscroll-x-contain py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="mx-auto flex w-max shrink-0 items-center gap-2 px-5">
                {/* Keng ekranda yorliq qatorning o'zida: balandlik olmaydi */}
                <span aria-hidden className="hidden text-[15px] font-semibold text-muted sm:inline">
                  {T.eg}
                </span>
                {T.examples.map((q) => (
                  // onMouseDown: yozish maydoni ochiq bo'lsa fokus yo'qolib, qator o'rnidan siljib ketmasin
                  <button key={q} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => ask(q)} className="press inline-flex min-h-[46px] shrink-0 items-center rounded-full border border-leaf/25 bg-mint/70 px-4 text-[16px] font-semibold whitespace-nowrap hover:border-leaf focus-visible:!rounded-full">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {typing ? (
            <div className={`mt-2 flex w-full items-center gap-2 rounded-2xl border-2 border-leaf bg-field py-0.5 pl-4 pr-1 ${ROW_H}`}>
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitDraft()}
                onBlur={() => !draft.trim() && setTyping(false)}
                placeholder={T.placeholder}
                aria-label={T.placeholder}
                className="h-10 min-w-0 flex-1 bg-transparent text-lg placeholder:text-muted"
              />
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={submitDraft} disabled={!draft.trim()} aria-label={t('Yuborish')} className="on-deep grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-deep disabled:opacity-35">
                <SendHorizonal className="h-5 w-5" />
              </button>
            </div>
          ) : (
            // Ikkala tugma teng og'irlikda: sig'sa teng yarimdan, sig'masa uzun yozuvli tugma so'zi bir qatorga sig'guncha kengayadi (matn 16px dan kichraymaydi)
            <div className="mt-2 grid w-full grid-cols-[minmax(min-content,1fr)_minmax(calc(50%-0.25rem),max-content)] gap-2">
              <button type="button" onClick={() => setTyping(true)} className={SIDE_BTN}>
                <Keyboard className="size-5 shrink-0 text-leaf" aria-hidden /> {T.write}
              </button>
              <button type="button" onClick={() => open({ kind: 'analysis', id: 'analysis', values: {} })} className={SIDE_BTN}>
                <FileSearch className="size-5 shrink-0 text-(--color-t-uy)" aria-hidden /> {T.check}
              </button>
            </div>
          )}

          <p className="pt-1 text-center text-[14px] leading-5 text-balance text-muted [@media(min-height:760px)]:pt-3 [.in-telegram_&]:[@media(max-height:869px)]:pt-1">{T.disclaimer}</p>
        </main>
      )}

      {session && (
        <main className="mx-auto grid w-full max-w-6xl flex-1 gap-5 px-4 pb-10 md:px-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <section ref={chatRef} className="order-2 min-w-0 scroll-mt-4 lg:order-1">
            <Chat messages={state.messages} status={state.status} error={state.error} autoScroll={!state.workspace || window.matchMedia('(min-width: 1024px)').matches} />
            {!state.messages.length && <p className="text-lg text-muted">{t('Savolingizni ayting yoki yozing — Davo shu vositada yordam beradi.')}</p>}
          </section>
          <section className="order-1 min-w-0 lg:order-2">
            {state.workspace ? (
              <div className="lg:sticky lg:top-4">
                <WorkspacePanel
                  ws={state.workspace}
                  history={state.history.filter((entry) => !entry.closed)}
                  onChange={(key, value) => dispatch({ t: 'set', key, value })}
                  onAsk={(t) => send(t)}
                  onOpen={open}
                  onClose={() => dispatch({ t: 'close' })}
                  onVoice={state.live ? undefined : toggleVoice}
                />
              </div>
            ) : (
              <div className="card hidden place-items-center gap-4 p-10 text-center text-lg text-muted lg:grid">
                <img src="/img/cat-sud.webp" alt="" aria-hidden className="h-28 w-28 opacity-90" />
                {t('Davo kerakli vositani shu yerda ochadi.')}
              </div>
            )}
          </section>
        </main>
      )}

      {!session && <BottomNav active={tab} onSelect={selectTab} />}

      {/* Suhbat ochilgach mikrofon va yozish maydoni pastda turadi */}
      {session && <Dock status={state.status} live={state.live?.left} showClock={showClock} reply={mobileReply} replyId={lastMsg?.id} chat={chatRef} onReplyTap={() => chatRef.current?.scrollIntoView({ behavior: 'smooth' })} onMic={toggleVoice} onSend={(t) => send(t)} />}

      {intro && (
        <Onboarding
          initialRole={getRole()}
          onDone={(role) => {
            saveRole(role);
            setIntro(false);
          }}
        />
      )}
      <LimitSheet
        tier={state.paywall}
        onClose={() => dispatch({ t: 'paywall' })}
        // «Yozib davom etaman»: bosh sahifada yozish maydoni ochiladi, suhbatda pastdagi yozish maydoniga fokus beriladi
        onWrite={() => (session ? document.querySelector<HTMLInputElement>('.safe-bottom input')?.focus() : setTyping(true))}
      />
      <LoginSheet open={login.open} reason={login.reason} onClose={() => setLogin({ open: false })} />
    </div>
  );
}
