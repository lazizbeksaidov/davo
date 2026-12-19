// Advokat so'rovi oqimining holati: fuqarodan tavsif kutilayotgani (accounts/<id>.leadDraft) va hisobida saqlangan hududi
// (accounts/<id>.region). Ikkalasi bitta hujjatda turadi — bir o'qishda olinadi. Suhbatning o'zi — ./bot-leads.ts.
import { LAW_AREAS, regionKey } from '../domain/lawyers.js';
import { dbHealthy, getDb } from './store.js';

/** Tavsif shuncha vaqt kutiladi; undan keyin yozilgan matn oddiy savol bo'lib Davoga boradi. Qisqa: odam so'rovni unutib, keyingi savolini advokatlarga yuborib qo'ymasin */
const DRAFT_TTL_MS = 10 * 60_000;
/** Kutilayotgan tavsifni o'qish va o'chirish shuncha kutiladi (bot.ts dagi takror tekshiruvi bilan bir xil muddat) */
const READ_MS = 1_500;
/** Hudud tugmasining o'qish va yozuvi shuncha kutiladi (store.ts dagi hisob yozuvlari muddati bilan bir xil) */
const WRITE_MS = 3_000;
/** `p` ni ko'pi bilan `ms` kutadi; ulgurmasa yoki xato bersa — null (kechikkan xato «ushlanmagan» bo'lib chiqmaydi) */
export function soon<R>(p: Promise<R>, ms = READ_MS): Promise<R | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    p.then(resolve, (e) => (console.error('lead draft', String(e).slice(0, 160)), resolve(null))).finally(() => clearTimeout(timer));
  });
}
/** Baza xatosi suhbatni to'xtatmaydi: xato yoziladi, chaqiruvchi `undefined` oladi */
const attempt = <R>(what: string, run: () => Promise<R>): Promise<R | undefined> =>
  Promise.resolve()
    .then(run)
    .catch((e) => (console.error(`lead ${what}`, String(e).slice(0, 160)), undefined));

/**
 * Hisob hujjatidagi `leadDraft` maydoni: fuqarodan tavsif kutilyapti. Hudud bu yerda nusxalanmaydi: so'rov hisobdagi hudud bilan ketadi
 * (shu hujjatning o'zidan, bir o'qishda). Aks holda ilovada o'zgartirilgan yoki olib tashlangan hudud ochiq yoki eski oynadan qaytib kelardi.
 */
export interface LeadDraft {
  area: string | null;
  at: number;
  /** Hudud savoli berilgan, javob hali yo'q: hudud tugmasi faqat shu holatda savolga javob bo'ladi */
  pick?: true;
  /** Hudud ro'yxati ochilgan tavsif oynasi (xabar raqami): ro'yxatdagi tanlov faqat shu xabardan qabul qilinadi */
  list?: number;
}

/** Hisob hujjatidan bir o'qishda olingan holat: kutilayotgan tavsif (muddati o'tgani ham) va hisobda saqlangan hudud */
export interface Stored {
  draft: LeadDraft | null;
  region: string | null;
}

export const areaKey = (v: unknown): string | null => (typeof v === 'string' && Object.hasOwn(LAW_AREAS, v) ? v : null);

type StoredDraft = Partial<Record<keyof LeadDraft, unknown>> | null | undefined;
const asDraft = (raw: StoredDraft): LeadDraft | null =>
  raw && typeof raw.at === 'number' ? { area: areaKey(raw.area), at: raw.at, ...(raw.pick === true ? { pick: true as const } : {}), ...(typeof raw.list === 'number' ? { list: raw.list } : {}) } : null;
const stored = (snap: { get(field: string): unknown }): Stored => ({ draft: asDraft(snap.get('leadDraft') as StoredDraft), region: regionKey(snap.get('region')) });
/**
 * Hujjatga yoziladigan ko'rinish. `merge` ichki maydonlarni ham qo'shib yozadi: oldingi holatdan qolgan belgi (javobsiz savol, ochiq ro'yxat)
 * o'zi o'chmaydi — shuning uchun hamma maydon har safar aniq qiymat bilan yoziladi
 */
const draftDoc = (draft: LeadDraft) => ({ area: draft.area, at: draft.at, pick: draft.pick === true, list: draft.list ?? null });

/** Muddati o'tmagan holat; `ttl` cheksiz bo'lsa — saqlangan har qanday holat */
export const live = (draft: LeadDraft | null, ttl = DRAFT_TTL_MS): LeadDraft | null => (draft && Date.now() - draft.at < ttl ? draft : null);

/**
 * Tavsif kutilayotganini hisob hujjatiga yozadi. true — saqlandi; false — eslab qolib bo'lmadi (baza ulanmagan yoki yozuvni rad etdi);
 * null — baza WRITE_MS ichida javob bermadi: bepul kvota tugaganda yozuv daqiqalab osilib qoladi, odam esa javobsiz qolardi.
 */
export async function saveDraft(tgId: number, draft: LeadDraft): Promise<boolean | null> {
  const saved = await attempt('draft save', async () => {
    const d = await getDb();
    if (!d) return false;
    const write = d.doc(`accounts/${tgId}`).set({ leadDraft: draftDoc(draft) }, { merge: true }).then(
      () => true,
      (e) => (console.error('lead draft save', String(e).slice(0, 160)), false),
    );
    return soon(write, WRITE_MS);
  });
  return saved === undefined ? false : saved;
}

