// Davo ichidagi yozishma uchun sof yordamchilar: React ham, tarmoq ham yo'q — tests/chat.test.ts da tekshiriladi.
// Server javobi shu yerda tekshirib olinadi: maydon yetishmasa yoki turi boshqacha bo'lsa ekran buzilmaydi, yaroqsiz xabar tashlanadi.
import { CHAT_POLL_MS, CHAT_TEXT_MAX, SUMMARY_MAX, type ChatMessage, type ChatRole, type ChatThread } from '../../domain/chat';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const stamp = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const role = (v: unknown): ChatRole | null => (v === 'client' || v === 'lawyer' ? v : null);

/** So'rov ID'si: serverdagi leads/{id} — 10 ta kichik lotin harfi yoki raqam. Boshqa narsa manzilga ham, so'rovga ham qo'yilmaydi */
export const LEAD_ID = /^[a-z0-9]{10}$/;
export const isLeadId = (v: unknown): v is string => typeof v === 'string' && LEAD_ID.test(v);

/** Manzildagi ?open=chat&lead=<id>: botdagi tugma ilovani shu yozishma ochiq holda ochadi. Yaroqsiz ID — null */
export function chatLeadOf(search: string): string | null {
  const q = new URLSearchParams(search);
  if (q.get('open') !== 'chat') return null;
  const id = q.get('lead');
  return isLeadId(id) ? id : null;
}

/** Bitta xabar. Yaroqsiz yozuv (ID, muallif, vaqt yoki matn yo'q) — null */
export function asMessage(v: unknown): ChatMessage | null {
  const o = obj(v);
  const from = role(o.from);
  const id = str(o.id, 80);
  const at = stamp(o.at);
  const text = typeof o.text === 'string' ? o.text.replace(/\r\n?/g, '\n').trim().slice(0, CHAT_TEXT_MAX) : '';
  if (!id || !from || !at || !text) return null;
  return { id, from, text, at };
}

function asPeer(v: unknown): ChatThread['peer'] {
  if (!v || typeof v !== 'object') return null;
  const o = obj(v);
  const username = str(o.username, 40).replace(/^@/, '');
  const name = str(o.name, 80) || (username ? `@${username}` : '');
  if (!name) return null;
  // Belgi faqat aniq `true` bo'lsa: server adashsa ham tekshirilmagan advokat «tasdiqlangan» bo'lib ko'rinmaydi
  return { name, username: username || null, verified: o.verified === true };
}

/** Bitta suhbat. Yaroqsiz yozuv — null (ro'yxatdan tushirib qoldiriladi) */
export function asThread(v: unknown): ChatThread | null {
  const o = obj(v);
  const me = role(o.role);
  const status = o.status === 'open' || o.status === 'taken' ? o.status : null;
  if (!isLeadId(o.id) || !me || !status) return null;
  const lastAt = stamp(o.lastMsgAt);
  return {
    id: o.id,
    role: me,
    status,
    area: str(o.area, 40) || null,
    region: str(o.region, 60) || null,
    text: typeof o.text === 'string' ? o.text.trim().slice(0, 2000) : '',
    summary: str(o.summary, SUMMARY_MAX) || null,
    createdAt: stamp(o.createdAt),
    takenAt: stamp(o.takenAt) || null,
    peer: asPeer(o.peer),
    lastMsgAt: lastAt || null,
    lastFrom: lastAt ? role(o.lastFrom) : null,
  };
}

/** Oxirgi faollik bo'yicha: yangi xabar kelgan suhbat tepada, xabarsizlari so'rov vaqti bo'yicha */
export const threadOrder = (a: ChatThread, b: ChatThread): number => (b.lastMsgAt ?? b.takenAt ?? b.createdAt) - (a.lastMsgAt ?? a.takenAt ?? a.createdAt);

export type ThreadsOutcome = { kind: 'ok'; threads: ChatThread[] } | { kind: 'auth' | 'busy' | 'error' };

