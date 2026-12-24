// Jonli ovozli suhbat vaqti hisobi (soniyalarda).
// Obunasiz: jami 1 daqiqa — kirmasdan ham, Telegram orqali kirib ham (shu brauzerda mehmon bo'lib ishlatgani hisobga qo'shiladi). Obunachi (plan: 'pro'): to'langan 30 kunlik davrga 15 daqiqa.
// Bepul vaqt ekranda sanab ko'rsatilmaydi (tugagach obuna taklifi chiqadi); aniq sonlar tarif va shartlarda yozilgan.
// Vaqt token berilganda band qilinadi, suhbat tugaganda ishlatilmagan qismi odamning o'z hisobiga qaytariladi.
// Lekin berilgan tokenni bekor qilib bo'lmaydi: brauzer "tugatdim" desa ham u muddati oxirigacha ishlaydi.
// Shuning uchun umumiy chegaralar (IP, mehmonlar ulushi, kunlik jami) BERILGAN soniyalar bo'yicha ham tekshiriladi —
// bu hisoblagichlarni "end" kamaytirmaydi. Har boshlash kamida minChargeSec yechadi, kunlik boshlash soni ham cheklangan.
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { adminIds } from './billing.js';
import { getDb, toshkentDay } from './store.js';
import { safeEq } from './telegram.js';