/** Holatni o'chirmasdan o'qiydi. Muddati o'tgani ham qaytadi: yo'nalishi hali kerak bo'lishi mumkin (muddatni `live` tekshiradi). */
export async function peekState(tgId: number): Promise<Stored | null> {
  // Bu o'qish har bir ovozli xabar oldida turadi: baza hozirgina javob bermagan bo'lsa o'qilmaydi, osilib qolsa READ_MS dan ortiq kutilmaydi
  // (ovoz oddiy savol bo'lib Davoga o'tadi)
  if (!dbHealthy()) return null;
  const snap = await attempt('draft read', async () => {
    const d = await getDb();
    return d ? soon(d.doc(`accounts/${tgId}`).get()) : null;
  });
  return snap ? stored(snap) : null;
}

/**
 * Holatni o'chirmasdan o'qiydi — qisqa muddat bilan: hudud qadami javobni ushlab qolmasin. null — o'qib bo'lmadi (baza ulanmagan,
 * hozirgina javob bermagan yoki READ_MS ichida ulgurmadi): chaqiruvchi hudud haqida hech narsa bilmagandek davom etadi.
 */
export async function readState(tgId: number): Promise<Stored | null> {
  if (!dbHealthy()) return null;
  const snap = await attempt('state read', async () => {
    const d = await getDb();
    return d ? soon(d.doc(`accounts/${tgId}`).get()) : null;
  });
  return snap ? stored(snap) : null;
}

/** Tugma bosilganda holat qanday o'zgaradi: `out` — chaqiruvchiga natija; `draft` — yangi kutish holati; `region` — hisobga yoziladigan hudud */
export interface Change<R> {
  out: R;
  draft?: LeadDraft;
  region?: string;
}

/**
 * Holatni o'qiydi va shu o'qishga qarab o'zgartiradi — bitta tranzaksiyada. Bir vaqtda kelgan ikkinchi bosish yoki tavsif birinchisining
 * natijasini ko'radi: ishlatilgan kutish qayta yoqilmaydi, ikki tanlov ikki xil hudud bilan ikkita oyna ochmaydi. Hudud va kutish bitta
 * yozuvda: ikkalasi birga saqlanadi yoki hech biri. `plan` qayta chaqirilishi mumkin — u faqat hisoblaydi, hech narsa yubormaydi.
 * null — baza ulanmagan, hozirgina javob bermagan, rad etgan yoki hisob yozuvi muddatida tasdiqlanmagan: chaqiruvchi «saqlandi» demaydi.
 */
export async function changeState<R>(tgId: number, plan: (s: Stored) => Change<R>): Promise<{ out: R } | null> {
  if (!dbHealthy()) return null;
  const done = await attempt('state change', async () => {
    const d = await getDb();
    if (!d) return null;
    const ref = d.doc(`accounts/${tgId}`);
    const run = d.runTransaction(async (tx) => {
      const c = plan(stored(await tx.get(ref)));
      if (c.draft || c.region) tx.set(ref, { ...(c.draft ? { leadDraft: draftDoc(c.draft) } : {}), ...(c.region ? { region: c.region } : {}) }, { merge: true });
      return { out: c.out };
    });
    return soon(run, WRITE_MS);
  });
  return done ?? null;
}

/** Kutilayotgan tavsifni o'qiydi va o'chiradi; hisobdagi hudud ham shu o'qishning o'zidan olinadi. null — o'qib bo'lmadi. */
export async function takeStored(tgId: number): Promise<Stored | null> {
  // Bu o'qish har bir matnli xabar oldida turadi: baza hozirgina javob bermagan bo'lsa o'qilmaydi, osilib qolsa — READ_MS dan ortiq
  // kutilmaydi (xabar oddiy savol bo'lib Davoga o'tadi, kutilayotgan tavsif esa keyingi xabarga qoladi)
  if (!dbHealthy()) return null;
  const got = await attempt('draft read', async () => {
    const d = await getDb();
    if (!d) return null;
    const ref = d.doc(`accounts/${tgId}`);
    const snap = await soon(ref.get());
    // O'chirish xato bersa yoki kechiksa ham o'qilgan holat ishlatiladi: fuqaro yozgan tavsif yo'qolmasin
    if (snap?.get('leadDraft')) await soon(ref.set({ leadDraft: null }, { merge: true }));
    return snap ? stored(snap) : null;
  });
  return got ?? null;
}

/** Ishlatilgan kutish va so'rov ketadigan hudud — hisobdagisi, shu o'qishning o'zidan (yuborishda hisob qayta o'qilmaydi) */
export type Taken = LeadDraft & { region: string | null };

/** Kutilayotgan tavsifni o'qiydi va o'chiradi (bir marta ishlatiladi). Yo'q yoki muddati (10 daqiqa) o'tgan bo'lsa — null. */
export async function takeDraft(tgId: number, ttl = DRAFT_TTL_MS): Promise<Taken | null> {
  const s = await takeStored(tgId);
  const draft = live(s?.draft ?? null, ttl);
  return draft && { ...draft, region: s!.region };
}
