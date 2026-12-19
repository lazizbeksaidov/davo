// Advokatlar ro'yxati. Tartib: advokat botda Adliya vazirligi reyestri bo'yicha tekshiriladi (./lawyer-verify.ts) → yo'nalish → hudud →
// tasdiqlangan bo'lsa darhol ro'yxatda (telefon reyestrga mos kelmasa — admin qaror qiladi) → ilovadagi "Advokat topish"da ko'rinadi.
// Tugmani bosgan har kim advokat bo'lib qolmasin: tekshiruvsiz hech kim avtomatik qo'shilmaydi.
import { LAW_AREAS, LAW_REGIONS, type LawyerCard } from '../domain/lawyers.js';
import { SUB_DAYS, extendUntil } from './billing.js';
import type { Firestore } from 'firebase-admin/firestore';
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
  /** Adliya vazirligi reyestridagi yozuvi (./registry.ts). Yo'q — eski tartibda, tekshiruvsiz qo'shilgan */
  reg?: LawyerReg;
  /** Reyestr bo'yicha tasdiqlangan: Telegram raqami reyestrdagiga mos kelgan yoki (mos kelmaganda) admin tasdiqlagan */
  verified?: boolean;
  verifiedAt?: number;
  /** Telegram raqami — faqat tekshiruv tugamaguncha: F.I.Sh. kutilayotganda va telefon mos kelmay admin qarori kutilayotganda. Keyin o'chiriladi */
  phone?: string;
  /** Shu vaqtgacha F.I.Sh. kutilyapti (telefon reyestrda topilmadi) */
  nameUntil?: number;
  /** F.I.Sh. kutilayotgan raqam reyestrda bir nechta advokatda (tuzilmaning umumiy raqami): u shaxsni isbotlamaydi, ism mos kelsa ham admin qaror qiladi */
  phoneShared?: boolean;
  /** Telefon mos kelmagan, lekin ariza hali yuborilmagan (qoralama — adminlar ko'rmaydi): raqam shu vaqtdan keyin o'chiriladi */
  phoneUntil?: number;
  /** Tekshiruv urinishlari (Toshkent kuni va soni): reyestrga so'rovlar cheklanadi. downCount — shu kuni reyestr javob bermay, qaytarilgan urinishlar */
  tryDay?: string;
  tryCount?: number;
  downCount?: number;
  /** Eski tartibda qo'shilgan advokatga tasdiqlash so'rovi yuborilgan vaqt (ikkinchi marta yuborilmaydi) */
  noticeAt?: number;
}

