// Fuqaro va advokat o'rtasidagi Davo ichidagi yozishma (Mini App). Yozishma advokat so'rovni qabul qilgandan keyin ochiladi.
// Xabarlar so'rov ichida: leads/{id}/messages/{xabar} = { from, text, at }. So'rov hujjatida — oxirgi xabar vaqti va kimdanligi
// (lastMsgAt, lastFrom) hamda Telegram eslatmasi oxirgi marta qachon yuborilgani (notifyClientAt, notifyLawyerAt).
// Faqat bitta maydonli so'rovlar: murakkab indeks kerak emas.
import { randomInt } from 'node:crypto';
import { CHAT_TEXT_MAX, type ChatMessage, type ChatRole, type ChatThread } from '../domain/chat.js';
import { maskPII } from '../domain/pii.js';
import { chatUrl, langOf } from './lead-flow.js';
import { LEAD_ID_RE, type Lead } from './leads.js';
import { publicName, type LawyerDoc } from './lawyers.js';
import { getDb } from './store.js';
import { tg } from './telegram.js';
import type { Lang } from '../domain/lang.js';

/** Yozishmalar ro'yxatida eng ko'pi shuncha suhbat */
export const THREADS_MAX = 30;
/** Har bir rol bo'yicha shuncha so'rov o'qiladi (saralash xotirada) */
const THREADS_READ = 40;
/** Bitta o'qishda eng ko'pi shuncha xabar */
export const MESSAGES_MAX = 100;
/** Bitta suhbat bo'yicha bitta odamga Telegram eslatmasi shundan tez-tez yuborilmaydi */
export const NOTIFY_GAP_MS = 60_000;
/** Eslatmada xabarning shuncha belgisi ko'rsatiladi */
const PREVIEW = 200;
/** Advokat ma'lumoti (ism, username) shuncha vaqt xotirada turadi: har 4 soniyalik yangilanish bazadan advokatni qayta o'qimasin */
const PEER_TTL_MS = 5 * 60_000;

type Peer = NonNullable<ChatThread['peer']>;
const peers = new Map<number, { at: number; peer: Peer }>();
export const resetChatCache = () => peers.clear();