export function threadsOutcome(status: number, body: unknown): ThreadsOutcome {
  if (status === 401) return { kind: 'auth' };
  if (status === 429) return { kind: 'busy' };
  const list = status === 200 ? obj(body).threads : null;
  if (!Array.isArray(list)) return { kind: 'error' };
  const threads = list.map(asThread).filter((t): t is ChatThread => t !== null);
  return { kind: 'ok', threads: threads.sort(threadOrder) };
}

export type MessagesOutcome = { kind: 'ok'; thread: ChatThread; messages: ChatMessage[] } | { kind: 'forbidden' | 'gone' | 'auth' | 'busy' | 'error' };

export function messagesOutcome(status: number, body: unknown): MessagesOutcome {
  if (status === 401) return { kind: 'auth' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 404) return { kind: 'gone' };
  if (status === 429) return { kind: 'busy' };
  const b = obj(body);
  const thread = status === 200 ? asThread(b.thread) : null;
  if (!thread) return { kind: 'error' };
  const messages = Array.isArray(b.messages) ? b.messages.map(asMessage).filter((m): m is ChatMessage => m !== null) : [];
  return { kind: 'ok', thread, messages: mergeMessages([], messages) };
}

export type SendOutcome = { kind: 'ok'; message: ChatMessage } | { kind: 'empty' | 'forbidden' | 'not_taken' | 'gone' | 'auth' | 'busy' | 'error' };

export function sendOutcome(status: number, body: unknown): SendOutcome {
  const b = obj(body);
  if (status === 200) {
    const message = asMessage(b.message);
    return message ? { kind: 'ok', message } : { kind: 'error' };
  }
  if (status === 400 && b.error === 'empty') return { kind: 'empty' };
  if (status === 401) return { kind: 'auth' };
  if (status === 403) return { kind: 'forbidden' };
  if (status === 404) return { kind: 'gone' };
  if (status === 409) return { kind: 'not_taken' };
  if (status === 429) return { kind: 'busy' };
  return { kind: 'error' };
}

/** Yangi xabarlarni ro'yxatga qo'shadi: bir xil ID ikki marta chiqmaydi, tartib — yozilgan vaqt bo'yicha (teng bo'lsa ID bo'yicha) */
export function mergeMessages(prev: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return prev as ChatMessage[];
  const byId = new Map<string, ChatMessage>();
  for (const m of prev) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Keyingi so'rovdagi `after`: ekrandagi eng yangi xabar vaqti (xabar yo'q bo'lsa 0 — hammasi keladi) */
export const lastAt = (messages: readonly ChatMessage[]): number => messages.reduce((max, m) => (m.at > max ? m.at : max), 0);

/** Yuborishdan oldin matn: Windows qator oxirlari va chetdagi bo'shliqlar olinadi, uzunligi chegaralanadi. Bo'sh qolsa yuborilmaydi */
export const cleanMessage = (raw: string): string =>
  raw
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, CHAT_TEXT_MAX)
    .replace(/[\uD800-\uDBFF]$/, '');

/** Belgilar hisoblagichi faqat chegaraga yaqinlashganda chiqadi */
export const showCounter = (length: number): boolean => length >= CHAT_TEXT_MAX - 200;

/**
 * Yangilanish oralig'i. Advokat hali qabul qilmagan suhbatda yozib bo'lmaydi — u faqat «qabul qilindi»ni kutadi, shuning uchun
 * bazani besh baravar kam o'qiydi (bepul reja kuniga 50 ming o'qish; bot ham shu bazada)
 */
export const pollEvery = (status: ChatThread['status']): number => (status === 'open' ? CHAT_POLL_MS * 5 : CHAT_POLL_MS);

const pad = (n: number) => String(n).padStart(2, '0');

/** Xabar vaqti: bugun yozilgan bo'lsa — soat:daqiqa, aks holda kun.oy soat:daqiqa (qurilmaning mahalliy vaqtida) */
export function msgTime(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? hm : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hm}`;
}
