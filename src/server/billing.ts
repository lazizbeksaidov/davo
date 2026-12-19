// Obuna to'lovlari: foydalanuvchi kartaga o'tkazadi → chek rasmini botga yuboradi → admin tasdiqlaydi → obuna yoqiladi.
// Bu yerda faqat ma'lumotlar bilan ishlash (Firestore) va sof hisob-kitob; Telegram bilan muloqot bot.ts da.
import { createHash, randomBytes } from 'node:crypto';
import type { Lang } from '../domain/lang.js';
import { getDb, toshkentDay } from './store.js';

export const SUB_PRICE = Number(process.env.SUB_PRICE || 29_000);
export const SUB_DAYS = 30;
const DAY_MS = 86_400_000;
// "Obuna" bosilgandan keyin chek shuncha vaqt kutiladi. Odam pulni bir-ikki kundan keyin o'tkazishi mumkin: 48 soatdan keyin yuborilgan chek
// shartnoma deb tahlil qilinib, adminlarga yetmay qolardi. Shu muddatda kelgan har bir fayl haqida «chekmi yoki hujjatmi» deb so'raladi
const AWAIT_MS = 7 * DAY_MS;

export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export interface Payment {
  id: string;
  tgId: number;
  name: string;
  username: string | null;
  amount: number;
  status: PaymentStatus;
  fileId: string;
  isPhoto: boolean;
  createdAt: number;
  decidedAt?: number;
  decidedBy?: number;
  /** Do'stlarni taklif qilgani uchun 50% chegirma bilan to'langan */
  discount?: boolean;
}

// ---------- sof funksiyalar (test qilinadi) ----------

/** Obuna muddati: amaldagi obuna tugamagan bo'lsa — uning ustiga qo'shiladi */
export function extendUntil(currentUntil: number | undefined, nowMs: number, days = SUB_DAYS): number {
  return Math.max(currentUntil || 0, nowMs) + days * DAY_MS;
}

export const isPro = (acc: { plan?: string; proUntil?: number } | undefined, nowMs = Date.now()) => acc?.plan === 'pro' && (acc.proUntil || 0) > nowMs;

export const awaiting = (since: number | undefined, nowMs = Date.now()) => !!since && nowMs - since < AWAIT_MS;

export const contentKey = (bytes: Uint8Array) => 'h_' + createHash('sha256').update(bytes).digest('hex').slice(0, 40);
export const fileKey = (fileUniqueId: string) => 'f_' + fileUniqueId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);

export const formatDate = (ms: number) => {
  const [y, m, d] = toshkentDay(ms).split('-');
  return `${d}.${m}.${y}`;
};
/** Pul birligi odam tilida (ilovadagidek): adminlarga boradigan xabarlar o'zbekcha qoladi */
const CURRENCY: Record<Lang, string> = { uz: "so'm", ru: 'сум', en: 'UZS' };
export const formatSum = (n: number, lang: Lang = 'uz') => `${Math.round(n).toLocaleString('ru-RU').replace(/[\u00a0\u202f,]/g, ' ')} ${CURRENCY[lang]}`;

// ---------- Firestore ----------

export interface PendingFile {
  fileId: string;
  uniqueId: string;
  isPhoto: boolean;
  /** Tugma bosilib, fayl chek yoki hujjat sifatida ishlangan: ikkinchi bosish (ikki marta tez bosish) jim o'tadi */
  taken?: boolean;
}

/** Shuncha oxirgi fayl eslab qolinadi: ketma-ket yuborilgan skrinshotlar yoki albomning har biri o'z «Bu nima?» savoliga ega */
const PENDING_FILES = 3;
/** Kutilayotgan fayllar ro'yxatiga yangisini qo'shadi (o'sha faylning eski yozuvi o'rniga) */
export const withFile = (list: PendingFile[] | null | undefined, f: PendingFile): PendingFile[] => [...(list ?? []).filter((x) => x.uniqueId !== f.uniqueId), f].slice(-PENDING_FILES);

