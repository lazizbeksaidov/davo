import { useEffect, useRef, useState } from 'react';
import { track } from './analytics';
import { motion } from 'motion/react';
import { LogOut, Moon, RotateCcw, Send, ShieldCheck, Sun } from 'lucide-react';
import { loginFromMiniApp, logout, refreshAccount, useAccount } from './account';
import { LoginSheet } from './components/LoginSheet';
import { useAgent } from './agent/useAgent';
import { CategoryGrid, CategorySheet, type Category } from './components/Categories';
import { Chat } from './components/Chat';
import { Dock } from './components/Dock';
import { LimitSheet } from './components/LimitSheet';
import { LiquidOrb, clock, statusHint, statusLabel } from './components/LiquidOrb';
import { WorkspacePanel } from './components/Workspace';
import { DISCLAIMER } from './domain/legal';
import type { Workspace } from './store';
import { toggleTheme, useTheme } from './theme';

const EXAMPLES = ['Ajrashdim, oyligim 5 million, 2 ta bolam bor', "Do'stimga 10 million qarz berdim, qaytarmayapti", '2 oydan beri oyligimni bermayapti'];

function Logo({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/img/logo.webp" alt="Davo" className="h-11 w-11 drop-shadow-[0_6px_10px_rgba(11,61,46,0.35)]" />
      <span className={`font-display text-3xl font-bold tracking-tight ${compact ? 'hidden sm:inline' : ''}`}>Davo</span>
    </span>
  );
}

