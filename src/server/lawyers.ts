// Advokatlar ro'yxati: advokat botda ro'yxatdan o'tadi → ismi oddiy bo'lsa darhol ro'yxatda (aks holda admin tasdiqlaydi) →
// ilovadagi "Advokat topish"da ko'rinadi.
import { LAW_AREAS, LAW_REGIONS, type LawyerCard } from '../domain/lawyers.js';
import { SUB_DAYS, extendUntil } from './billing.js';
import { getDb } from './store.js';

export type LawyerStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export interface LawyerDoc extends LawyerCard {
  tgId: number;
  status: LawyerStatus;
  createdAt: number;
  /** Ariza yuborilgan vaqt: admin tugmasi aynan shu arizaga tegishli ekanini tekshirish uchun */
  submittedAt?: number;
  decidedAt?: number;
  /**
   * Mijoz so'rovlari navbati (./leads.ts): oxirgi so'rov yuborilgan vaqt — eng uzoq kutgan advokat keyingi so'rovni oladi.
   * Ro'yxatga qo'shilganda ham shu vaqt qo'yiladi: yangi advokat navbatning oxiridan boshlaydi.
   */
  lastLeadAt?: number;
  /** Shu advokatga yuborilgan va u qabul qilgan so'rovlar soni */
  leadsSent?: number;
  leadsTaken?: number;
  /** Kunlik qabul chegarasi (./leads.ts, LEAD_TAKE_DAILY): Toshkent vaqti bilan kun va shu kuni qabul qilingan so'rovlar soni */
  takenDay?: string;
  takenCount?: number;
}

const DAY_MS = 86_400_000;
/** Rad etilgan ariza shuncha vaqtdan keyin qayta topshiriladi (adminlarni arizalar bilan ko'mib tashlab bo'lmasin) */
export const REAPPLY_MS = DAY_MS;
/** Ro'yxatga qo'shilgan advokatga sovg'a qilinadigan PRO muddati */
const GIFT_MS = SUB_DAYS * DAY_MS;

const clean = (s: string, max: number) => s.replace(/[<>]/g, '').trim().slice(0, max);

// Ism ilovada hamma fuqaroga ko'rinadi, shuning uchun ro'yxatga faqat oddiy ism chiqadi: «Davo admin», «Tasdiqlangan advokat ✅»,
// havola yoki telefon yozilgan ism tozalab olinadi (`publicName`). Ariza ism sabab kutib qolmaydi — qo'shilish avtomatik.
const NAME_RE = /^\p{L}[\p{L} '’‘`.-]{2,59}$/u;
/** Havola belgilari: http, www va domen oxiri (aziz.UZ, t.me) */
const NAME_LINK = /https?|www\.|\.(?:uz|com|ru|net|org|me|info|biz|io)(?!\p{L})/iu;
/** «so'z.so'z» (advokat.law): nuqtadan keyin kichik harf. Bosh harfli davomi — ism: «Sh.Karimov», «A.A.Karimov» havola emas */
const NAME_DOMAIN = /\p{L}{2,}\.\p{Ll}/u;
/** Davo nomidan gapirayotgandek yoki tekshiruvdan o'tgandek ko'rsatadigan so'zlar (lotin va kirill yozuvida) */
const NAME_BAN = /davo|admin|tasdiq|verified|rasmiy|official|проверен|подтвержд|официал|даво|админ|тасди|расмий/i;
/** Bezakli «shrift» harflari (ᴀᴅᴍɪɴ kabi): taqiqlangan so'zni shular bilan yozib o'tib bo'lmasin */
const NAME_ODD = /(?![A-Za-z\u00C0-\u024F\u0259\u1E00-\u1EFF\u0400-\u04FF])[\p{Script=Latin}\p{Script=Cyrillic}]/u;
const NAME_SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];

/**
 * Sof funksiya: ism oddiymi — 3–60 belgi, faqat harflar (istalgan yozuvda), probel, apostrof, chiziqcha va nuqta; raqam, @, havola,
 * emoji va belgilarsiz; taqiqlangan so'zlarsiz. Bitta so'zda yozuvlar aralash bo'lsa ham oddiy emas («Dаvo» — kirill «а» bilan).
 */