const T: Record<Lang, { title: string; client: string; lawyer: string; open: string }> = {
  uz: { title: '💬 <b>Yangi xabar</b>', client: 'Mijoz', lawyer: 'Advokat', open: '💬 Chatni ochish' },
  ru: { title: '💬 <b>Новое сообщение</b>', client: 'Клиент', lawyer: 'Адвокат', open: '💬 Открыть чат' },
  en: { title: '💬 <b>New message</b>', client: 'Client', lawyer: 'Lawyer', open: '💬 Open chat' },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** `<` `>` va juftsiz surrogat belgilar olib tashlanadi: ikkinchisini baza ham, Telegram ham qabul qilmaydi */
const strip = (s: string) => s.replace(/[<>]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
const cut = (s: string, max: number) => Array.from(s.trim()).slice(0, max).join('');
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Xabar matni. Pasport, JShShIR va karta raqamlari yashiriladi (belgi olib tashlanishidan oldin ham, keyin ham); telefon raqami
 * ochiq qoladi — so'rov qabul qilingan, ikki tomon endi bir-birini taniydi.
 */
export const chatText = (raw: unknown) => cut(maskPII(strip(maskPII(typeof raw === 'string' ? raw : ''))), CHAT_TEXT_MAX);

/** Xabar ID'si: vaqt (tartib uchun) + tasodifiy qism */
const msgId = (at: number) => `${at.toString(36).padStart(9, '0')}${Array.from({ length: 6 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('')}`;

const roleOf = (lead: Lead, tgId: number): ChatRole | null => (lead.tgId === tgId ? 'client' : lead.status === 'taken' && lead.takenBy === tgId ? 'lawyer' : null);

/** Fuqaro ko'radigan advokat: tasdiqlanganniki — reyestrdagi ism, qolganlari — ochiq ro'yxatdagidek tozalangan ism (lead-flow, foundText) */
async function lawyerPeer(lawyerId: number): Promise<Peer> {
  const hit = peers.get(lawyerId);
  if (hit && Date.now() - hit.at < PEER_TTL_MS) return hit.peer;
  const d = await getDb();
  const l = d ? ((await d.doc(`lawyers/${lawyerId}`).get()).data() as LawyerDoc | undefined) : undefined;
  const verified = l?.verified === true;
  const peer: Peer = l
    ? { name: verified ? l.name : publicName(l.name), username: typeof l.username === 'string' && l.username ? l.username : null, verified }
    : { name: 'Advokat', username: null, verified: false };
  peers.set(lawyerId, { at: Date.now(), peer });
  return peer;
}

const clientPeer = (lead: Lead): Peer => ({ name: lead.name || 'Mijoz', username: lead.username ?? null, verified: false });

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function threadOf(lead: Lead, role: ChatRole, peer: Peer | null): ChatThread {
  const raw = lead as Lead & { lastMsgAt?: unknown; lastFrom?: unknown };
  return {
    id: lead.id,
    role,
    status: lead.status === 'taken' ? 'taken' : 'open',
    area: lead.area ?? null,
    region: lead.region ?? null,
    text: lead.text || '',
    summary: typeof lead.summary === 'string' && lead.summary ? lead.summary : null,
    createdAt: lead.createdAt,
    takenAt: num(lead.takenAt),
    peer,
    lastMsgAt: num(raw.lastMsgAt),
    lastFrom: raw.lastFrom === 'client' || raw.lastFrom === 'lawyer' ? raw.lastFrom : null,
  };
}

const threadFor = async (lead: Lead, role: ChatRole): Promise<ChatThread> =>
  threadOf(lead, role, role === 'lawyer' ? clientPeer(lead) : lead.status === 'taken' && typeof lead.takenBy === 'number' ? await lawyerPeer(lead.takenBy) : null);

/**
 * Mening yozishmalarim: men yuborgan so'rovlar (fuqaro sifatida, qabul qilinmaganlari ham — suhbatdoshsiz) va men qabul qilgan
 * so'rovlar (advokat sifatida). Yangi faollik tepada, eng ko'pi THREADS_MAX ta.
 */
export async function listThreads(tgId: number): Promise<ChatThread[]> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(tgId) || tgId <= 0) return [];
  const [mine, taken] = await Promise.all([
    d.collection('leads').where('tgId', '==', tgId).limit(THREADS_READ).get(),
    d.collection('leads').where('takenBy', '==', tgId).limit(THREADS_READ).get(),
  ]);
  const rows: { lead: Lead; role: ChatRole }[] = [
    ...mine.docs.map((x) => ({ lead: x.data() as Lead, role: 'client' as const })),
    ...taken.docs.map((x) => ({ lead: x.data() as Lead, role: 'lawyer' as const })),
  ].filter((r) => r.lead && LEAD_ID_RE.test(r.lead.id) && roleOf(r.lead, tgId) === r.role);
  const when = (l: Lead) => num((l as { lastMsgAt?: unknown }).lastMsgAt) ?? num(l.takenAt) ?? l.createdAt ?? 0;
  const top = rows.sort((a, b) => when(b.lead) - when(a.lead)).slice(0, THREADS_MAX);
  return Promise.all(top.map((r) => threadFor(r.lead, r.role)));
}

export type ChatError = 'forbidden' | 'gone' | 'not_taken' | 'empty';

