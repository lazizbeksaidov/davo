// Davo ichidagi yozishma uchun tarmoq chaqiruvlari (/api/lawyers). Javobni tushunish ./logic.ts dagi sof funksiyalarda.
import { api } from '../../analytics';
import { CHAT_TEXT_MAX } from '../../domain/chat';
import { isLeadId, messagesOutcome, sendOutcome, threadsOutcome, type MessagesOutcome, type SendOutcome, type ThreadsOutcome } from './logic';

/** Javob shuncha vaqtda kelmasa tarmoq xatosi deb olinadi. Yangilanish har 4 soniyada: uzoq kutish navbatni to'sib qo'ymasin */
const TIMEOUT_MS = 15_000;
const deadline = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined);

/** status 0 — serverga yetib bo'lmadi yoki javob kutish vaqti tugadi */
async function call(path: string, session: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  try {
    const res = await api(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Davo-Session': session, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: deadline(),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

/** Mening suhbatlarim (fuqaro sifatida ham, advokat sifatida ham) */
export async function loadThreads(session: string): Promise<ThreadsOutcome> {
  const r = await call('/api/lawyers?chats=1', session);
  return threadsOutcome(r.status, r.body);
}

/** Suhbat va `after` dan keyingi xabarlar. Yaroqsiz ID serverga yuborilmaydi */
export async function loadMessages(session: string, id: string, after: number): Promise<MessagesOutcome> {
  if (!isLeadId(id)) return { kind: 'gone' };
  const since = Number.isFinite(after) && after > 0 ? Math.floor(after) : 0;
  const r = await call(`/api/lawyers?chat=${encodeURIComponent(id)}&after=${since}`, session);
  return messagesOutcome(r.status, r.body);
}

export async function sendMessage(session: string, id: string, text: string): Promise<SendOutcome> {
  if (!isLeadId(id)) return { kind: 'gone' };
  const r = await call('/api/lawyers', session, { action: 'send', id, text: text.slice(0, CHAT_TEXT_MAX) });
  return sendOutcome(r.status, r.body);
}

/** Ro'yxatdan tanlangan advokat bilan Davo ichida yozishma: { id } — ochildi (yoki oldingisi); qolgani — sabab */
export type DirectOutcome = { kind: 'ok'; id: string } | { kind: 'lawyer' | 'self' | 'session' | 'busy' | 'network' };

export async function startDirect(session: string, lawyer: string, lang: string, turns: readonly { role: string; text: string }[]): Promise<DirectOutcome> {
  const r = await call('/api/lawyers', session, { action: 'direct', lawyer, lang, ...(turns.length ? { turns } : {}) });
  const id = (r.body as { id?: unknown } | null)?.id;
  if (r.status === 200 && typeof id === 'string' && isLeadId(id)) return { kind: 'ok', id };
  if (r.status === 404) return { kind: 'lawyer' };
  if (r.status === 400) return { kind: 'self' };
  if (r.status === 401) return { kind: 'session' };
  if (r.status === 429) return { kind: 'busy' };
  return { kind: 'network' };
}