export function plainName(name: unknown): boolean {
  // NFKC: to'liq enli va «matematik» harflar (Ｄａｖｏ, 𝐃𝐚𝐯𝐨) oddiy harfga aylanadi — taqiqlangan so'z ular ortiga yashirinmaydi
  const n = typeof name === 'string' ? name.normalize('NFKC') : '';
  if (!NAME_RE.test(n) || NAME_LINK.test(n) || NAME_DOMAIN.test(n) || NAME_BAN.test(n) || NAME_ODD.test(n)) return false;
  return n.split(/[^\p{L}]+/u).every((word) => NAME_SCRIPTS.filter((re) => re.test(word)).length < 2);
}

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
    tx.set(ref, { tgId, name: publicName(name), username, area, status: 'draft', createdAt: cur?.createdAt ?? Date.now() }, { merge: true });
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

/** Ro'yxatga qo'shilish natijasi. auto — admin tasdig'i kutilmadi; gifted — shu qadamda 1 oylik PRO berildi. */
export interface JoinResult {
  doc: LawyerDoc;
  notify: boolean;
  auto: boolean;
  gifted: boolean;
}

/**
 * Ro'yxatda ko'rinadigan ism: Telegram ismidagi bezak va chalg'ituvchi qismlar olib tashlanadi — emoji va belgilar, raqamlar, havola va
 * @nomlar, «tasdiqlangan», «rasmiy», «Davo», «admin» kabi so'zlar, yozuvlari aralash so'zlar. Hech narsa qolmasa — «Advokat».
 * Advokat bilan bog'lanish yo'li (username) o'zgarmaydi. Natija har doim `plainName` talabiga mos.
 */
export function publicName(raw: unknown): string {
  const words = (typeof raw === 'string' ? raw : '')
    .normalize('NFKC')
    .replace(/https?:\/\/\S+|www\.\S+|\S+\.(?:uz|com|ru|net|org|me|info|biz|io)(?!\p{L})\S*|@\S+/giu, ' ')
    .replace(/[^\p{L}\p{M} '’‘`.-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.'’‘`-]+|[-'’‘`]+$/g, ''))
    .filter((w) => w && !NAME_BAN.test(w) && !NAME_ODD.test(w) && !NAME_DOMAIN.test(w) && NAME_SCRIPTS.filter((re) => re.test(w)).length < 2);
  const name = words.join(' ').slice(0, 60).trim();
  return plainName(name) ? name : 'Advokat';
}

/**
 * Kutayotgan arizani admin tasdig'isiz ro'yxatga qo'shadi — unga hech qachon admin qaror chiqarmagan bo'lsa. Ism oddiy bo'lmasa tozalab olinadi.
 * `null` — bu yo'l bilan qo'shib bo'lmaydi yoki tasdiqlashda xato chiqdi (ariza kutayotgan holatda qoladi, admin tugma bilan tasdiqlaydi).
 * `auto: false` — shu orada boshqa bosish yoki admin ulgurgan: holat allaqachon o'zgargan, ikkinchi marta xabar berilmaydi.
 */
async function autoApprove(doc: LawyerDoc): Promise<JoinResult | null> {
  if (doc.status !== 'pending' || doc.decidedAt !== undefined) return null;
  try {
    // Avvalgi tartibda yozilgan ariza: ismi tozalanmagan bo'lishi mumkin — ro'yxatga chiqishdan oldin tozalanadi
    if (!plainName(doc.name)) {
      const d = await getDb();
      if (d) await d.doc(`lawyers/${doc.tgId}`).set({ name: publicName(doc.name) }, { merge: true });
    }
    const ok = await decideLawyer(doc.tgId, 'ok', doc.submittedAt);
    if (!ok) return null;
    return ok.changed ? { doc: ok.doc, notify: true, auto: true, gifted: ok.gifted } : { doc: ok.doc, notify: false, auto: false, gifted: false };
  } catch (e) {
    console.error('lawyer auto-approve', String(e).slice(0, 160));
    return null;
  }
}

