// Ilova holati: suhbat, ish stoli (ochiq vosita) va ovoz holati. Agent ham, foydalanuvchi ham shu holatni o'zgartiradi.
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react';
import type { CalcValues } from './domain/calculators/types';
import type { Analysis } from './domain/analysis';
import type { Guide } from './domain/guide';
import type { Lang } from './domain/lang';

export type WorkspaceKind = 'calculator' | 'document' | 'service' | 'lawyer' | 'guide' | 'analysis' | 'lab';

export interface AnalysisState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  name?: string;
  lang?: Lang;
  data?: Analysis;
  pro?: boolean;
  error?: string;
}

export interface GuideState {
  title: string;
  question: string;
  lang: Lang;
  status: 'loading' | 'ready' | 'error';
  data?: Guide;
}

export interface Workspace {
  kind: WorkspaceKind;
  id: string;
  values: CalcValues;
  /** Agent hozir to'ldirgan maydon (animatsiya uchun) */
  filling?: string;
  summary?: string;
  /** Qadam-baqadam qo'llanma (kind = 'guide') */
  guide?: GuideState;
  /** Hujjat tahlili (kind = 'analysis') */
  analysis?: AnalysisState;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Jonli suhbatda hali to'ldirilayotgan matn */
  live?: boolean;
}

export type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
export type Paywall = 'guest' | 'user' | 'pro' | 'busy';

export interface State {
  messages: Message[];
  workspace?: Workspace;
  // Yopilgan qoralama faqat shu sahifa xotirasida turadi, "orqaga" zanjiriga kirmaydi.
  history: (Workspace & { closed?: true })[];
  status: VoiceStatus;
  level: number;
  error?: string;
  /** Jonli suhbat ketyapti: qolgan soniyalar */
  live?: { left: number };
  /** Bepul vaqt tugaganda ko'rsatiladigan oyna */
  paywall?: Paywall;
}

export type Act =
  | { t: 'msg'; role: Message['role']; text: string }
  | { t: 'open'; ws: Workspace }
  | { t: 'set'; key: string; value: string | number | undefined; byAgent?: boolean }
  | { t: 'status'; status: VoiceStatus }
  | { t: 'level'; level: number }
  | { t: 'error'; error?: string }
  | { t: 'guide'; question: string; status: GuideState['status']; data?: Guide }
  | { t: 'analysis'; patch: Partial<AnalysisState> }
  | { t: 'close' }
  | { t: 'live'; left: number | null }
  | { t: 'live_text'; role: Message['role']; text: string }
  | { t: 'live_done' }
  | { t: 'paywall'; tier?: Paywall }
  | { t: 'reset' };

let seq = 1;
const initial: State = { messages: [], history: [], status: 'idle', level: 0 };

function reducer(s: State, a: Act): State {
  switch (a.t) {
    case 'msg':
      return { ...s, messages: [...s.messages, { id: seq++, role: a.role, text: a.text }], error: undefined };
    case 'open': {
      const same = s.workspace && s.workspace.kind === a.ws.kind && s.workspace.id === a.ws.id;
      const stack = a.ws.kind === 'document' ? s.history.filter((item) => !item.closed) : s.history;
      const history = s.workspace && !same
        ? [s.workspace, ...stack.filter((h) => !(h.kind === s.workspace!.kind && h.id === s.workspace!.id))].filter((h) => !(h.kind === a.ws.kind && h.id === a.ws.id)).slice(0, 5)
        : stack;
      return { ...s, workspace: same ? { ...s.workspace!, ...a.ws, values: { ...s.workspace!.values, ...a.ws.values } } : a.ws, history };
    }
    case 'set':
      if (!s.workspace) return s;
      return { ...s, workspace: { ...s.workspace, values: { ...s.workspace.values, [a.key]: a.value }, filling: a.byAgent ? a.key : undefined } };
    case 'status':
      return { ...s, status: a.status, level: a.status === 'listening' ? s.level : 0 };
    case 'level':
      return { ...s, level: a.level };
    case 'guide': {
      // Javob kelguncha boshqa oyna ochilgan bo'lishi mumkin: qo'llanma tarixda bo'lsa ham yangilanadi
      const upd = <T extends Workspace>(w: T): T => (w.kind === 'guide' && w.guide?.question === a.question ? { ...w, guide: { ...w.guide, status: a.status, data: a.data ?? w.guide.data } } : w);
      return { ...s, workspace: s.workspace && upd(s.workspace), history: s.history.map(upd) };
    }
    case 'analysis': {
      // Natija kelguncha boshqa oyna ochilgan bo'lsa ham tahlil oynasi (tarixda) yangilanadi
      const upd = <T extends Workspace>(w: T): T => (w.kind === 'analysis' ? { ...w, analysis: { status: 'idle' as const, ...w.analysis, ...a.patch } } : w);
      return { ...s, workspace: s.workspace && upd(s.workspace), history: s.history.map(upd) };
    }
    case 'error':
      return { ...s, error: a.error, status: 'idle' };
    case 'close':
      if (s.workspace?.kind === 'document' && !s.messages.length && !s.history.length) {
        return { ...s, workspace: undefined, history: [{ ...s.workspace, closed: true }] };
      }
      if (s.history[0]?.closed) return { ...s, workspace: undefined };
      return { ...s, workspace: s.history[0], history: s.history.slice(1) };
    case 'live':
      return { ...s, live: a.left === null ? undefined : { left: a.left } };
    case 'live_text': {
      const msgs = [...s.messages];
      if (a.role === 'assistant') {
        const last = msgs[msgs.length - 1];
        if (last?.live && last.role === 'assistant') msgs[msgs.length - 1] = { ...last, text: last.text + a.text };
        else msgs.push({ id: seq++, role: 'assistant', text: a.text, live: true });
      } else {
        // Foydalanuvchi nutqining matni kechikib kelishi mumkin: javobdan oldinga qo'yiladi
        let i = msgs.length - 1;
        while (i >= 0 && msgs[i].live && msgs[i].role === 'assistant') i--;
        if (i >= 0 && msgs[i].live && msgs[i].role === 'user') msgs[i] = { ...msgs[i], text: msgs[i].text + a.text };
        else msgs.splice(i + 1, 0, { id: seq++, role: 'user', text: a.text, live: true });
      }
      return { ...s, messages: msgs, error: undefined };
    }
    case 'live_done':
      return s.messages.some((m) => m.live) ? { ...s, messages: s.messages.map((m) => (m.live ? { ...m, live: false, text: m.text.trim() } : m)) } : s;
    case 'paywall':
      return { ...s, paywall: a.tier };
    case 'reset':
      return initial;
  }
}

const Ctx = createContext<[State, Dispatch<Act>] | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const value = useReducer(reducer, initial);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}