/**
 * Tugma bosildi: qaysi fayl ishlanadi. `uid` — tugmadagi fayl belgisi; yo'q bo'lsa — eski tugma (bitta `pendingFile`).
 * Natija: fayl, 'taken' (shu fayl allaqachon ishlangan) yoki null (fayl topilmadi); `patch` — hisobga yoziladigan o'zgarish.
 */
export function claimFile(acc: { pendingFile?: PendingFile | null; pendingFiles?: PendingFile[] | null } | undefined, uid?: string): { file: PendingFile | 'taken' | null; patch: Record<string, unknown> | null } {
  if (!uid) return acc?.pendingFile ? { file: acc.pendingFile, patch: { pendingFile: null } } : { file: null, patch: null };
  const list = acc?.pendingFiles ?? [];
  const f = list.find((x) => x.uniqueId === uid);
  if (!f) return { file: null, patch: null };
  if (f.taken) return { file: 'taken', patch: null };
  return { file: { fileId: f.fileId, uniqueId: f.uniqueId, isPhoto: f.isPhoto }, patch: { pendingFiles: list.map((x) => (x === f ? { ...x, taken: true } : x)) } };
}
/** `region` — fuqaro tanlagan hudud (LAW_REGIONS dan biri); tanlanmagan bo'lsa yo'q yoki null. O'qigan joy regionKey bilan tekshiradi. */
export async function getAccount(tgId: number): Promise<{ plan?: string; proUntil?: number; awaitingReceipt?: number; name?: string; role?: string; pendingFile?: PendingFile | null; pendingFiles?: PendingFile[] | null; pendingPayment?: string | null; refCount?: number; refDiscountUsed?: boolean; lang?: string; region?: string | null } | undefined> {
  const d = await getDb();
  return d ? ((await d.doc(`accounts/${tgId}`).get()).data() as never) : undefined;
}

/**
 * To'lov kutilayotgan paytda kelgan fayl: chekmi yoki tekshiriladigan hujjatmi — foydalanuvchi tanlaguncha saqlanadi. Har fayl ro'yxatda
 * alohida turadi (tugmada uning belgisi bor); `pendingFile` — eski tugmalar uchun (oxirgi fayl). Tranzaksiya: albomdagi rasmlar bir vaqtda kelsa
 * ham biri ikkinchisini o'chirib yubormaydi
 */
export async function keepPendingFile(tgId: number, f: PendingFile): Promise<void> {
  const d = await getDb();
  if (!d) return;
  const ref = d.doc(`accounts/${tgId}`);
  await d.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    tx.set(ref, { pendingFile: f, pendingFiles: withFile(s.get('pendingFiles') as PendingFile[] | undefined, f) }, { merge: true });
  });
}

/** Tugma bosilganda faylni oladi (claimFile). O'qish va belgilash bitta tranzaksiyada: bir vaqtda kelgan ikki bosishdan faqat biri faylni oladi */
export async function takePendingFile(tgId: number, uid?: string): Promise<PendingFile | 'taken' | null> {
  const d = await getDb();
  if (!d) return null;
  const ref = d.doc(`accounts/${tgId}`);
  return d.runTransaction(async (tx) => {
    const c = claimFile((await tx.get(ref)).data() as never, uid);
    if (c.patch) tx.set(ref, c.patch, { merge: true });
    return c.file;
  });
}

/**
 * Tekshirilayotgan chek raqami: hisobdagi belgi va to'lovning o'zi hali «kutilmoqda» bo'lsa. Belgi qolib ketgan (to'lov yo'q yoki
 * qaror chiqqan) bo'lsa — null: odam «chekingiz tekshirilyapti» degan gapda qamalib qolmaydi
 */
export async function openPayment(acc: { pendingPayment?: string | null } | undefined): Promise<string | null> {
  const id = acc?.pendingPayment;
  if (!id || !/^[0-9a-f]{12}$/.test(id)) return null;
  const d = await getDb();
  return d && (await d.doc(`payments/${id}`).get()).get('status') === 'pending' ? id : null;
}

export async function setAwaiting(tgId: number, on: boolean) {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ awaitingReceipt: on ? Date.now() : null }, { merge: true });
}

