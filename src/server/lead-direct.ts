// Fuqaro ochiq ro'yxatdan o'zi tanlagan advokat bilan Davo ichida yozishma. Telegram shaxsiy chatiga chiqarilmaydi: so'rov shu advokatga
// biriktirilgan («qabul qilingan») holda ochiladi va yozishma darhol boshlanadi (lead-chat.ts). Advokat ochiq ro'yxatda turibdi — demak
// mijoz unga yozishiga rozi; birinchi xabar kelganda bot unga «Chatni ochish» tugmasi bilan xabar beradi.
// Bir fuqaro va bir advokat o'rtasida bitta yozishma: qayta bosilganda o'sha ochiladi.
import type { Lang } from '../domain/lang.js';
import { draftLead, type Lead } from './leads.js';
import { showable, type LawyerDoc } from './lawyers.js';
import { getDb } from './store.js';

const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
/** Fuqaroning shuncha so'rovi ichidan shu advokat bilan oldingi yozishma qidiriladi */
const OWN_READ = 60;

export type DirectResult = { id: string; fresh: boolean } | { error: 'lawyer' | 'self' };

export interface DirectInput {
  tgId: number;
  name: string;
  username: string | null;
  /** Advokatning ochiq ro'yxatdagi Telegram username'i (ro'yxat kartochkasida faqat shu bor — ID chiqmaydi) */
  lawyer: string;
  lang: Lang;
  summary?: string | null;
}

/**
 * Tanlangan advokat bilan yozishmani ochadi (yoki oldingisini qaytaradi). `lawyer` — advokat ro'yxatda yo'q, tasdiqlanmagan yoki ko'rinmaydi;
 * `self` — advokatning o'zi o'ziga yozmoqchi. Baza ulanmagan yoki javob bermasa — xato chaqiruvchiga chiqadi (API 503 qaytaradi).
 */
export async function startDirect(input: DirectInput): Promise<DirectResult> {
  const d = await getDb();
  if (!d) throw new Error('baza ulanmagan');
  if (!USERNAME_RE.test(input.lawyer) || !Number.isSafeInteger(input.tgId) || input.tgId <= 0) return { error: 'lawyer' };
  const found = await d.collection('lawyers').where('username', '==', input.lawyer).limit(5).get();
  const lawyer = found.docs.map((x) => x.data() as LawyerDoc).find((l) => l.status === 'approved' && showable(l) && Number.isSafeInteger(l.tgId));
  if (!lawyer) return { error: 'lawyer' };
  if (lawyer.tgId === input.tgId) return { error: 'self' };

  // Oldingi yozishma (bitta maydon bo'yicha so'rov — murakkab indeks kerak emas)
  const own = await d.collection('leads').where('tgId', '==', input.tgId).limit(OWN_READ).get();
  const before = own.docs.map((x) => x.data() as Lead).find((l) => l.status === 'taken' && l.takenBy === lawyer.tgId);
  if (before) return { id: before.id, fresh: false };

  const now = Date.now();
  const draft = draftLead({ tgId: input.tgId, name: input.name, username: input.username, area: lawyer.area, region: lawyer.region, text: '', lang: input.lang, summary: input.summary ?? null }, now);
  const lead: Lead & { direct: true } = { ...draft, status: 'taken', sentTo: [lawyer.tgId], rounds: 1, takenBy: lawyer.tgId, takenAt: now, direct: true };
  await d.doc(`leads/${lead.id}`).set(lead);
  return { id: lead.id, fresh: true };
}
