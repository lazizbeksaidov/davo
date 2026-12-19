// Do'stlarni taklif qilish: 3 ta yangi odam shaxsiy havola orqali botni ishga tushirsa, PRO 50% chegirma bilan.
// Har bir taklif qilingan odam faqat bir marta va faqat birinchi /start da hisoblanadi (Firestore tranzaksiyasi).
import { SUB_PRICE } from './billing.js';
import { getDb } from './store.js';
import { BOT_USERNAME } from './telegram.js';

export const REF_NEEDED = 3;
export const REF_PRICE = Math.round(SUB_PRICE / 2);
/** Taklif faqat yangi odam uchun hisoblanadi: hisobi shu daqiqalarda ochilgan bo'lishi kerak */
const FRESH_MS = 10 * 60_000;

export interface RefAccount {
  refCount?: number;
  refDiscountUsed?: boolean;
}

/** Chegirma tayyor: kerakli sondagi do'st qo'shilgan va hali ishlatilmagan */
export const hasDiscount = (acc: RefAccount | undefined) => (acc?.refCount || 0) >= REF_NEEDED && !acc?.refDiscountUsed;
export const priceFor = (acc: RefAccount | undefined) => (hasDiscount(acc) ? REF_PRICE : SUB_PRICE);
export const refLink = (tgId: number) => `https://t.me/${BOT_USERNAME}?start=ref_${tgId}`;

/** "/start ref_123456" parametridan taklif qilgan odam ID'si */
export function parseRef(param: string): number | null {
  const m = /^ref_(\d{3,15})$/.exec(param);
  const id = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Taklifni hisobga oladi. null — hisoblanmadi (o'zini taklif qilgan, taklif qiluvchi yo'q, bu odam Davoda oldin ham bo'lgan
 * yoki allaqachon kimningdir taklifi bilan kelgan).
 */
export async function addReferral(inviterId: number, inviteeId: number): Promise<{ count: number; reached: boolean; lang?: string } | null> {
  const d = await getDb();
  if (!d || inviterId === inviteeId) return null;
  const refDoc = d.doc(`referrals/${inviteeId}`);
  const inviterDoc = d.doc(`accounts/${inviterId}`);
  const inviteeDoc = d.doc(`accounts/${inviteeId}`);
  return d.runTransaction(async (tx) => {
    const [ref, inviter, invitee] = await Promise.all([tx.get(refDoc), tx.get(inviterDoc), tx.get(inviteeDoc)]);
    if (ref.exists || !inviter.exists || invitee.get('refChecked')) return null;
    // Eski foydalanuvchi (ilovaga yoki botga oldin kirgan) birovning havolasini bossa — "yangi do'st" emas
    const firstSeen = invitee.get('firstSeen') as number | undefined;
    if (typeof firstSeen !== 'number' || Date.now() - firstSeen > FRESH_MS) return null;
    const count = ((inviter.get('refCount') as number) || 0) + 1;
    tx.set(refDoc, { by: inviterId, at: Date.now() });
    tx.set(inviterDoc, { refCount: count }, { merge: true });
    tx.set(inviteeDoc, { refChecked: true, invitedBy: inviterId }, { merge: true });
    return { count, reached: count === REF_NEEDED, lang: inviter.get('lang') as string | undefined };
  });
}

/**
 * Birinchi /start qayd etildi: bu odam endi hech kimning taklifi sifatida hisoblanmaydi. Tili ham saqlanadi (xabarlar uchun).
 * `checked: false` — taklifni hisoblash texnik xato bilan uzildi: belgi qo'yilmaydi, havolani qayta bosganda yana urinib ko'riladi.
 */
export async function markStarted(tgId: number, lang: string, checked = true) {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ ...(checked ? { refChecked: true } : {}), lang }, { merge: true });
}