/**
 * Chekni qayd etadi. Shu rasm (Telegram fayl ID'si yoki fayl tarkibi bo'yicha) oldin ishlatilgan bo'lsa — rad etiladi.
 */
export async function createPayment(p: { tgId: number; name: string; username: string | null; fileId: string; isPhoto: boolean; keys: string[]; amount?: number; discount?: boolean }): Promise<{ ok: true; payment: Payment } | { ok: false; reason: 'duplicate' | 'nostore' | 'pending' }> {
  const d = await getDb();
  if (!d) return { ok: false, reason: 'nostore' };
  // Bitta odamdan bir vaqtda bitta tekshirilmagan chek: adminlarni cheklar bilan ko'mib tashlab bo'lmasin
  const waiting = await d.collection('payments').where('tgId', '==', p.tgId).where('status', '==', 'pending').limit(1).get();
  if (!waiting.empty) return { ok: false, reason: 'pending' };
  const id = randomBytes(6).toString('hex');
  const payment: Payment = { id, tgId: p.tgId, name: p.name, username: p.username, amount: p.amount ?? SUB_PRICE, status: 'pending', fileId: p.fileId, isPhoto: p.isPhoto, createdAt: Date.now(), ...(p.discount ? { discount: true } : {}) };
  return d.runTransaction(async (tx) => {
    const refs = p.keys.map((k) => d.doc(`receipts/${k}`));
    const accRef = d.doc(`accounts/${p.tgId}`);
    const [acc, ...snaps] = await Promise.all([tx.get(accRef), ...refs.map((r) => tx.get(r))]);
    // Ikki chek bir vaqtda kelsa ham faqat bittasi o'tadi: hisobda kutayotgan to'lov belgisi shu tranzaksiyada qo'yiladi
    const open = acc.get('pendingPayment') as string | undefined;
    if (open && /^[0-9a-f]{12}$/.test(open) && (await tx.get(d.doc(`payments/${open}`))).get('status') === 'pending') return { ok: false as const, reason: 'pending' as const };
    if (snaps.some((s) => s.exists)) return { ok: false as const, reason: 'duplicate' as const };
    // Chegirma bir marta ishlaydi: narx hisoblangandan keyin boshqa to'lov tasdiqlanib, chegirma ishlatilgan bo'lsa, to'liq narx yoziladi
    if (payment.discount && acc.get('refDiscountUsed')) {
      payment.amount = SUB_PRICE;
      delete payment.discount;
    }
    for (const r of refs) tx.set(r, { paymentId: id, tgId: p.tgId, at: payment.createdAt });
    tx.set(d.doc(`payments/${id}`), payment);
    tx.set(accRef, { awaitingReceipt: null, pendingPayment: id }, { merge: true });
    return { ok: true as const, payment };
  });
}

/** Admin qarori. Tasdiqlansa obuna 30 kunga yoqiladi (yoki uzaytiriladi). Ikki marta bosilsa — birinchi qaror qoladi. */
export async function decidePayment(id: string, approve: boolean, adminId: number): Promise<{ payment: Payment; changed: boolean; proUntil?: number } | null> {
  const d = await getDb();
  if (!d || !/^[0-9a-f]{12}$/.test(id)) return null;
  const { FieldValue } = await import('firebase-admin/firestore');
  const ref = d.doc(`payments/${id}`);
  return d.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const payment = snap.data() as Payment;
    if (payment.status !== 'pending') return { payment, changed: false };
    const accRef = d.doc(`accounts/${payment.tgId}`);
    const acc = (await tx.get(accRef)).data() as { proUntil?: number } | undefined;
    const now = Date.now();
    const next: Payment = { ...payment, status: approve ? 'approved' : 'rejected', decidedAt: now, decidedBy: adminId };
    tx.set(ref, next);
    if (!approve) {
      tx.set(accRef, { awaitingReceipt: now, pendingPayment: null }, { merge: true }); // yangi chek yuborishi mumkin
      return { payment: next, changed: true };
    }
    const proUntil = extendUntil(acc?.proUntil, now);
    // Chegirma bir marta ishlaydi: tasdiqlangach ishlatilgan deb belgilanadi
    tx.set(accRef, { plan: 'pro', proUntil, pendingPayment: null, paidTotal: FieldValue.increment(payment.amount), ...(payment.discount ? { refDiscountUsed: true } : {}) }, { merge: true });
    tx.set(d.doc(`daily/${toshkentDay()}`), { date: toshkentDay(), revenue: FieldValue.increment(payment.amount), events: { payment: FieldValue.increment(1) } }, { merge: true });
    return { payment: next, changed: true, proUntil };
  });
}

