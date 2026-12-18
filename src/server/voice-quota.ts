// Jonli ovozli suhbat vaqti hisobi (soniyalarda).
// Mehmon: 3 daqiqa. Telegram orqali kirgan: yana 5 daqiqa. Obunachi (plan: 'pro'): kuniga 30 daqiqa.
// Vaqt token berilganda band qilinadi, suhbat tugaganda ishlatilmagan qismi qaytariladi.
// Token muddati band qilingan vaqtga teng — limitni brauzer tomonda aylanib o'tib bo'lmaydi.
import { randomUUID } from 'node:crypto';
import { getDb, toshkentDay } from './store.js';

export const QUOTA = {
  guestSec: 180,
  userSec: 300,
  proPeriodSec: 1800, // obuna davri (30 kun) uchun jami
  sessionMaxSec: 240, // bitta suhbat uzunligi (keyin qaytadan boshlash mumkin)
  minGrantSec: 15,
  globalDailySec: Number(process.env.LIVE_DAILY_CAP_SEC || 5400), // umumiy kunlik chegara: API balansini himoya qiladi
};

export type Tier = 'guest' | 'user' | 'pro';
export interface Identity {
  who: string; // hisob kaliti
  tier: Tier;
  limit: number;
}

/** Kim gapiryapti va uning limiti qancha */
export async function identify(tgId: number | null, uid: string | undefined): Promise<Identity | null> {
  if (tgId) {
    const d = await getDb();
    const acc = d ? ((await d.doc(`accounts/${tgId}`).get()).data() as { plan?: string; proUntil?: number } | undefined) : undefined;
    // Obuna muddati o'tgan bo'lsa, foydalanuvchi oddiy tarifga qaytadi
    if (acc?.plan === 'pro' && (acc.proUntil || 0) > Date.now()) return { who: `tg_${tgId}_p${acc.proUntil}`, tier: 'pro', limit: QUOTA.proPeriodSec }; // har to'langan davrga alohida hisob
    return { who: `tg_${tgId}`, tier: 'user', limit: QUOTA.userSec };
  }
  if (uid && /^[a-z0-9-]{8,64}$/i.test(uid)) return { who: `anon_${uid}`, tier: 'guest', limit: QUOTA.guestSec };
  return null;
}

/** Sof hisob: qancha berish mumkin (test qilinadi) */
export function computeGrant(limit: number, used: number, globalUsed: number, q = QUOTA): { granted: number; reason?: 'limit' | 'busy' } {
  const left = Math.max(0, limit - used);
  if (left < q.minGrantSec) return { granted: 0, reason: 'limit' };
  const globalLeft = Math.max(0, q.globalDailySec - globalUsed);
  if (globalLeft < q.minGrantSec) return { granted: 0, reason: 'busy' };
  return { granted: Math.min(left, q.sessionMaxSec, globalLeft) };
}

/** Sof hisob: suhbat tugaganda qancha qaytariladi */
export function computeRefund(granted: number, issuedAtMs: number, nowMs: number): number {
  const elapsed = Math.ceil((nowMs - issuedAtMs) / 1000);
  const used = Math.min(granted, Math.max(5, elapsed));
  return granted - used;
}

export type Reservation = { ok: true; sid: string; granted: number; left: number } | { ok: false; reason: 'limit' | 'busy'; left: number };

export async function reserveVoice(id: Identity): Promise<Reservation> {
  const d = await getDb();
  if (!d) return { ok: true, sid: 'nostore', granted: Math.min(id.limit, QUOTA.sessionMaxSec), left: id.limit };
  const { FieldValue } = await import('firebase-admin/firestore');
  const userRef = d.doc(`voice/${id.who}`);
  const dayRef = d.doc(`daily/${toshkentDay()}`);
  return d.runTransaction(async (tx) => {
    const [u, g] = await Promise.all([tx.get(userRef), tx.get(dayRef)]);
    const used = (u.get('used') as number) || 0;
    const { granted, reason } = computeGrant(id.limit, used, (g.get('voiceSec') as number) || 0);
    if (!granted) return { ok: false as const, reason: reason!, left: Math.max(0, id.limit - used) };
    const sid = randomUUID();
    tx.set(userRef, { used: FieldValue.increment(granted), tier: id.tier, updated: Date.now() }, { merge: true });
    tx.set(dayRef, { date: toshkentDay(), voiceSec: FieldValue.increment(granted) }, { merge: true });
    tx.set(d.doc(`voiceSessions/${sid}`), { who: id.who, granted, issuedAt: Date.now(), ended: false });
    return { ok: true as const, sid, granted, left: id.limit - used };
  });
}

/** Suhbat tugadi (yoki token olinmadi: full = true) — ishlatilmagan vaqtni qaytaradi */
export async function releaseVoice(sid: string, who: string, full = false): Promise<void> {
  const d = await getDb();
  if (!d || !/^[0-9a-f-]{36}$/.test(sid)) return;
  const { FieldValue } = await import('firebase-admin/firestore');
  const ref = d.doc(`voiceSessions/${sid}`);
  await d.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('ended') || s.get('who') !== who) return;
    const granted = s.get('granted') as number;
    const refund = full ? granted : computeRefund(granted, s.get('issuedAt') as number, Date.now());
    const day = toshkentDay(s.get('issuedAt') as number);
    tx.update(ref, { ended: true, usedSec: granted - refund });
    if (refund > 0) {
      tx.set(d.doc(`voice/${who}`), { used: FieldValue.increment(-refund) }, { merge: true });
      tx.set(d.doc(`daily/${day}`), { voiceSec: FieldValue.increment(-refund) }, { merge: true });
    }
  });
}

/** Obunaga qiziqish bildirgan foydalanuvchi (keyin bog'lanish uchun) */
export async function markInterest(tgId: number): Promise<void> {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ wantsPro: Date.now() }, { merge: true });
}
