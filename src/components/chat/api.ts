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