export default function App() {
  const { state, dispatch, send, toggleVoice, stopVoice } = useAgent();
  const [cat, setCat] = useState<Category>();
  const session = state.messages.length > 0 || !!state.workspace;
  const account = useAccount();
  const theme = useTheme();
  const [login, setLogin] = useState<{ open: boolean; reason?: string }>({ open: false });
  useEffect(() => {
    track('visit');
    loginFromMiniApp().then(() => refreshAccount());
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
    setCat(undefined);
    track(ws.kind === 'service' ? 'service_open' : 'tool_open', ws.id);
    dispatch({ t: 'open', ws });
  };
  const ask = (t: string) => {
    setCat(undefined);
    send(t);
  };
  const reset = () => {
    stopVoice();
    dispatch({ t: 'reset' });
  };
  // Telefonda vosita ochilganda ekran tepasiga qaytamiz (natija ko'rinsin); javob esa pastdagi tasmada turadi
  const chatRef = useRef<HTMLElement>(null);
  const wsKey = state.workspace ? `${state.workspace.kind}:${state.workspace.id}` : '';
  useEffect(() => {
    if (wsKey && window.matchMedia('(max-width: 1023px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [wsKey]);
  const lastMsg = state.messages[state.messages.length - 1];
  const mobileReply = state.workspace && lastMsg?.role === 'assistant' ? lastMsg.text : undefined;
  const iconBtn = 'glass grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:ring-2 hover:ring-leaf';

  return (
    <div className="grain flex min-h-dvh flex-col">
      <div className="aurora" aria-hidden>
        <span className="a1" />
        <span className="a2" />
        <span className="a3" />
      </div>

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 md:px-5 md:py-4">
        <button type="button" onClick={reset} aria-label="Bosh sahifa">
          <Logo compact={session} />
        </button>
        <div className="flex items-center gap-2">
          {session && (
            <button type="button" onClick={reset} className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 font-semibold transition hover:ring-2 hover:ring-leaf">
              <RotateCcw className="h-4 w-4" /> <span className="hidden sm:inline">Yangi savol</span>
            </button>
          )}
          <button type="button" onClick={toggleTheme} className={iconBtn} aria-label={theme === 'dark' ? 'Kunduzgi rejim' : 'Tungi rejim'} title={theme === 'dark' ? 'Kunduzgi rejim' : 'Tungi rejim'}>
            {theme === 'dark' ? <Sun className="h-5 w-5 text-gold" /> : <Moon className="h-5 w-5" />}
          </button>
          {account ? (
            <button type="button" onClick={() => confirm('Hisobdan chiqasizmi?') && logout()} title="Chiqish" className="glass inline-flex h-11 max-w-44 items-center gap-2 rounded-full pl-1.5 pr-3 font-semibold">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-deep-2 to-deep text-sm text-white">{account.name.slice(0, 1).toUpperCase()}</span>
              <span className="hidden truncate sm:inline">{account.name.split(' ')[0]}</span>
              {account.pro && <span className="rounded-full bg-gold px-1.5 py-0.5 text-[11px] font-bold leading-none text-[#0b3d2e]">PRO</span>}
              <LogOut className="h-4 w-4 shrink-0 text-muted" />
            </button>
          ) : (
            <button type="button" onClick={() => setLogin({ open: true })} className="glass inline-flex h-11 items-center gap-2 rounded-full px-4 font-semibold transition hover:ring-2 hover:ring-leaf">
              <Send className="h-4 w-4 text-[#229ED9]" /> Kirish
            </button>
          )}
        </div>
      </header>

      {!session ? (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-12 md:px-5">
          <section className="grid items-center gap-10 pt-2 lg:grid-cols-[1.25fr_1fr] lg:gap-12 lg:pt-4">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
              <p className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold md:text-base">
                <span className="h-2 w-2 rounded-full bg-leaf" /> O'zbekcha ovozli huquqiy yordamchi
              </p>
              <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mt-4 font-display text-[clamp(1.45rem,7.3vw,2.1rem)] font-bold leading-[1.12] tracking-tight md:text-[2.7rem] xl:text-[3rem]">
                Muammoingizni <span className="text-leaf">ayting</span>.<br />
                Davo{' '}
                <span className="relative whitespace-nowrap">
                  yo'lini ko'rsatadi
                  <svg aria-hidden viewBox="0 0 300 14" className="absolute -bottom-2 left-0 w-full text-leaf/45">
                    <path d="M3 10 Q150 0 297 9" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
                  </svg>
                </span>
                .
              </motion.h1>
              <p className="mt-4 max-w-xl text-lg text-ink/75 md:text-xl">Hisoblaydi, ariza yozib beradi va kerakli davlat saytini ochib beradi.</p>

              <div className="mt-7 flex flex-col items-center gap-5 lg:flex-row lg:gap-7">
                <LiquidOrb status={state.status} live={!!state.live} onClick={toggleVoice} />
                <div aria-live="polite">
                  <p className="font-display text-2xl font-bold md:text-3xl">{statusLabel(state.status)}</p>
                  <p className="mt-1 max-w-64 text-base text-muted">{statusHint(state.status, !!state.live)}</p>
                  {state.live && <p className={`mt-2 inline-block rounded-full px-3 py-1 text-base font-bold tabular-nums ${state.live.left <= 20 ? 'bg-coral/15 text-coral' : 'bg-mint'}`}>{clock(state.live.left)} qoldi</p>}
                </div>
              </div>
              {state.error && <p className="mt-5 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{state.error}</p>}

            </div>

            <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }} className="relative mx-1 lg:mx-0">
              <div className="glass overflow-hidden rounded-[2rem] p-2">
                <picture>
                  <source media="(max-width: 767px)" srcSet="/img/hero-sm.webp" />
                  <img src="/img/hero.webp" alt="Buvi telefonga gapirmoqda, Davo yordam bermoqda" width={1344} height={756} className="aspect-[16/10] w-full rounded-[1.6rem] object-cover object-[70%_50%]" />
                </picture>
              </div>
              <div className="glass glass-blur absolute -bottom-5 left-3 max-w-[80%] rounded-2xl px-4 py-3 text-left md:-left-6">
                <p className="text-sm font-semibold text-leaf">Davo</p>
                <p className="text-base font-semibold leading-snug">“Har oy taxminan 1 666 667 so'm. Ariza tayyorlab beraymi?”</p>
              </div>
            </motion.div>
          </section>

          <section className="mt-14">
            <p className="mb-3 text-center text-base font-semibold text-muted lg:text-left">Masalan, shunday deng:</p>
            <div className="flex flex-wrap justify-center gap-2 lg:justify-start">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" onClick={() => send(e)} className="glass rounded-full px-4 py-2.5 text-base font-medium transition hover:-translate-y-0.5 hover:!bg-deep hover:text-white">
                  “{e}”
                </button>
              ))}
            </div>
          </section>

          <section className="mt-12">
            <h2 className="mb-4 font-display text-2xl font-bold md:text-3xl">Yoki bo'limni tanlang</h2>
            <CategoryGrid onPick={setCat} />
          </section>

          <p className="mt-10 flex items-center justify-center gap-2 text-center text-sm text-muted">
            <ShieldCheck className="h-4 w-4 shrink-0" /> {DISCLAIMER} Hisob-kitoblar lex.uz moddalari asosida. JShShIR va pasport raqami AI'ga yuborilmaydi.
          </p>
        </main>
      ) : (
        <main className="mx-auto grid w-full max-w-6xl flex-1 gap-5 px-4 pb-10 md:px-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <section ref={chatRef} className="order-2 min-w-0 scroll-mt-4 lg:order-1">
            <Chat messages={state.messages} status={state.status} error={state.error} autoScroll={!state.workspace || window.matchMedia('(min-width: 1024px)').matches} />
            {!state.messages.length && <p className="text-lg text-muted">Savolingizni ayting yoki yozing — Davo shu vositada yordam beradi.</p>}
          </section>
          <section className="order-1 min-w-0 lg:order-2">
            {state.workspace ? (
              <div className="lg:sticky lg:top-4">
                <WorkspacePanel
                  ws={state.workspace}
                  history={state.history}
                  onChange={(key, value) => dispatch({ t: 'set', key, value })}
                  onAsk={(t) => send(t)}
                  onOpen={open}
                  onClose={() => dispatch({ t: 'close' })}
                />
              </div>
            ) : (
              <div className="card hidden place-items-center gap-4 p-10 text-center text-lg text-muted lg:grid">
                <img src="/img/cat-sud.webp" alt="" aria-hidden className="h-28 w-28 opacity-90" />
                Davo kerakli vositani shu yerda ochadi.
              </div>
            )}
          </section>
        </main>
      )}

      {/* Mikrofon va yozish maydoni har doim qo'l ostida */}
      <Dock status={state.status} live={state.live?.left} reply={mobileReply} onReplyTap={() => chatRef.current?.scrollIntoView({ behavior: 'smooth' })} onMic={toggleVoice} onSend={(t) => send(t)} />

      <LimitSheet tier={state.paywall} onClose={() => dispatch({ t: 'paywall' })} />
      <LoginSheet open={login.open} reason={login.reason} onClose={() => setLogin({ open: false })} />
      <CategorySheet cat={cat} onClose={() => setCat(undefined)} onOpen={open} onAsk={ask} />
    </div>
  );
}
