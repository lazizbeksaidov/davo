// Advokatlar ro'yxati: advokat botda ro'yxatdan o'tadi → admin tasdiqlaydi → ilovadagi "Advokat topish"da ko'rinadi.
import { LAW_AREAS, LAW_REGIONS, type LawyerCard } from '../domain/lawyers.js';
import { extendUntil } from './billing.js';
import { getDb } from './store.js';

export type LawyerStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export interface LawyerDoc extends LawyerCard {
  tgId: number;
  status: LawyerStatus;
  createdAt: number;
  /** Ariza yuborilgan vaqt: admin tugmasi aynan shu arizaga tegishli ekanini tekshirish uchun */
  submittedAt?: number;
  decidedAt?: number;
}

const DAY_MS = 86_400_000;
/** Rad etilgan ariza shuncha vaqtdan keyin qayta topshiriladi (adminlarni arizalar bilan ko'mib tashlab bo'lmasin) */
export const REAPPLY_MS = DAY_MS;

const clean = (s: string, max: number) => s.replace(/[<>]/g, '').trim().slice(0, max);

/** Advokatning hozirgi holati (ro'yxatda yo'q bo'lsa — undefined) */
export async function lawyerStatus(tgId: number): Promise<LawyerStatus | undefined> {
  const d = await getDb();
  return d ? ((await d.doc(`lawyers/${tgId}`).get()).get('status') as LawyerStatus | undefined) : undefined;
}

/** ok — qoralama yozildi; bad — ma'lumot noto'g'ri; approved/pending — ariza o'zgarmaydi; wait — rad etilgan, hali qayta topshirib bo'lmaydi */
export type StartResult = 'ok' | 'bad' | 'approved' | 'pending' | 'wait';

/**
 * Qoralama: yo'nalish tanlandi (hudud keyin). Tasdiqlangan advokat ro'yxatdan tushib qolmaydi,
 * ko'rib chiqilayotgan ariza esa o'zgarmaydi — admin ko'rgan ma'lumot aynan tasdiqlanadigan ma'lumot bo'ladi.
 */
export async function startLawyer(tgId: number, name: string, username: string, area: string): Promise<StartResult> {
  const d = await getDb();
  if (!d || !Object.hasOwn(LAW_AREAS, area) || !/^[A-Za-z0-9_]{4,32}$/.test(username)) return 'bad';
  const ref = d.doc(`lawyers/${tgId}`);
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    if (cur?.status === 'approved' || cur?.status === 'pending') return cur.status;
    if (cur?.status === 'rejected' && Date.now() - (cur.decidedAt || 0) < REAPPLY_MS) return 'wait';
    tx.set(ref, { tgId, name: clean(name, 60), username, area, status: 'draft', createdAt: cur?.createdAt ?? Date.now() }, { merge: true });
    return 'ok';
  });
}

/**
 * Hudud tanlandi: qoralama admin tekshiruviga yuboriladi. `notify` faqat ariza haqiqatan yangi yuborilganda true —
 * tugmani qayta bosish adminlarga ikkinchi xabar yubormaydi.
 */
export async function submitLawyer(tgId: number, regionIndex: number): Promise<{ doc: LawyerDoc; notify: boolean } | null> {
  const d = await getDb();
  const region = LAW_REGIONS[regionIndex];
  if (!d || !region) return null;
  const ref = d.doc(`lawyers/${tgId}`);
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    if (!cur || !cur.area) return null;
    if (cur.status !== 'draft') return { doc: cur, notify: false };
    const next: LawyerDoc = { ...cur, region, status: 'pending', submittedAt: Date.now() };
    tx.set(ref, next);
    return { doc: next, notify: true };
  });
}

/**
 * ok — tasdiqlash, no — rad etish (ikkalasi faqat kutayotgan arizaga); off — tasdiqlangan advokatni ro'yxatdan chiqarish;
 * re — rad etilgan yoki ro'yxatdan chiqarilgan advokatni qayta tasdiqlash. Bu alohida amal: boshqa adminning chatida qolgan
 * oddiy tasdiqlash tugmasi birinchi admin qarorini bilmasdan bekor qilib yubormaydi.
 */
export type LawyerAction = 'ok' | 'no' | 'off' | 're';
export interface LawyerDecision {
  doc: LawyerDoc;
  /** Holat shu chaqiruvda o'zgardi (tugma ikkinchi marta bosilsa — false) */
  changed: boolean;
  /** Shu tasdiqda 1 oylik PRO berildi (har bir hisobga bir marta) */
  gifted: boolean;
  /** Tugma eski arizaga tegishli: shundan beri ariza qayta yuborilgan */
  stale?: boolean;
}

