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
  /** Chegara tugaganda serverning o'z matni (masalan, «Ertaga yana ishlaydi» yoki «Telegram orqali kiring») */
  message?: string;
  /** Qaysi chegara: 'daily' — bugun qayta urinish foydasiz, 'address' — kirish yordam beradi, 'rate' — bir necha daqiqadan keyin */
  limit?: 'daily' | 'address' | 'rate';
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
  | { t: 'guide'; question: string; status: GuideState['status']; data?: Guide; message?: string; limit?: GuideState['limit'] }
  /** said — tahlil tayyor bo'lganda suhbatga yoziladigan qisqa xulosa */
  | { t: 'analysis'; patch: Partial<AnalysisState>; said?: string }
  | { t: 'close' }
  | { t: 'live'; left: number | null }
  | { t: 'live_text'; role: Message['role']; text: string }
  | { t: 'live_done' }
  | { t: 'paywall'; tier?: Paywall }
  | { t: 'reset' };

let seq = 1;
const initial: State = { messages: [], history: [], status: 'idle', level: 0 };
/** Hujjatga kamida bitta qiymat yozilgan: yopilganda tashlab yuborilmaydi */
const filled = (ws: Workspace) => Object.values(ws.values).some((v) => v !== undefined && v !== '');
const sameWs = (x: Workspace, y: Workspace) => x.kind === y.kind && x.id === y.id;

export function reducer(s: State, a: Act): State {
  switch (a.t) {
    case 'msg':
      return { ...s, messages: [...s.messages, { id: seq++, role: a.role, text: a.text }], error: undefined };
    case 'open': {
      const same = s.workspace && s.workspace.kind === a.ws.kind && s.workspace.id === a.ws.id;
      // Yopilgan qoralama qayta ochilsa (agent, Hujjatlar kartasi), yozilgan qiymatlar qaytadi: yangi qiymatlar ustidan yoziladi
      const closed = a.ws.kind === 'document' ? s.history.find((item) => item.closed && sameWs(item, a.ws)) : undefined;
      const { closed: _, ...opened } = { ...a.ws, values: closed ? { ...closed.values, ...a.ws.values } : a.ws.values } as Workspace & { closed?: true };
      const stack = closed ? s.history.filter((item) => item !== closed) : s.history;
      const history = s.workspace && !same
        ? [s.workspace, ...stack.filter((h) => !sameWs(h, s.workspace!))].filter((h) => !sameWs(h, opened)).slice(0, 5)
        : stack;
      return { ...s, workspace: same ? { ...s.workspace!, ...opened, values: { ...s.workspace!.values, ...opened.values } } : opened, history };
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
      const upd = <T extends Workspace>(w: T): T => (w.kind === 'guide' && w.guide?.question === a.question ? { ...w, guide: { ...w.guide, status: a.status, data: a.data ?? w.guide.data, message: a.message, limit: a.limit } } : w);
      return { ...s, workspace: s.workspace && upd(s.workspace), history: s.history.map(upd) };
    }
    case 'analysis': {
      // Natija kelguncha boshqa oyna ochilgan bo'lsa ham tahlil oynasi (tarixda) yangilanadi
      const upd = <T extends Workspace>(w: T): T => (w.kind === 'analysis' ? { ...w, analysis: { status: 'idle' as const, ...w.analysis, ...a.patch } } : w);
      const next = { ...s, workspace: s.workspace && upd(s.workspace), history: s.history.map(upd) };
      // Xulosa suhbatga faqat tahlil oynasi hali bor bo'lsa yoziladi: odam "Yangi savol" bosib ketgan bo'lsa,
      // bosh sahifa savolsiz suhbatga aylanib qolmaydi
      const open = s.workspace?.kind === 'analysis' || s.history.some((w) => w.kind === 'analysis');
      if (!a.said || !open) return next;
      return { ...next, messages: [...s.messages, { id: seq++, role: 'assistant', text: a.said }], error: undefined };
    }
    case 'error':
      // Xato faqat tozalanayotgan bo'lsa (til almashganda), ovoz holatiga tegilmaydi
      if (a.error === undefined) return s.error === undefined ? s : { ...s, error: undefined };
      return { ...s, error: a.error, status: 'idle' };
    case 'close': {
      const cur = s.workspace;
      if (!cur) return s;
      // Yozilgan hujjat yopilganda tashlab yuborilmaydi: qoralama bo'lib qoladi (Hujjatlar kartasi yoki agent uni qiymatlari bilan qayta ochadi)
      const keep = cur.kind === 'document' && (filled(cur) || (!s.messages.length && !s.history.length));
      const rest = keep ? s.history.filter((h) => !sameWs(h, cur)) : s.history;
      // Keyingi oyna — tarixdagi birinchi ochiq (yopilmagan) vosita; yopilgan qoralamalar "orqaga" zanjiriga kirmaydi
      const i = rest.findIndex((h) => !h.closed);
      const history = rest.filter((_, k) => k !== i);
      const { filling: _, ...draft } = cur;
      return { ...s, workspace: i < 0 ? undefined : rest[i], history: keep ? [{ ...draft, closed: true as const }, ...history].slice(0, 6) : history };
    }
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
