// Advokatlar ro'yxati: advokat botda ro'yxatdan o'tadi → admin tasdiqlaydi → ilovadagi "Advokat topish"da ko'rinadi.
import { LAW_AREAS, LAW_REGIONS, type LawyerCard } from '../domain/lawyers.js';
import { extendUntil } from './billing.js';
import { getDb } from './store.js';

export type LawyerStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export interface LawyerDoc extends LawyerCard {
  tgId: number;
  status: LawyerStatus;
  createdAt: number;
}

const clean = (s: string, max: number) => s.replace(/[<>]/g, '').trim().slice(0, max);

/** Qoralama: yo'nalish tanlandi (hudud keyin) */
export async function startLawyer(tgId: number, name: string, username: string, area: string): Promise<boolean> {
  const d = await getDb();
  if (!d || !Object.hasOwn(LAW_AREAS, area) || !/^[A-Za-z0-9_]{4,32}$/.test(username)) return false;
  await d.doc(`lawyers/${tgId}`).set({ tgId, name: clean(name, 60), username, area, status: 'draft', createdAt: Date.now() }, { merge: true });
  return true;
}

/** Hudud tanlandi: ariza admin tekshiruviga yuboriladi */
export async function submitLawyer(tgId: number, regionIndex: number): Promise<LawyerDoc | null> {
  const d = await getDb();
  const region = LAW_REGIONS[regionIndex];
  if (!d || !region) return null;
  const ref = d.doc(`lawyers/${tgId}`);
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    if (!cur || !cur.area) return null;
    if (cur.status === 'approved') return cur; // tasdiqlangan advokat qayta navbatga tushmaydi
    const next: LawyerDoc = { ...cur, region, status: 'pending' };
    tx.set(ref, next);
    return next;
  });
}

/** Admin qarori. Faqat kutayotgan ariza o'zgaradi. */
export async function decideLawyer(tgId: number, approve: boolean): Promise<LawyerDoc | null> {
  const d = await getDb();
  if (!d) return null;
  const ref = d.doc(`lawyers/${tgId}`);
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    if (!cur || cur.status !== 'pending') return cur ?? null;
    const accRef = d.doc(`accounts/${tgId}`);
    const acc = (await tx.get(accRef)).data() as { proUntil?: number; lawyerGift?: boolean } | undefined;
    const next: LawyerDoc = { ...cur, status: approve ? 'approved' : 'rejected' };
    tx.set(ref, next);
    // Ro'yxatga qo'shilgan advokatga 1 oylik PRO sovg'a (bir marta)
    if (approve && !acc?.lawyerGift) tx.set(accRef, { plan: 'pro', proUntil: extendUntil(acc?.proUntil, Date.now()), lawyerGift: true }, { merge: true });
    return next;
  });
}

/** Ilova uchun: tasdiqlangan advokatlar (faqat ko'rsatishga rozi bo'lgan maydonlar) */
export async function listLawyers(): Promise<LawyerCard[]> {
  const d = await getDb();
  if (!d) return [];
  const snap = await d.collection('lawyers').where('status', '==', 'approved').limit(300).get();
  return snap.docs.map((x) => x.data() as LawyerDoc).map(({ name, username, area, region }) => ({ name, username, area, region }));
}

/** Foydalanuvchi advokat so'radi (ro'yxat bo'sh yoki mosini topmadi) */
export async function requestLawyer(tgId: number, name: string, username: string | null) {
  const d = await getDb();
  if (d) await d.doc(`lawyerRequests/${tgId}`).set({ tgId, name: clean(name, 60), username, at: Date.now() }, { merge: true });
}