/** Admin qarori. `stamp` — tugma yaratilgan arizaning `submittedAt` qiymati. */
export async function decideLawyer(tgId: number, action: LawyerAction, stamp?: number): Promise<LawyerDecision | null> {
  const d = await getDb();
  if (!d) return null;
  const ref = d.doc(`lawyers/${tgId}`);
  const accRef = d.doc(`accounts/${tgId}`);
  return d.runTransaction(async (tx) => {
    const [snap, accSnap] = await Promise.all([tx.get(ref), tx.get(accRef)]);
    const cur = snap.data() as LawyerDoc | undefined;
    if (!cur) return null;
    // Tugma boshqa arizaga tegishli: belgisi mos emas. Belgisiz (eski) tugma faqat belgisiz (eski) arizaga ishlaydi.
    if (cur.submittedAt !== undefined && cur.submittedAt !== stamp) return { doc: cur, changed: false, gifted: false, stale: true };
    const allowed = action === 'off' ? cur.status === 'approved' : action === 're' ? cur.status === 'rejected' : cur.status === 'pending';
    if (!allowed) return { doc: cur, changed: false, gifted: false };
    const approve = action === 'ok' || action === 're';
    const next: LawyerDoc = { ...cur, status: approve ? 'approved' : 'rejected', decidedAt: Date.now() };
    tx.set(ref, next);
    // Ro'yxatga qo'shilgan advokatga 1 oylik PRO sovg'a (bir marta)
    const acc = accSnap.data() as { proUntil?: number; lawyerGift?: boolean } | undefined;
    const gifted = approve && !acc?.lawyerGift;
    if (gifted) tx.set(accRef, { plan: 'pro', proUntil: extendUntil(acc?.proUntil, Date.now()), lawyerGift: true }, { merge: true });
    return { doc: next, changed: true, gifted };
  });
}

/** Admin uchun bitta advokat yozuvi (har qanday holatda) */
export async function getLawyer(tgId: number): Promise<LawyerDoc | undefined> {
  const d = await getDb();
  return d ? ((await d.doc(`lawyers/${tgId}`).get()).data() as LawyerDoc | undefined) : undefined;
}

/**
 * Admin ro'yxati: kutayotgan arizalar va oxirgi tasdiqlangan advokatlar. Admin chatidagi xabar yo'qolgan yoki yetib bormagan bo'lsa ham
 * har bir ariza shu yerdan tugmalari bilan qayta chiqariladi.
 */
export async function adminLawyers(limit = 10): Promise<LawyerDoc[]> {
  const d = await getDb();
  if (!d) return [];
  const [pending, approved] = await Promise.all([d.collection('lawyers').where('status', '==', 'pending').limit(limit).get(), d.collection('lawyers').where('status', '==', 'approved').limit(300).get()]);
  const docs = (s: typeof pending) => s.docs.map((x) => x.data() as LawyerDoc);
  return [...docs(pending), ...docs(approved).sort((a, b) => (b.decidedAt || 0) - (a.decidedAt || 0)).slice(0, limit)];
}

/** Ilova uchun: tasdiqlangan advokatlar (faqat ko'rsatishga rozi bo'lgan maydonlar) */
export async function listLawyers(): Promise<LawyerCard[]> {
  const d = await getDb();
  if (!d) return [];
  const snap = await d.collection('lawyers').where('status', '==', 'approved').limit(300).get();
  return snap.docs.map((x) => x.data() as LawyerDoc).map(({ name, username, area, region }) => ({ name, username, area, region }));
}

/**
 * Foydalanuvchi advokat so'radi (ro'yxat bo'sh yoki mosini topmadi).
 * true — yangi so'rov (adminlarga xabar beriladi); false — shu odam so'nggi sutkada allaqachon so'ragan.
 */
export async function requestLawyer(tgId: number, name: string, username: string | null, area?: string): Promise<boolean> {
  const d = await getDb();
  if (!d) return true;
  const ref = d.doc(`lawyerRequests/${tgId}`);
  return d.runTransaction(async (tx) => {
    const last = (await tx.get(ref)).get('at') as number | undefined;
    if (last && Date.now() - last < DAY_MS) return false;
    tx.set(ref, { tgId, name: clean(name, 60), username, area: area && Object.hasOwn(LAW_AREAS, area) ? area : null, at: Date.now() }, { merge: true });
    return true;
  });
}
