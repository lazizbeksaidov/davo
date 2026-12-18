// Ilova holati: suhbat, ish stoli (ochiq vosita) va ovoz holati. Agent ham, foydalanuvchi ham shu holatni o'zgartiradi.
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react';
import type { CalcValues } from './domain/calculators/types';

export type WorkspaceKind = 'calculator' | 'document' | 'service' | 'lawyer';

export interface Workspace {
  kind: WorkspaceKind;
  id: string;
  values: CalcValues;
  /** Agent hozir to'ldirgan maydon (animatsiya uchun) */
  filling?: string;
  summary?: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

export type VoiceStatus = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export interface State {
  messages: Message[];
  workspace?: Workspace;
  history: Workspace[];
  status: VoiceStatus;
  level: number;
  error?: string;
}

export type Act =
  | { t: 'msg'; role: Message['role']; text: string }
  | { t: 'open'; ws: Workspace }
  | { t: 'set'; key: string; value: string | number | undefined; byAgent?: boolean }
  | { t: 'status'; status: VoiceStatus }
  | { t: 'level'; level: number }
  | { t: 'error'; error?: string }
  | { t: 'close' }
  | { t: 'reset' };

let seq = 1;
const initial: State = { messages: [], history: [], status: 'idle', level: 0 };

function reducer(s: State, a: Act): State {
  switch (a.t) {
    case 'msg':
      return { ...s, messages: [...s.messages, { id: seq++, role: a.role, text: a.text }], error: undefined };
    case 'open': {
      const same = s.workspace && s.workspace.kind === a.ws.kind && s.workspace.id === a.ws.id;
      const history = s.workspace && !same ? [s.workspace, ...s.history.filter((h) => !(h.kind === s.workspace!.kind && h.id === s.workspace!.id))].slice(0, 5) : s.history;
      return { ...s, workspace: same ? { ...s.workspace!, ...a.ws, values: { ...s.workspace!.values, ...a.ws.values } } : a.ws, history };
    }
    case 'set':
      if (!s.workspace) return s;
      return { ...s, workspace: { ...s.workspace, values: { ...s.workspace.values, [a.key]: a.value }, filling: a.byAgent ? a.key : undefined } };
    case 'status':
      return { ...s, status: a.status, level: a.status === 'listening' ? s.level : 0 };
    case 'level':
      return { ...s, level: a.level };
    case 'error':
      return { ...s, error: a.error, status: 'idle' };
    case 'close':
      return { ...s, workspace: s.history[0], history: s.history.slice(1) };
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