/** Reyestrdan olingan yozuvning advokat hujjatida saqlanadigan nusxasi. Hammasi — ochiq reyestr ma'lumoti (reyestrdagi telefon saqlanmaydi). */
export interface LawyerReg {
  /** Reyestrdagi raqami: bitta reyestr yozuvi faqat bitta Telegram hisobiga bog'lanadi */
  id: number;
  /** Ro'yxatda ko'rinadigan ism: «Ramazanov Shohzod» (tasdiqlanganda advokatning `name` maydoniga yoziladi) */
  name: string;
  /** «Ramazanov Shohzod Rustam o‘g‘li» */
  fullName: string;
  licNumber: string;
  since: string | null;
  licType: string | null;
  firm: string | null;
  region: string | null;
  district: string | null;
  /** Telegram raqami reyestrdagi raqam bilan bir xil va shu raqam faqat shu yozuvda. false — ism bo'yicha topilgan, telefon bilan isbotlanmagan: admin qaror qiladi */
  phoneMatch: boolean;
  /** Isbotlanmagan yozuvda: Telegram raqami yozuvdagi raqamlardan biri, lekin u yagona ekani tasdiqlanmagan (umumiy raqam yoki qidiruv topmaydigan yozuv). Raqamning o'zi saqlanmaydi */
  sameNumber?: boolean;
  at: number;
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

/**
 * ok — qoralama yozildi; bad — ma'lumot noto'g'ri; approved/pending — ariza o'zgarmaydi; wait — rad etilgan, hali qayta topshirib bo'lmaydi;
 * verify — avval reyestr bo'yicha tekshiruv kerak (hujjatda `reg` yo'q)
 */
export type StartResult = 'ok' | 'bad' | 'approved' | 'pending' | 'wait' | 'verify';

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
    if (!cur?.reg) return 'verify';
    // Tasdiqlangan ism reyestrdan olingan: Telegram ismi uning ustiga yozilmaydi
    tx.set(ref, { tgId, name: cur.verified === true ? cur.name : publicName(name), username, area, status: 'draft', createdAt: cur.createdAt ?? Date.now() }, { merge: true });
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
    if (!cur.reg) return null; // reyestr tekshiruvisiz ariza yuborilmaydi
    const next: LawyerDoc = { ...cur, region, status: 'pending', submittedAt: Date.now() };
    // Ariza endi adminlarda: Telegram raqami (mos kelmagan bo'lsa) ularning qarorigacha turadi — qoralama muddati endi qo'llanmaydi
    delete next.phoneUntil;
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
    // Emoji ortidan qolgan belgilar (⚖️ dagi U+FE0F) harfga tegishli emas: qolib ketsa butun ism «Advokat» bo'lib qolardi
    .replace(/(^|[^\p{L}\p{M}])\p{M}+/gu, '$1')
    .split(/\s+/)
    .map((w) => w.replace(/^[.'’‘`-]+|[-'’‘`]+$/g, ''))
    .filter((w) => w && !NAME_BAN.test(w) && !NAME_ODD.test(w) && !NAME_DOMAIN.test(w) && NAME_SCRIPTS.filter((re) => re.test(w)).length < 2);
  const name = words.join(' ').slice(0, 60).trim();
  return plainName(name) ? name : 'Advokat';
}

/**
 * Kutayotgan arizani admin tasdig'isiz ro'yxatga qo'shadi — faqat reyestr bo'yicha tasdiqlangan (`verified`) va unga hech qachon admin qaror
 * chiqarmagan bo'lsa. Ism reyestrdan olinadi. Telefon mos kelmagan yoki tekshirilmagan ariza adminni kutadi.
 * `null` — bu yo'l bilan qo'shib bo'lmaydi yoki tasdiqlashda xato chiqdi (ariza kutayotgan holatda qoladi, admin tugma bilan tasdiqlaydi).
 * `auto: false` — shu orada boshqa bosish yoki admin ulgurgan: holat allaqachon o'zgargan, ikkinchi marta xabar berilmaydi.
 */
async function autoApprove(doc: LawyerDoc): Promise<JoinResult | null> {
  if (doc.status !== 'pending' || doc.decidedAt !== undefined || doc.verified !== true || !doc.reg) return null;
  try {
    const ok = await decideLawyer(doc.tgId, 'ok', doc.submittedAt);
    if (!ok) return null;
    return ok.changed ? { doc: ok.doc, notify: true, auto: true, gifted: ok.gifted } : { doc: ok.doc, notify: false, auto: false, gifted: false };
  } catch (e) {
    console.error('lawyer auto-approve', String(e).slice(0, 160));
    return null;
  }
}

/**
 * Hudud tanlandi — ro'yxatga qo'shilish. Reyestr bo'yicha tasdiqlangan va arizasiga admin hech qachon qaror chiqarmagan advokat darhol
 * ro'yxatda: tasdiq kutilmaydi va 1 oylik PRO shu zahoti beriladi (advokatlar ko'p — har birini qo'lda tasdiqlash to'siq bo'lib qolmasin).
 * Telefon reyestrga mos kelmagan (`reg` bor, `verified` yo'q) yoki admin avval rad etgan advokatning arizasi admin tekshiruvida qoladi.
 */
export async function joinLawyer(tgId: number, regionIndex: number): Promise<JoinResult | null> {
  const r = await submitLawyer(tgId, regionIndex);
  if (!r) return null;
  return (await autoApprove(r.doc)) ?? { ...r, auto: false, gifted: false };
}

/**
 * Arizasi kutib qolgan advokat qaytib keldi (/advokat, /kabinet) yoki reyestr bo'yicha endi tasdiqlandi: tasdiqlangan va unga admin hech
 * qachon qaror chiqarmagan bo'lsa, hoziroq ro'yxatga qo'shiladi — joinLawyer bilan bir xil (`auto: true`). Qolgan hamma holatda — null: hech narsa o'zgarmaydi. Xato chiqarmaydi.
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
 * vf — ro'yxatdagi (eski tartibda qo'shilgan) advokatning reyestr yozuvini telefon mos kelmasa ham tasdiqlash: PRO va navbatga tegilmaydi.
 * un — shu advokatning isbotlanmagan reyestr yozuvini bekor qilish: yozuv va Telegram raqami o'chadi, ro'yxatdagi o'rni avvalgidek qoladi.
 * Reyestr yozuvi bor arizani tasdiqlash (ok, re) ham uni tasdiqlangan qiladi: ism reyestrdan olinadi. Yozuv boshqa hisobda tasdiqlangan
 * bo'lsa — `taken`, hech narsa o'zgarmaydi. Reyestr yozuvisiz kutayotgan arizaga faqat «rad etish» ishlaydi; reyestr yozuvisiz rad etilgan
 * hujjat esa faqat avval ro'yxatda bo'lgan bo'lsa qaytariladi (re) — tekshiruvsiz yangi odam qo'shilmaydi.
 * Admin «yo'q» degan (no, off, un) isbotlanmagan yozuv hujjatda qolmaydi: belgi ham, reyestrdan olingan ism ham o'chadi.
 */
export type LawyerAction = 'ok' | 'no' | 'off' | 're' | 'vf' | 'un';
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
  /** Bu reyestr yozuvi boshqa Telegram hisobida allaqachon tasdiqlangan: tasdiqlanmadi (bitta yozuv — bitta hisob) */
  taken?: boolean;
}

/**
 * Bu reyestr yozuvi tasdiqlangan boshqa Telegram hisobi (bitta yozuv — bitta hisob); bo'lmasa — undefined. Rad etilgan yoki ro'yxatdan
 * chiqarilgan hujjat yozuvni band qilmaydi: admin xato tasdiqlagan odamni chiqarsa, haqiqiy advokat o'tib oladi.
 */
export async function regHolder(d: Firestore, tgId: number, regId: number): Promise<number | undefined> {
  const byReg = d.collection('lawyers').where('reg.id', '==', regId);
  // Faqat tasdiqlanganlar so'raladi: shu ismni yozib ko'rgan (tasdiqlanmagan) hujjatlar qancha ko'p bo'lmasin, egasi natijadan tushib
  // qolmaydi. Ikkala shart ham tenglik — murakkab indeks kerak emas; baza baribir rad etsa, bitta shart bilan kengroq o'qiladi
  const snap = await byReg.where('verified', '==', true).limit(20).get().catch(() => byReg.limit(300).get());
  return snap.docs.map((x) => x.data() as LawyerDoc).find((l) => l.tgId !== tgId && l.verified === true && l.status !== 'rejected')?.tgId;
}
export const regTakenByOther = async (d: Firestore, tgId: number, regId: number): Promise<boolean> => (await regHolder(d, tgId, regId)) !== undefined;

/** Admin tasdiqlamagan reyestr yozuvi hujjatdan olinadi: belgi ham, tasdiq bilan birga reyestrdan yozilgan ism ham qolmaydi */
function unlinked(l: LawyerDoc): LawyerDoc {
  const next = { ...l };
  // Ism «Advokat» bo'lib qoladi (profil yashirin): qayta topshirganda Telegram ismidan yangilanadi yoki reyestr tasdig'idan keyin to'g'rilanadi
  if (next.verified === true && next.reg && next.name === next.reg.name) next.name = 'Advokat';
  delete next.reg;
  delete next.verified;
  delete next.verifiedAt;
  return next;
}

/** Admin qarori. `stamp` — tugma yaratilgan arizaning `submittedAt` qiymati. */
export async function decideLawyer(tgId: number, action: LawyerAction, stamp?: number): Promise<LawyerDecision | null> {
  const d = await getDb();
  if (!d) return null;
  const ref = d.doc(`lawyers/${tgId}`);
  const accRef = d.doc(`accounts/${tgId}`);
  const approve = action === 'ok' || action === 're';
  const confirms = approve || action === 'vf';
  // Admin reyestr yozuvi bor hujjatni tasdiqlamoqchi: shu yozuv boshqa hisobda tasdiqlangan bo'lsa, ikkinchi hisob uni ololmaydi —
  // hujjatning o'zida `verified` tursa ham (ro'yxatdan chiqarilgan hisob qaytarilguncha yozuvni boshqa hisob olgan bo'lishi mumkin).
  // So'rov tranzaksiyadan oldin, tranzaksiyada esa yozuv o'zgarmaganini tekshiramiz
  const pre = (await ref.get()).data() as LawyerDoc | undefined;
  const checkReg = pre?.reg && confirms ? pre.reg.id : undefined;
  const takenByOther = checkReg !== undefined && (await regTakenByOther(d, tgId, checkReg));
  return d.runTransaction(async (tx) => {
    const [snap, accSnap] = await Promise.all([tx.get(ref), tx.get(accRef)]);
    const cur = snap.data() as LawyerDoc | undefined;
    if (!cur) return null;
    // Tugma boshqa arizaga tegishli: belgisi mos emas. Belgisiz (eski) tugma faqat belgisiz (eski) arizaga ishlaydi.
    if (cur.submittedAt !== undefined && cur.submittedAt !== stamp) return { doc: cur, changed: false, gifted: false, stale: true };
    const allowed =
      action === 'off' ? cur.status === 'approved'
      // Reyestr yozuvisiz qaytarish — faqat avval ro'yxatda bo'lganga (xato chiqarishni tuzatish): `lastLeadAt` ro'yxatga qo'shilganda qo'yiladi
      : action === 're' ? cur.status === 'rejected' && (!!cur.reg || cur.lastLeadAt !== undefined)
      : action === 'vf' || action === 'un' ? cur.status === 'approved' && !!cur.reg && cur.verified !== true
      // Reyestr tekshiruvisiz kutib qolgan (eski) arizani tasdiqlab bo'lmaydi: advokat avval tekshiruvdan o'tadi
      : cur.status === 'pending' && (!!cur.reg || action === 'no');
    if (!allowed) return { doc: cur, changed: false, gifted: false };
    const confirming = !!cur.reg && confirms;
    if (confirming && cur.reg!.id !== checkReg) return { doc: cur, changed: false, gifted: false, stale: true };
    if (confirming && takenByOther) return { doc: cur, changed: false, gifted: false, taken: true };
    const now = Date.now();
    // Admin qaror chiqardi — tekshiruv tugadi: Telegram raqami endi saqlanmaydi (tasdiqlashda ham, rad etishda ham)
    const base = settled(cur);
    // Admin «yo'q» dedi: telefon bilan isbotlanmagan yozuv (admin o'zi tasdiqlagan bo'lsa ham) hujjatda qolmaydi. Aks holda chiqarilgan
    // hisob yozuvni band qilib turar, keyingi arizasi esa tekshiruvsiz «tasdiqlangan» bo'lib ko'rinardi. Telefon mos kelgani — o'zgarmaydi
    const drop = action === 'un' || ((action === 'no' || action === 'off') && cur.reg?.phoneMatch === false);
    const confirmed: LawyerDoc = drop ? unlinked(base) : confirming ? { ...base, verified: true, verifiedAt: cur.verified === true && cur.verifiedAt ? cur.verifiedAt : now, name: cur.reg!.name } : base;
    if (action === 'vf' || action === 'un') {
      tx.set(ref, confirmed);
      return { doc: confirmed, changed: true, gifted: false };
    }
    // Yangi tasdiqlangan advokat navbatning oxiriga turadi: `lastLeadAt` bo'lmasa u kutib turganlardan oldin so'rov olardi.
    // Ro'yxatdan chiqarilganda ham (bo'lmasa) qo'yiladi — «ro'yxatda bo'lgan» belgisi: xato chiqarilgan eski advokatni admin qaytara oladi (re)
    const queued = approve || (action === 'off' && cur.lastLeadAt === undefined) ? { lastLeadAt: now } : {};
    const next: LawyerDoc = { ...confirmed, status: approve ? 'approved' : 'rejected', decidedAt: now, ...queued };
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

/** Tekshiruv tugagan hujjat: Telegram raqami va F.I.Sh. kutish belgisi olib tashlanadi (tranzaksiyada butun hujjat qayta yoziladi) */
export function settled(l: LawyerDoc): LawyerDoc {
  const next = { ...l };
  delete next.phone;
  delete next.nameUntil;
  delete next.phoneShared;
  delete next.phoneUntil;
  return next;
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
  // Reyestr yozuvi admin qarorini kutayotgan ro'yxatdagi advokatlar oxirgi o'ntalikka sig'masa ham chiqadi: kartasi yo'qolsa, qaror shu yerdan
  const listed = docs(approved);
  const review = listed.filter((l) => l.reg && l.verified !== true);
  const recent = listed.filter((l) => !review.includes(l)).sort((a, b) => (b.decidedAt || 0) - (a.decidedAt || 0));
  return [...docs(pending), ...review, ...recent.slice(0, limit)];
}

/**
 * Ilova uchun: ro'yxatdagi va ko'rsatiladigan advokatlar (faqat ko'rsatishga rozi bo'lgan maydonlar). Reyestr bo'yicha tasdiqlanganlar oldinda.
 * Telefon, litsenziya raqami va reyestr yozuvi hech qachon chiqmaydi. Tasdiqlanmagan eski ism (emoji, «ADVOKAT.») tozalab chiqariladi.
 */
export async function listLawyers(): Promise<LawyerCard[]> {
  const d = await getDb();
  if (!d) return [];
  const snap = await d.collection('lawyers').where('status', '==', 'approved').limit(300).get();
  const shown = snap.docs.map((x) => x.data() as LawyerDoc).filter(showable);
  const card = ({ name, username, area, region, verified, reg }: LawyerDoc): LawyerCard =>
    verified === true ? { name, username, area, region, verified: true, ...(reg?.firm ? { firm: reg.firm } : {}) } : { name: publicName(name), username, area, region };
  return [...shown.filter((l) => l.verified === true), ...shown.filter((l) => l.verified !== true)].map(card);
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

// ---------- reyestr bo'yicha tekshiruv ----------
// SHARTNOMA: quyidagi nomlar va turlar o'zgarmaydi — bot-lawyers.ts, leads.ts va api/lawyers.ts shularga tayanadi.

export type VerifyOutcome =
  /**
   * Reyestr tasdiqladi (telefon mos). listed — advokat allaqachon ro'yxatda edi: yo'nalish va hudud qayta so'ralmaydi.
   * fresh — aynan shu chaqiruvda tasdiqlandi (yo'q bo'lsa — avvaldan tasdiqlangan: reyestr qayta so'ralmagan)
   */
  | { kind: 'verified'; doc: LawyerDoc; listed: boolean; fresh?: boolean }
  /** Reyestrda bor va litsenziyasi faol, lekin u yerdagi telefon boshqa: admin qaror qiladi. masked — reyestrdagi raqam yashirilgan ko'rinishda (bo'lmasa null) */
  | { kind: 'mismatch'; doc: LawyerDoc; listed: boolean; masked: string | null }
  /** Telefon reyestrda topilmadi (yoki bir nechta advokatda bor): F.I.Sh. so'raladi — `awaitsName` endi true */
  | { kind: 'ask_name' }
  /** Bunday ism-familiyali advokat reyestrda yo'q */
  | { kind: 'not_found' }
  /** Shu ism-familiyali bir nechta advokat bor va telefon hech biriga mos emas: ota ismi bilan to'liq yozishi kerak */
  | { kind: 'many'; count: number }
  /** Reyestrda bor, lekin litsenziyasi faol emas. listed — raqami shu yozuvga mos kelgan advokat hozir ro'yxatda: adminlarga xabar beriladi */
  | { kind: 'unlicensed'; listed?: boolean; fullName?: string }
  /** Bu reyestr yozuvi boshqa Telegram hisobiga bog'langan. proven — so'ragan odamning raqami yozuvga mos (egasi o'sha): adminlar tekshiradi */
  | { kind: 'taken'; proven?: { holder: number; fullName: string } }
  /** Reyestr javob bermadi: keyinroq qayta urinish */
  | { kind: 'down' }
  /** Bugungi urinishlar tugadi */
  | { kind: 'limit' }
  /** Admin rad etgan yoki ro'yxatdan chiqargan: hozircha qayta topshirib bo'lmaydi */
  | { kind: 'wait' }
  /** Yaroqsiz ma'lumot: username yo'q yoki matn ismga o'xshamaydi */
  | { kind: 'bad' };

// Tekshiruvning o'zi (verifyByPhone, verifyByName, awaitsName) — ./lawyer-verify.ts: fayl kichik qolsin, nomlar esa shu yerdan ham olinadi
export { awaitsName, verifyByName, verifyByPhone } from './lawyer-verify.js';

/**
 * Advokat ochiq ro'yxatda ko'rinadimi va unga so'rov yuboriladimi. Tasdiqlangan — har doim. Tasdiqlanmagan (eski tartibda qo'shilgan) —
 * faqat ismi odam ismiga o'xshasa: tozalangan ismda kamida bitta 4+ harfli so'z yoki ikkita 2+ harfli so'z bor. «A.C», «Г И», «Бек» yoki «Advokat» kabi ism bilan
 * profil tasdiqlanmaguncha yashirin — fuqaro kim bilan gaplashayotganini bilishi kerak.
 */
export function showable(l: Pick<LawyerDoc, 'name' | 'verified'>): boolean {
  if (l.verified === true) return true;
  const name = publicName(l.name);
  if (name === 'Advokat') return false;
  // Qisqa, lekin to'liq ism-familiya ham odam ismi («Kim Lev», «Li Ira»): kamida ikki harfli ikkita so'z
  return /\p{L}{4,}/u.test(name) || name.split(/[^\p{L}]+/u).filter((w) => w.length >= 2).length >= 2;
}

/**
 * Ro'yxatdagi, lekin reyestr bo'yicha hali tekshiruvdan o'tmagan advokatlar (eski tartibda qo'shilganlar): ularga tasdiqlash so'rovi yuboriladi.
 * Reyestr yozuvi bor (telefon mos kelmagan, admin ko'ryapti) advokat kirmaydi: u o'z qadamini qilib bo'lgan.
 */
export async function unverifiedLawyers(): Promise<LawyerDoc[]> {
  const d = await getDb();
  if (!d) return [];
  const snap = await d.collection('lawyers').where('status', '==', 'approved').limit(300).get();
  return snap.docs.map((x) => x.data() as LawyerDoc).filter((l) => l.verified !== true && !l.reg);
}

/** Tasdiqlash so'rovi yuborildi: skript qayta ishga tushirilsa, shu advokatga ikkinchi marta yozilmaydi */
export async function markNoticed(tgId: number): Promise<void> {
  const d = await getDb();
  if (d) await d.doc(`lawyers/${tgId}`).set({ noticeAt: Date.now() }, { merge: true });
}
