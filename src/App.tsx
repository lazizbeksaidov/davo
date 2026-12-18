import { useState } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import { useAgent } from './agent/useAgent';
import { CategoryGrid, CategorySheet, type Category } from './components/Categories';
import { Chat } from './components/Chat';
import { Dock } from './components/Dock';
import { MicOrb } from './components/MicOrb';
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
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-4">
        <button type="button" onClick={reset} aria-label="Bosh sahifa">
          <Logo />
        </button>
        {session && (
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 rounded-full bg-paper px-4 py-2 font-semibold ring-1 ring-sand hover:ring-leaf">
            <RotateCcw className="h-4 w-4" /> Yangi savol
          </button>
        )}
      </header>

      {!session ? (
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16">
          <section className="flex flex-col items-center pt-4 text-center md:pt-8">
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-full bg-mint px-4 py-1.5 text-base font-semibold text-ink">
              Huquqiy muammoga davo
            </motion.p>
            <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-5 max-w-3xl font-display text-4xl font-bold leading-[1.1] tracking-tight md:text-6xl">
              Muammoingizni o'zbekcha ayting — <span className="text-leaf">Davo hal qilish yo'lini ko'rsatadi</span>
            </motion.h1>
            <p className="mt-4 max-w-xl text-lg text-muted md:text-xl">Hisoblaydi, ariza yozib beradi va kerakli davlat saytini ochib beradi. Bepul.</p>
            <div className="mt-6">
              <MicOrb status={state.status} level={state.level} onClick={toggleMic} />
            </div>
            <div className="mt-2 flex max-w-3xl flex-wrap justify-center gap-2">
              {EXAMPLES.map((e) => (
                <button key={e} type="button" onClick={() => send(e)} className="rounded-full bg-paper px-4 py-2.5 text-base font-medium ring-1 ring-sand transition hover:bg-ink hover:text-white">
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
          <main className="mx-auto grid w-full max-w-6xl flex-1 gap-5 px-4 pb-6 md:px-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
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
                <div className="card hidden place-items-center p-10 text-center text-lg text-muted lg:grid">Davo kerakli vositani shu yerda ochadi.</div>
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