/**
 * Hudud tanlandi — ro'yxatga qo'shilish. Arizasiga admin hech qachon qaror chiqarmagan advokat darhol ro'yxatda: tasdiq kutilmaydi va
 * 1 oylik PRO shu zahoti beriladi (advokatlar ko'p — har birini qo'lda tasdiqlash to'siq bo'lib qolmasin). Avvalgi tartibda yuborilib,
 * kutib qolgan ariza ham shunday qo'shiladi (tugma qayta bosilganda). Tekshiruvda faqat admin avval rad etgan yoki ro'yxatdan chiqargan
 * advokatning qayta arizasi qoladi — u o'zi qaytib qo'shila olmaydi.
 */
export async function joinLawyer(tgId: number, regionIndex: number): Promise<JoinResult | null> {
  const r = await submitLawyer(tgId, regionIndex);
  if (!r) return null;
  return (await autoApprove(r.doc)) ?? { ...r, auto: false, gifted: false };
}

/**
 * Arizasi kutib qolgan advokat qaytib keldi (/advokat, /kabinet): unga admin hech qachon qaror chiqarmagan bo'lsa,
 * hoziroq ro'yxatga qo'shiladi — joinLawyer bilan bir xil (`auto: true`). Qolgan hamma holatda — null: hech narsa o'zgarmaydi. Xato chiqarmaydi.
 */
export async function finishPendingJoin(tgId: number): Promise<JoinResult | null> {
  try {
    const doc = await getLawyer(tgId);
    const r = doc ? await autoApprove(doc) : null;
    return r?.auto ? r : null;
  } catch (e) {
    console.error('lawyer finish join', String(e).slice(0, 160));
    return null;
  }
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
  /** Shu qarorda (ro'yxatdan chiqarish) sovg'a PRO qaytarib olindi: advokatga buni aytish uchun */
  giftRevoked?: boolean;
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
    const now = Date.now();
    // Yangi tasdiqlangan advokat navbatning oxiriga turadi: `lastLeadAt` bo'lmasa u kutib turganlardan oldin so'rov olardi
    const next: LawyerDoc = { ...cur, status: approve ? 'approved' : 'rejected', decidedAt: now, ...(approve ? { lastLeadAt: now } : {}) };
    tx.set(ref, next);
    const acc = accSnap.data() as { proUntil?: number; lawyerGift?: boolean; lawyerGiftAt?: number; lawyerGiftRevoked?: boolean } | undefined;
    // Ro'yxatga qo'shilgan advokatga 1 oylik PRO sovg'a (bir marta)
    const gifted = approve && !acc?.lawyerGift;
    if (gifted) tx.set(accRef, { plan: 'pro', proUntil: extendUntil(acc?.proUntil, now), lawyerGift: true, lawyerGiftAt: now }, { merge: true });
    // Sovg'a advokatlik uchun berilgan: admin ro'yxatdan chiqarsa, PRO muddati 30 kunga qisqaradi (hozirdan ortga emas — hech narsa
    // qolmasa, hisob shu zahoti oddiy bo'ladi). Sovg'a oyi allaqachon o'tib bo'lgan bo'lsa tegilmaydi: qolgan kunlar pulga olingan.
    const giftAt = acc?.lawyerGiftAt ?? cur.decidedAt ?? now;
    const giftRevoked = action === 'off' && !!acc?.lawyerGift && !acc.lawyerGiftRevoked && now - giftAt < GIFT_MS;
    if (giftRevoked) tx.set(accRef, { proUntil: Math.max(now, (acc?.proUntil || 0) - GIFT_MS), lawyerGiftRevoked: true }, { merge: true });
    // Qaytarib olingan sovg'a admin advokatni qayta tasdiqlaganda qaytadi. `gifted` false qoladi: sovg'a ikkinchi marta e'lon qilinmaydi
    if (approve && acc?.lawyerGiftRevoked) {
      tx.set(accRef, { plan: 'pro', proUntil: extendUntil(acc.proUntil, now), lawyerGiftAt: now, lawyerGiftRevoked: false }, { merge: true });
    }
    return { doc: next, changed: true, gifted, ...(giftRevoked ? { giftRevoked } : {}) };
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