/** Muhit o'zgaruvchisidagi son; yozilmagan yoki son bo'lmasa — odatiy qiymat (NaN chegarani jimgina o'chirib qo'ymasin) */
const envSec = (name: string, fallback: number): number => {
  const raw = process.env[name];
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

export const QUOTA = {
  // Bepul sinov: jami 1 daqiqa, keyin obuna. Mehmon va kirgan odam uchun bir xil son (matnlarda ham bitta son yozilgan)
  guestSec: 60,
  userSec: 60,
  proPeriodSec: 900, // obuna davri (30 kun) uchun jami: 15 daqiqa (matnlarda ham shu son yozilgan)
  adminDaySec: 3600, // admin: kuniga (sinov va namoyish uchun)
  // Bitta suhbat uzunligi (keyin ilova qaytadan boshlaydi). Har boshlash shuncha soniyani «berilgan» hisobiga yozadi,
  // shuning uchun qisqa: 30 soniyalik suhbat umumiy chegaradan 480 emas, 240 soniya oladi
  sessionMaxSec: 240,
  adminSessionMaxSec: 480, // namoyishda uzilmasin
  minGrantSec: 15,
  // Har boshlash kamida shuncha yechadi: token berilgan, "darhol tugatdim" degan so'zga vaqt deyarli to'liq qaytmaydi
  minChargeSec: 20,
  // Haqiqatda ishlatilgan vaqt (qaytarilgani ayirilgan) bo'yicha kunlik chegara; statistika ham shu hisobdan
  globalDailySec: envSec('LIVE_DAILY_CAP_SEC', 14_400),
  // Bir kunda BERILGAN tokenlar jami (qaytarish kamaytirmaydi): API balansining haqiqiy chegarasi
  globalIssuedSec: envSec('LIVE_ISSUED_CAP_SEC', 36_000),
  // Token berilgach uni bekor qilib bo'lmaydi: "boshladi — darhol tugatdi — vaqt qaytdi" usuli bilan cheksiz gaplashilmasin
  // `gift` — advokatga ro'yxatdan o'tganda tasdiqsiz berilgan (to'lanmagan) PRO: hisob ochish arzon, shuning uchun torroq
  startsPerDay: { guest: 6, user: 8, pro: 20, gift: 8 },
  // Bitta hisobga bir kunda BERILGAN soniyalar: bir necha hisob umumiy 36 000 soniyani tugatib, zalni «band» qilib qo'ya olmasin
  dayIssuedSec: { guest: 480, user: 600, pro: 1920, gift: 960 },
  // Shu ulushning yarmi berilgach suhbatlar qisqa bo'ladi: aks holda 20 soniyadan 8 marta gaplashgan obunachi (8 × 240) o'sha kuni yopilib qolardi
  shortGrantSec: 60,
  // Ulanmagan suhbat (mikrofon rad etildi, Gemini ulanmadi, odam bekor qildi) shu soniya ichida tugasa — kuniga bir marta to'liq qaytadi
  unconnectedRefundSec: 20,
  // Mehmon brauzer ID'sini o'zi tanlaydi, shuning uchun IP bo'yicha ham chegara bor (bitta Wi-Fi'da ko'p odam bo'lishi mumkin)
  ipGuestSec: envSec('LIVE_IP_GUEST_SEC', 10_800), // bitta Wi-Fi'dagi zal (hakaton) uchun keng
  // Bitta IP'dagi mehmonlarga bir kunda berilgan tokenlar: 150 mehmon × 60 soniya. Kirgan foydalanuvchiga taalluqli emas
  ipGuestIssuedSec: envSec('LIVE_IP_GUEST_ISSUED_SEC', 9_000),
  ipGuestStarts: 400,
  // Mehmonlar umumiy vaqtning shu qismidan oshira olmaydi — qolgani ro'yxatdan o'tganlar va obunachilar uchun
  guestPoolShare: 0.6,
};

export type Tier = 'guest' | 'user' | 'pro';
export interface Identity {
  who: string; // hisob kaliti
  tier: Tier;
  limit: number;
  /** Obunasiz kirgan odam: shu brauzerda kirishdan oldin (mehmon bo'lib) ishlatgan vaqti ham bepul daqiqasidan ayiriladi */
  guestKey?: string;
  /** Admin: umumiy kunlik chegara qo'llanmaydi — namoyish paytida "band" bo'lib qolmasin */
  admin?: boolean;
  /** Sovg'a qilingan (to'lanmagan) PRO: boshlashlar va kunlik berilgan soniyalar torroq */
  gift?: boolean;
}

const UID_RE = /^[a-z0-9-]{8,64}$/i;
/** Suhbat raqami (UUID). Shakli to'g'ri bo'lmagan so'rov bazaga yetib bormaydi */
export const SID_RE = /^[0-9a-f-]{36}$/;
/**
 * Obunachining shu davrdagi jonli ovoz limiti. Admin bitta hisobga alohida limit qo'yishi mumkin (`accounts/<id>.liveLimitSec`, masalan hamkor uchun
 * 20 daqiqa): u faqat 1 daqiqadan 60 daqiqagacha bo'lsa olinadi, aks holda odatdagi 15 daqiqa. Kunlik va umumiy chegaralar o'zgarmaydi.
 */
export const proLimit = (custom: unknown): number =>
  typeof custom === 'number' && Number.isFinite(custom) && custom >= 60 && custom <= 3600 ? Math.floor(custom) : QUOTA.proPeriodSec;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Kim gapiryapti va uning limiti qancha */
export async function identify(tgId: number | null, uid: string | undefined): Promise<Identity | null> {
  if (tgId) {
    const d = await getDb();
    const acc = d ? ((await d.doc(`accounts/${tgId}`).get()).data() as { plan?: string; proUntil?: number; lawyerGift?: boolean; paidTotal?: number; liveLimitSec?: number } | undefined) : undefined;
    // Admin: har kuni yangi hisob (obuna davriga bog'liq emas)
    if ((await adminIds().catch(() => [] as number[])).includes(tgId)) return { who: `tg_${tgId}_adm_${toshkentDay()}`, tier: 'pro', limit: QUOTA.adminDaySec, admin: true };
    // Obuna muddati o'tgan bo'lsa, foydalanuvchi oddiy tarifga qaytadi
    if (acc?.plan === 'pro' && (acc.proUntil || 0) > Date.now()) {
      const gift = !!acc.lawyerGift && !(num(acc.paidTotal) > 0);
      return { who: `tg_${tgId}_p${acc.proUntil}`, tier: 'pro', limit: proLimit(acc.liveLimitSec), ...(gift ? { gift } : {}) }; // har to'langan davrga alohida hisob
    }
    return { who: `tg_${tgId}`, tier: 'user', limit: QUOTA.userSec, ...(uid && UID_RE.test(uid) ? { guestKey: `anon_${uid}` } : {}) };
  }
  if (uid && UID_RE.test(uid)) return { who: `anon_${uid}`, tier: 'guest', limit: QUOTA.guestSec };
  return null;
}

/**
 * Suhbat egasining kalitlari — bazani o'qimasdan: Telegram ID imzolangan sessiyadan, mehmon ID so'rovning o'zidan olinadi.
 * "end" shu bilan ishlaydi: yolg'on so'rov hisobni o'qitmaydi, obuna yoki kun almashgan bo'lsa ham vaqt egasiga qaytadi.
 */
export function ownerKeys(tgId: number | null, uid: string | undefined): string[] {
  const keys: string[] = [];
  if (tgId) keys.push(`tg_${tgId}`);
  if (uid && UID_RE.test(uid)) keys.push(`anon_${uid}`);
  return keys;
}

/** Suhbat shu odamnikimi: Telegram hisobining istalgan davri (oddiy, obuna davri, admin kuni) yoki aynan shu mehmon */
const owns = (owner: string, who: string) => who === owner || (/^tg_\d+$/.test(owner) && who.startsWith(`${owner}_`));

/** Sof hisob: qancha berish mumkin (test qilinadi) */
export function computeGrant(limit: number, used: number, globalUsed: number, q: { minGrantSec: number; globalDailySec: number; sessionMaxSec: number } = QUOTA): { granted: number; reason?: 'limit' | 'busy' } {
  const left = Math.max(0, limit - used);
  if (left < q.minGrantSec) return { granted: 0, reason: 'limit' };
  const globalLeft = Math.max(0, q.globalDailySec - globalUsed);
  if (globalLeft < q.minGrantSec) return { granted: 0, reason: 'busy' };
  return { granted: Math.min(left, q.sessionMaxSec, globalLeft) };
}

/**
 * Sof hisob: BERILGAN (qaytarilmaydigan) soniyalar chegarasida qancha joy qolgan.
 * `issued.global` — bugun hammaga berilgani (adminlarsiz), `issued.ip` — shu IP'dagi mehmonlarga berilgani (mehmon bo'lmasa null).
 * Berilgan miqdor qolgan joygacha qisqartiriladi, shuning uchun jami hech qachon chegaradan oshmaydi.
 */
export function capByIssued(granted: number, who: { tier: Tier; admin?: boolean }, issued: { global: number; ip: number | null }, q = QUOTA): { granted: number; reason?: 'busy' | 'guest' } {
  if (who.admin) return { granted };
  let room = q.globalIssuedSec - issued.global;
  if (who.tier === 'guest') {
    const guestRoom = Math.min(Math.round(q.globalIssuedSec * q.guestPoolShare) - issued.global, issued.ip === null ? Infinity : q.ipGuestIssuedSec - issued.ip);
    if (guestRoom < q.minGrantSec) return { granted: 0, reason: 'guest' };
    room = Math.min(room, guestRoom);
  }
  if (room < q.minGrantSec) return { granted: 0, reason: 'busy' };
  return { granted: Math.min(granted, Math.floor(room)) };
}

/** Sof hisob: suhbat tugaganda odamning o'z hisobiga qancha qaytariladi (har boshlash kamida minChargeSec turadi) */
export function computeRefund(granted: number, issuedAtMs: number, nowMs: number, q: { minChargeSec: number } = QUOTA): number {
  const elapsed = Math.ceil((nowMs - issuedAtMs) / 1000);
  const used = Math.min(granted, Math.max(q.minChargeSec, elapsed));
  return granted - used;
}

export type Reservation = { ok: true; sid: string; granted: number; left: number } | { ok: false; reason: 'limit' | 'busy' | 'starts' | 'guest'; left: number };

/**
 * Suhbat uchun vaqt ajratadi. `ipKey` — mehmonning IP manzili xeshi (IP o'zi saqlanmaydi).
 * Ikki xil hisob yuritiladi: qaytariladigan (odamning o'z vaqti va statistika: used, voiceSec) va
 * qaytarilmaydigan (berilgan tokenlar: issued, voiceIssued) — umumiy chegaralar ikkinchisiga ham qaraydi.
 */
export async function reserveVoice(id: Identity, ipKey?: string): Promise<Reservation> {
  const d = await getDb();
  // Baza sozlangan, lekin ulanmadi: hisobsiz token berilmaydi (chaqiruvchi 503 qaytaradi). Bazasiz mahalliy ishga tushirishda — cheklovsiz
  if (!d && process.env.FIREBASE_SERVICE_ACCOUNT) throw new Error('voice store unavailable');
  if (!d) return { ok: true, sid: 'nostore', granted: Math.min(id.limit, QUOTA.sessionMaxSec), left: id.limit };
  const { FieldValue } = await import('firebase-admin/firestore');
  const userRef = d.doc(`voice/${id.who}`);
  const today = toshkentDay();
  const dayRef = d.doc(`daily/${today}`);
  const ipRef = id.tier === 'guest' && ipKey && /^[0-9a-f]{16,64}$/.test(ipKey) ? d.doc(`voice/ip_${ipKey}_${today}`) : null;
  return d.runTransaction(async (tx) => {
    const [u, g, ip, before] = await Promise.all([tx.get(userRef), tx.get(dayRef), ipRef ? tx.get(ipRef) : null, id.guestKey ? tx.get(d.doc(`voice/${id.guestKey}`)) : null]);
    // Kirishdan oldin mehmon bo'lib gaplashgani ham sanaladi: kirish ikkinchi bepul daqiqani bermaydi
    const used = num(u.get('used')) + (before ? Math.max(0, num(before.get('used'))) : 0);
    const left = Math.max(0, id.limit - used);
    const refuse = (reason: 'limit' | 'busy' | 'starts' | 'guest') => ({ ok: false as const, reason, left });
    // Kuniga boshlash soni
    const sameDay = u.get('startsDay') === today;
    const starts = sameDay ? num(u.get('starts')) : 0;
    const kind = id.gift ? 'gift' : id.tier;
    // Admin (namoyish va mashqlar) boshlashlar soni bilan cheklanmaydi: uning chegarasi — kunlik adminDaySec, har boshlash kamida minChargeSec
    if (!id.admin && starts >= QUOTA.startsPerDay[kind]) return refuse('starts');
    // Shu hisobga bugun berilgan soniyalar (qaytarish kamaytirmaydi)
    const dayIssued = sameDay ? num(u.get('dayIssued')) : 0;
    const dayRoom = id.admin ? Infinity : QUOTA.dayIssuedSec[kind] - dayIssued;
    if (dayRoom < QUOTA.minGrantSec) return refuse('starts');
    const globalUsed = num(g.get('voiceSec'));
    if (id.tier === 'guest') {
      if (globalUsed >= QUOTA.globalDailySec * QUOTA.guestPoolShare) return refuse('guest');
      if (ip && (num(ip.get('used')) >= QUOTA.ipGuestSec || num(ip.get('starts')) >= QUOTA.ipGuestStarts)) return refuse('guest');
    }
    const own = computeGrant(id.limit, used, id.admin ? 0 : globalUsed, id.admin ? { ...QUOTA, sessionMaxSec: QUOTA.adminSessionMaxSec } : QUOTA);
    if (!own.granted) return refuse(own.reason!);
    // Berilgan tokenlar chegarasi: "boshladi — darhol tugatdi" usuli bilan olingan vaqt ham shu yerda sanaladi
    const cap = capByIssued(own.granted, id, { global: num(g.get('voiceIssued')), ip: ip ? num(ip.get('issued')) : null });
    if (!cap.granted) return refuse(cap.reason!);
    const short = !id.admin && dayIssued >= QUOTA.dayIssuedSec[kind] / 2;
    const granted = Math.min(cap.granted, Math.floor(dayRoom), short ? QUOTA.shortGrantSec : Infinity);
    // Admin tokenlari umumiy "berilgan" hisobiga qo'shilmaydi: namoyish oldidagi mashqlar boshqalarning ulushini yemasin
    const issued = id.admin ? 0 : granted;
    const sid = randomUUID();
    const now = Date.now();
    tx.set(userRef, { used: FieldValue.increment(granted), tier: id.tier, updated: now, startsDay: today, starts: starts + 1, dayIssued: dayIssued + granted }, { merge: true });
    tx.set(dayRef, { date: today, voiceSec: FieldValue.increment(granted), voiceIssued: FieldValue.increment(issued) }, { merge: true });
    if (ipRef) tx.set(ipRef, { used: FieldValue.increment(granted), issued: FieldValue.increment(granted), starts: FieldValue.increment(1), expireAt: new Date(now + 2 * 86_400_000) }, { merge: true });
    tx.set(d.doc(`voiceSessions/${sid}`), { who: id.who, granted, issued, issuedAt: now, ended: false, ip: ipRef ? ipRef.id : null, expireAt: new Date(now + 7 * 86_400_000) });
    return { ok: true as const, sid, granted, left };
  });
}

/**
 * Suhbat tugadi — ishlatilmagan vaqt egasining hisobiga (va statistikaga) qaytadi; "berilgan" hisoblagichlarga tegilmaydi.
 * `owner` — egasining kaliti yoki kalitlari (ownerKeys). `full = true` faqat server o'zi chaqiradi: token umuman
 * berilmagan (Gemini javob bermadi), shuning uchun boshlash ham, berilgan soniyalar ham to'liq ortga qaytadi.
 * `heardSec` — brauzer oxirigacha ijro etgan ovoz (faqat nosozlikni aniqlash uchun: 0 bo'lsa, odam yordamchini eshitmagan).
 */
export async function releaseVoice(sid: string, owner: string | string[], full = false, unconnected = false, heardSec?: number): Promise<void> {
  const d = await getDb();
  if (!d || !SID_RE.test(sid)) return;
  const owners = Array.isArray(owner) ? owner : [owner];
  const { FieldValue } = await import('firebase-admin/firestore');
  const ref = d.doc(`voiceSessions/${sid}`);
  await d.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('ended')) return;
    const who = s.get('who') as string;
    if (typeof who !== 'string' || !owners.some((o) => owns(o, who))) return;
    const granted = num(s.get('granted'));
    const issuedAt = num(s.get('issuedAt'));
    const now = Date.now();
    // Suhbat umuman ulanmagan (mikrofon rad etildi, Gemini ulanmadi, odam darhol bekor qildi): odamning o'z vaqti va boshlashi
    // to'liq qaytadi — kuniga bir marta (bu belgi brauzerdan keladi). «Berilgan» hisoblagichlar o'zgarmaydi: pul chegarasi shular
    let grace = false;
    if (unconnected && !full && now - issuedAt <= QUOTA.unconnectedRefundSec * 1000) {
      const u = await tx.get(d.doc(`voice/${who}`));
      grace = u.get('graceDay') !== toshkentDay(now);
    }
    const refund = full || grace ? granted : computeRefund(granted, issuedAt, now);
    tx.update(ref, { ended: true, usedSec: granted - refund, ...(heardSec === undefined ? {} : { heardSec }) });
    if (refund <= 0) return;
    const ipId = s.get('ip') as string | null;
    const ipRef = ipId && /^ip_[0-9a-f]+_[\d-]+$/.test(ipId) ? d.doc(`voice/${ipId}`) : null;
    const user: Record<string, unknown> = { used: FieldValue.increment(-refund) };
    const day: Record<string, unknown> = { voiceSec: FieldValue.increment(-refund) };
    const ip: Record<string, unknown> = { used: FieldValue.increment(-refund) };
    if (grace) Object.assign(user, { starts: FieldValue.increment(-1), graceDay: toshkentDay(now) });
    if (full) {
      user.starts = FieldValue.increment(-1);
      user.dayIssued = FieldValue.increment(-granted); // token umuman berilmadi: hisobning kunlik ulushi ham qaytadi
      day.voiceIssued = FieldValue.increment(-num(s.get('issued')));
      ip.issued = FieldValue.increment(-granted);
      ip.starts = FieldValue.increment(-1);
    }
    tx.set(d.doc(`voice/${who}`), user, { merge: true });
    tx.set(d.doc(`daily/${toshkentDay(issuedAt)}`), day, { merge: true });
    if (ipRef) tx.set(ipRef, ip, { merge: true });
  });
}

