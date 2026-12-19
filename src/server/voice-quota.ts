// Jonli ovozli suhbat vaqti hisobi (soniyalarda).
// Mehmon: 2 daqiqa. Telegram orqali kirgan: yana 2 daqiqa. Obunachi (plan: 'pro'): to'langan 30 kunlik davrga 15 daqiqa.
// Bepul vaqt ekranda sanab ko'rsatilmaydi (tugagach obuna taklifi chiqadi); aniq sonlar tarif va shartlarda yozilgan.
// Vaqt token berilganda band qilinadi, suhbat tugaganda ishlatilmagan qismi qaytariladi.
// Token berilgach uni bekor qilib bo'lmaydi, shuning uchun kunlik boshlash soni ham cheklangan (startsPerDay).
import { randomUUID } from 'node:crypto';
import { adminIds } from './billing.js';
import { getDb, toshkentDay } from './store.js';

export const QUOTA = {
  guestSec: 120,
  userSec: 120,
  proPeriodSec: 900, // obuna davri (30 kun) uchun jami: 15 daqiqa (matnlarda ham shu son yozilgan)
  adminDaySec: 3600, // admin: kuniga (sinov va namoyish uchun)
  sessionMaxSec: 480, // bitta suhbat uzunligi (keyin qaytadan boshlash mumkin)
  minGrantSec: 15,
  globalDailySec: Number(process.env.LIVE_DAILY_CAP_SEC || 14_400), // umumiy kunlik chegara: API balansini himoya qiladi
  // Token berilgach uni bekor qilib bo'lmaydi: "boshladi — darhol tugatdi — vaqt qaytdi" usuli bilan cheksiz gaplashilmasin
  startsPerDay: { guest: 12, user: 16, pro: 40 },
  // Mehmon brauzer ID'sini o'zi tanlaydi, shuning uchun IP bo'yicha ham chegara bor (bitta Wi-Fi'da ko'p odam bo'lishi mumkin)
  ipGuestSec: Number(process.env.LIVE_IP_GUEST_SEC || 10_800), // bitta Wi-Fi'dagi zal (hakaton) uchun keng
  ipGuestStarts: 400,
  // Mehmonlar umumiy vaqtning shu qismidan oshira olmaydi — qolgani ro'yxatdan o'tganlar va obunachilar uchun
  guestPoolShare: 0.6,
};

export type Tier = 'guest' | 'user' | 'pro';
export interface Identity {
  who: string; // hisob kaliti
  tier: Tier;
  limit: number;
  /** Admin: umumiy kunlik chegara qo'llanmaydi — namoyish paytida "band" bo'lib qolmasin */
  admin?: boolean;
}

/** Kim gapiryapti va uning limiti qancha */
export async function identify(tgId: number | null, uid: string | undefined): Promise<Identity | null> {
  if (tgId) {
    const d = await getDb();
    const acc = d ? ((await d.doc(`accounts/${tgId}`).get()).data() as { plan?: string; proUntil?: number } | undefined) : undefined;
    // Admin: har kuni yangi hisob (obuna davriga bog'liq emas)
    if ((await adminIds().catch(() => [] as number[])).includes(tgId)) return { who: `tg_${tgId}_adm_${toshkentDay()}`, tier: 'pro', limit: QUOTA.adminDaySec, admin: true };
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

export type Reservation = { ok: true; sid: string; granted: number; left: number } | { ok: false; reason: 'limit' | 'busy' | 'starts' | 'guest'; left: number };

/**
 * Suhbat uchun vaqt ajratadi. `ipKey` — mehmonning IP manzili xeshi (IP o'zi saqlanmaydi).
 */
export async function reserveVoice(id: Identity, ipKey?: string): Promise<Reservation> {
  const d = await getDb();
  if (!d) return { ok: true, sid: 'nostore', granted: Math.min(id.limit, QUOTA.sessionMaxSec), left: id.limit };
  const { FieldValue } = await import('firebase-admin/firestore');
  const userRef = d.doc(`voice/${id.who}`);
  const today = toshkentDay();
  const dayRef = d.doc(`daily/${today}`);
  const ipRef = id.tier === 'guest' && ipKey && /^[0-9a-f]{16,64}$/.test(ipKey) ? d.doc(`voice/ip_${ipKey}_${today}`) : null;
  return d.runTransaction(async (tx) => {
    const [u, g, ip] = await Promise.all([tx.get(userRef), tx.get(dayRef), ipRef ? tx.get(ipRef) : null]);
    const used = (u.get('used') as number) || 0;
    const left = Math.max(0, id.limit - used);
    // Kuniga boshlash soni
    const starts = u.get('startsDay') === today ? (u.get('starts') as number) || 0 : 0;
    if (starts >= QUOTA.startsPerDay[id.tier]) return { ok: false as const, reason: 'starts' as const, left };
    const globalUsed = (g.get('voiceSec') as number) || 0;
    if (id.tier === 'guest') {
      if (globalUsed >= QUOTA.globalDailySec * QUOTA.guestPoolShare) return { ok: false as const, reason: 'guest' as const, left };
      if (ip && (((ip.get('used') as number) || 0) >= QUOTA.ipGuestSec || ((ip.get('starts') as number) || 0) >= QUOTA.ipGuestStarts)) return { ok: false as const, reason: 'guest' as const, left };
    }
    const { granted, reason } = computeGrant(id.limit, used, id.admin ? 0 : globalUsed);
    if (!granted) return { ok: false as const, reason: reason!, left };
    const sid = randomUUID();
    tx.set(userRef, { used: FieldValue.increment(granted), tier: id.tier, updated: Date.now(), startsDay: today, starts: starts + 1 }, { merge: true });
    tx.set(dayRef, { date: today, voiceSec: FieldValue.increment(granted) }, { merge: true });
    if (ipRef) tx.set(ipRef, { used: FieldValue.increment(granted), starts: FieldValue.increment(1), expireAt: new Date(Date.now() + 2 * 86_400_000) }, { merge: true });
    tx.set(d.doc(`voiceSessions/${sid}`), { who: id.who, granted, issuedAt: Date.now(), ended: false, ip: ipRef ? ipRef.id : null, expireAt: new Date(Date.now() + 7 * 86_400_000) });
    return { ok: true as const, sid, granted, left };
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
      const ip = s.get('ip') as string | null;
      if (ip && /^ip_[0-9a-f]+_[\d-]+$/.test(ip)) tx.set(d.doc(`voice/${ip}`), { used: FieldValue.increment(-refund) }, { merge: true });
    }
  });
}

/** Obunaga qiziqish bildirgan foydalanuvchi (keyin bog'lanish uchun) */
export async function markInterest(tgId: number): Promise<void> {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ wantsPro: Date.now() }, { merge: true });
}