export async function pendingPayments(limit = 10): Promise<Payment[]> {
  const d = await getDb();
  if (!d) return [];
  const snap = await d.collection('payments').where('status', '==', 'pending').limit(50).get();
  return snap.docs
    .map((x) => x.data() as Payment)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, limit);
}

export interface BillingSummary {
  pending: number;
  subscribers: number;
  revenue14d: number;
  paid14d: number;
  registered: number;
  recent: Payment[];
}

export async function billingSummary(): Promise<BillingSummary> {
  const d = await getDb();
  if (!d) return { pending: 0, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 0, recent: [] };
  const since = Date.now() - 14 * DAY_MS;
  const [pending, subs, registered, recentSnap] = await Promise.all([
    d.collection('payments').where('status', '==', 'pending').count().get(),
    d.collection('accounts').where('proUntil', '>', Date.now()).count().get(),
    d.collection('accounts').count().get(),
    d.collection('payments').orderBy('createdAt', 'desc').limit(50).get(),
  ]);
  const recent = recentSnap.docs.map((x) => x.data() as Payment);
  const paid = recent.filter((p) => p.status === 'approved' && (p.decidedAt || 0) >= since);
  return { pending: pending.data().count, subscribers: subs.data().count, revenue14d: paid.reduce((a, p) => a + p.amount, 0), paid14d: paid.length, registered: registered.data().count, recent };
}

// ---------- adminlar ----------

/** PRO imkoniyatlari: to'langan obuna yoki admin (admin hamma vositani sinab ko'ra olishi kerak) */
export async function hasPro(tgId: number, acc?: { plan?: string; proUntil?: number }): Promise<boolean> {
  return isPro(acc) || (await adminIds().catch(() => [] as number[])).includes(tgId);
}

/** Adminlar: ADMIN_TG_ID (vergul bilan) va bir martalik havola orqali tasdiqlanganlar (config/admin) */
export async function adminIds(): Promise<number[]> {
  const fromEnv = (process.env.ADMIN_TG_ID || '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isSafeInteger(n) && n > 0);
  // Baza javob bermasa ham muhit o'zgaruvchisidagi adminlar tanilaveradi (ro'yxat faqat qisqarishi mumkin, ya'ni xavfsiz tomonga)
  let stored: number[] = [];
  try {
    const d = await getDb();
    if (d) stored = ((await d.doc('config/admin').get()).get('tgIds') as number[] | undefined) ?? [];
  } catch (e) {
    if (!fromEnv.length) throw e;
    console.error('admin list', String(e).slice(0, 160));
  }
  return [...new Set([...fromEnv, ...stored])];
}

/** Bir martalik admin havolasi: kod to'g'ri va muddati o'tmagan bo'lsa, shu odam admin bo'ladi */
export async function claimAdmin(code: string, tgId: number): Promise<boolean> {
  const d = await getDb();
  if (!d || !/^[0-9a-f]{24}$/.test(code)) return false;
  const { FieldValue } = await import('firebase-admin/firestore');
  const claimRef = d.doc('config/adminClaim');
  return d.runTransaction(async (tx) => {
    const c = await tx.get(claimRef);
    if (!c.exists || c.get('code') !== code || (c.get('expires') as number) < Date.now()) return false;
    tx.delete(claimRef);
    tx.set(d.doc('config/admin'), { tgIds: FieldValue.arrayUnion(tgId) }, { merge: true });
    return true;
  });
}