// ---------- suhbat raqamining imzosi ----------
// "end" so'rovi bazani o'qiydi. Imzo bo'lmasa, to'qib chiqarilgan raqamlar bilan bepul rejadagi o'qish kvotasini tugatish mumkin edi:
// imzosiz yoki boshqa egasiniki bo'lgan raqam bazaga yetib bormaydi.
let localKey: Buffer | undefined;
const sidKey = () => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (token) return createHash('sha256').update(token + ':davo-live-sid').digest();
  return (localKey ??= randomBytes(32)); // mahalliy ishga tushirish: shu jarayon ichida yetadi
};
const sidSig = (sid: string, owner: string) => createHmac('sha256', sidKey()).update(`${sid}|${owner}`).digest('base64url').slice(0, 22);

/** Brauzerga beriladigan suhbat raqami: `<uuid>.<imzo>`; imzo egasining asosiy kaliti (tg_<id> yoki anon_<uid>) bilan */
export const signSid = (sid: string, owner: string): string => `${sid}.${sidSig(sid, owner)}`;

/** Imzolangan raqamdan bazadagi raqamni oladi; imzo egalardan biriga mos kelmasa — null */
export function openSid(signed: unknown, owners: string[]): string | null {
  if (typeof signed !== 'string' || signed.length > 80) return null;
  const [sid, sig, extra] = signed.split('.');
  if (extra !== undefined || !sid || !sig || !SID_RE.test(sid)) return null;
  return owners.some((o) => safeEq(sidSig(sid, o), sig)) ? sid : null;
}

/** Obunaga qiziqish bildirgan foydalanuvchi (keyin bog'lanish uchun) */
export async function markInterest(tgId: number): Promise<void> {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ wantsPro: Date.now() }, { merge: true });
}
