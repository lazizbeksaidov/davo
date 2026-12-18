import { useState } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { useAgent } from './agent/useAgent';
import { CategoryGrid, CategorySheet, type Category } from './components/Categories';
import { Chat } from './components/Chat';
import { Dock } from './components/Dock';
import { LiquidOrb } from './components/LiquidOrb';
import { WorkspacePanel } from './components/Workspace';
import { DISCLAIMER } from './domain/legal';
import type { Workspace } from './store';

const EXAMPLES = ['Ajrashdim, oyligim 5 million, 2 ta bolam bor', "Do'stimga 10 million qarz berdim, qaytarmayapti", '2 oydan beri oyligimni bermayapti'];

function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="h-10 w-10" aria-hidden>
        <rect width="64" height="64" rx="16" fill="#0b3d2e" />
        <path d="M20 16h11c11 0 18 6.5 18 16s-7 16-18 16H20z" fill="none" stroke="#e9c46a" strokeWidth="6" />
        <circle cx="32" cy="32" r="5" fill="#e9c46a" />
      </svg>
      <span className="font-display text-3xl font-bold tracking-tight">Davo</span>
    </span>
  );
}

export default function App() {
  const { state, dispatch, send, toggleMic } = useAgent();
  const [cat, setCat] = useState<Category>();
  const session = state.messages.length > 0 || !!state.workspace;

  const open = (ws: Workspace) => {
    setCat(undefined);
    dispatch({ t: 'open', ws });
  };
  const ask = (t: string) => {
    setCat(undefined);
    send(t);
  };
  const reset = () => dispatch({ t: 'reset' });

  return (
    <div className="grain flex min-h-dvh flex-col">
      <div className="aurora" aria-hidden>
        <span className="a1" />
        <span className="a2" />
        <span className="a3" />
      </div>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-4">
        <button type="button" onClick={reset} aria-label="Bosh sahifa">
          <Logo />
        </button>
        {session && (
          <button type="button" onClick={reset} className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 font-semibold transition hover:ring-2 hover:ring-leaf">
            <RotateCcw className="h-4 w-4" /> Yangi savol
          </button>
        )}
      </header>

      {!session ? (
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16">
          <section className="relative mt-2 grid items-center gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-base font-semibold text-ink">
                <span className="h-2 w-2 animate-pulse rounded-full bg-leaf" /> O'zbekcha ovozli huquqiy yordamchi
              </motion.p>
              <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-5 font-display text-[2.4rem] font-bold leading-[1.06] tracking-tight md:text-[3.4rem]">
                Muammoingizni <span className="bg-gradient-to-r from-leaf to-ink bg-clip-text text-transparent">ayting</span> —<br />
                Davo <span className="relative whitespace-nowrap">yo'lini ko'rsatadi<svg aria-hidden viewBox="0 0 300 14" className="absolute -bottom-2 left-0 w-full"><path d="M3 10 Q150 0 297 9" fill="none" stroke="#e9c46a" strokeWidth="5" strokeLinecap="round" /></svg></span>.
              </motion.h1>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.12 }} className="mt-5 max-w-xl text-lg text-ink/75 md:text-xl">
                Hisoblaydi, ariza yozib beradi va kerakli davlat saytini ochib beradi. Yozish shart emas — shunchaki gapiring.
              </motion.p>
              <div className="mt-4 lg:-ml-8">
                <LiquidOrb status={state.status} level={state.level} onClick={toggleMic} />
              </div>
            </div>

            <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6 }} className="relative order-first lg:order-none">
              <div className="glass overflow-hidden rounded-[2rem] p-2">
                <picture>
                  <source media="(max-width: 767px)" srcSet="/img/hero-sm.webp" />
                  <img src="/img/hero.webp" alt="Buvi telefonga gapirmoqda, Davo yordam bermoqda" className="aspect-[16/10] w-full rounded-[1.6rem] object-cover object-[70%_50%]" />
                </picture>
              </div>
              <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 }} className="glass absolute -bottom-5 left-3 max-w-[78%] rounded-2xl px-4 py-3 text-left md:-left-6">
                <p className="text-sm font-semibold text-leaf">Davo</p>
                <p className="text-base font-semibold leading-snug">“Har oy taxminan 1 666 667 so'm. Ariza tayyorlab beraymi?”</p>
              </motion.div>
              <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="glass-dark absolute -top-3 right-3 rounded-2xl px-4 py-2 text-sm font-semibold text-gold-soft md:-right-4">
                ✓ lex.uz moddalari bilan
              </motion.div>
            </motion.div>
          </section>

          <section className="mt-12">
            <p className="mb-3 text-center text-base font-semibold text-muted lg:text-left">Masalan, shunday deng:</p>
            <div className="flex flex-wrap justify-center gap-2 lg:justify-start">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" onClick={() => send(e)} className="glass rounded-full px-4 py-2.5 text-base font-medium transition hover:-translate-y-0.5 hover:!bg-ink hover:text-white">
                  “{e}”
                </button>
              ))}
            </div>
            {state.error && <p className="mt-4 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{state.error}</p>}
          </section>

          <section className="mt-14">
            <h2 className="mb-4 font-display text-2xl font-bold md:text-3xl">Yoki bo'limni tanlang</h2>
            <CategoryGrid onPick={setCat} />
          </section>

          <section className="mt-6">
            <Dock status={state.status} level={state.level} onMic={toggleMic} onSend={(t) => send(t)} />
          </section>

          <p className="mt-10 flex items-center justify-center gap-2 text-center text-sm text-muted">
            <ShieldCheck className="h-4 w-4" /> {DISCLAIMER} Shaxsiy ma'lumotlaringiz (JShShIR, pasport) AI'ga yuborilmaydi.
          </p>
        </main>
      ) : (
        <>
          <main className="mx-auto grid w-full max-w-6xl flex-1 gap-5 px-4 pb-32 md:px-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <section className="order-2 min-w-0 lg:order-1">
              <Chat messages={state.messages} status={state.status} error={state.error} />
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
                <div className="card hidden place-items-center gap-4 p-10 text-center text-lg text-muted lg:grid"><img src="/img/cat-sud.webp" alt="" aria-hidden className="h-28 w-28 opacity-90" />Davo kerakli vositani shu yerda ochadi.</div>
              )}
            </section>
          </main>
          <Dock status={state.status} level={state.level} onMic={toggleMic} onSend={(t) => send(t)} />
        </>
      )}

      <CategorySheet cat={cat} onClose={() => setCat(undefined)} onOpen={open} onAsk={ask} />
    </div>
  );
}