/** Suhbatni o'qish: `after` dan keyingi xabarlar vaqt tartibida (after ≤ 0 — oxirgi MESSAGES_MAX ta). Begona odam — forbidden */
export async function readChat(leadId: string, tgId: number, after = 0): Promise<{ thread: ChatThread; messages: ChatMessage[] } | { error: 'forbidden' | 'gone' }> {
  const d = await getDb();
  if (!d || !LEAD_ID_RE.test(leadId)) return { error: 'gone' };
  const ref = d.doc(`leads/${leadId}`);
  const lead = (await ref.get()).data() as Lead | undefined;
  if (!lead) return { error: 'gone' };
  const role = roleOf(lead, tgId);
  if (!role) return { error: 'forbidden' };
  // Qabul qilinmagan so'rovda xabar yo'q: bo'sh so'rov ham o'qilmaydi
  let messages: ChatMessage[] = [];
  if (lead.status === 'taken') {
    const col = d.collection(`leads/${leadId}/messages`);
    const from = Number.isFinite(after) && after > 0 ? after : 0;
    const snap = from ? await col.where('at', '>', from).orderBy('at', 'asc').limit(MESSAGES_MAX).get() : await col.orderBy('at', 'desc').limit(MESSAGES_MAX).get();
    messages = snap.docs
      .map((x) => ({ id: x.id, ...(x.data() as Omit<ChatMessage, 'id'>) }))
      .filter((m) => (m.from === 'client' || m.from === 'lawyer') && typeof m.text === 'string' && typeof m.at === 'number')
      .map((m) => ({ id: m.id, from: m.from, text: m.text, at: m.at }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }
  return { thread: await threadFor(lead, role), messages };
}

/**
 * Xabar yuborish: faqat qabul qilingan so'rovda va faqat uning egasi yoki uni qabul qilgan advokat. Xabar va so'rovdagi belgilar bitta
 * tranzaksiyada yoziladi. Keyin suhbatdoshga Telegram eslatmasi (shu suhbat bo'yicha unga minutiga ko'pi bilan bitta) — u yetmasa ham
 * xabar yuborilgan hisoblanadi.
 */
export async function sendChat(leadId: string, tgId: number, raw: unknown): Promise<{ message: ChatMessage } | { error: ChatError }> {
  const text = chatText(raw);
  if (!text) return { error: 'empty' };
  const d = await getDb();
  if (!d || !LEAD_ID_RE.test(leadId)) return { error: 'gone' };
  const ref = d.doc(`leads/${leadId}`);
  type Out = { error: Exclude<ChatError, 'empty'> } | { message: ChatMessage; lead: Lead; notify: boolean; peer: ChatRole };
  const out = await d.runTransaction<Out>(async (tx) => {
    const lead = (await tx.get(ref)).data() as (Lead & { lastMsgAt?: number; notifyClientAt?: number; notifyLawyerAt?: number }) | undefined;
    if (!lead) return { error: 'gone' };
    const role = roleOf(lead, tgId);
    if (lead.tgId !== tgId && lead.takenBy !== tgId) return { error: 'forbidden' };
    if (lead.status !== 'taken' || !role) return { error: 'not_taken' };
    // Vaqt shu suhbatda qat'iy o'sib boradi: `after` bilan o'qishda bir millisoniyada yozilgan ikki xabar yo'qolib qolmaydi
    const at = Math.max(Date.now(), (num(lead.lastMsgAt) ?? 0) + 1);
    const message: ChatMessage = { id: msgId(at), from: role, text, at };
    const peer: ChatRole = role === 'client' ? 'lawyer' : 'client';
    const key = peer === 'client' ? 'notifyClientAt' : 'notifyLawyerAt';
    const notify = at - (num(lead[key]) ?? 0) >= NOTIFY_GAP_MS;
    tx.set(d.doc(`leads/${leadId}/messages/${message.id}`), { from: message.from, text: message.text, at: message.at });
    tx.set(ref, { lastMsgAt: at, lastFrom: role, ...(notify ? { [key]: at } : {}) }, { merge: true });
    return { message, lead, notify, peer };
  });
  if ('error' in out) return { error: out.error };
  if (out.notify) await notifyPeer(out.lead, out.peer, out.message).catch((e) => console.error('chat notify', String(e).slice(0, 120)));
  return { message: out.message };
}

/** Suhbatdoshga Telegram'da qisqa eslatma — uning tilida, Mini App'dagi yozishmani ochadigan tugma bilan */
async function notifyPeer(lead: Lead, peer: ChatRole, m: ChatMessage): Promise<void> {
  const chatId = peer === 'client' ? lead.tgId : lead.takenBy;
  if (typeof chatId !== 'number') return;
  const lang: Lang = peer === 'client' ? (lead.lang === 'ru' || lead.lang === 'en' ? lead.lang : 'uz') : await langOf(chatId);
  const t = T[lang];
  const who = peer === 'client' ? `${t.lawyer}: ${esc((await lawyerPeer(lead.takenBy!)).name)}` : `${t.client}: ${esc(lead.name || '')}`;
  const preview = Array.from(m.text).slice(0, PREVIEW).join('') + (Array.from(m.text).length > PREVIEW ? '…' : '');
  const r = await tg('sendMessage', {
    chat_id: chatId,
    text: `${t.title}\n${who}\n\n${esc(preview)}`,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: t.open, web_app: { url: chatUrl(lead.id) } }]] },
  });
  if (!r?.ok) console.error('chat notify', String(r?.description).slice(0, 120));
}
