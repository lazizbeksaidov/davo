// Fuqaro so'rovlari (lidlar): fuqaro advokat so'raydi → so'rov navbat bilan 3 ta mos advokatga boradi →
// birinchi qabul qilgan advokat mijoz kontaktini oladi. Bu fayl — ma'lumot qatlami (Firestore: `leads` to'plami).
// Xabar yuborish va to'liq oqim: ./lead-flow.ts. Advokatlar ro'yxati: ./lawyers.ts.
import { randomInt } from 'node:crypto';
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import { asLang, type Lang } from '../domain/lang.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { SUMMARY_MAX } from '../domain/chat.js';
import { maskPII } from '../domain/pii.js';
import { showable, type LawyerDoc } from './lawyers.js';
import { getDb, toshkentDay } from './store.js';

/** Bitta so'rov bir martada nechta advokatga yuboriladi */
export const LEAD_BATCH = 3;
/** Savol matnining eng katta uzunligi (belgi) */
export const LEAD_TEXT_MAX = 700;
/** Bitta advokat bir kunda (Toshkent vaqti) eng ko'pi shuncha so'rov qabul qiladi: bir kishi mijozlar kontaktini yig'ib ololmasin */
export const LEAD_TAKE_DAILY = 5;
/** So'rov ID'si: bot tugmasi (./lead-flow.ts dagi LEAD_CB_RE) ham shu ko'rinishni kutadi */
export const LEAD_ID_RE = /^[a-z0-9]{10}$/;

const DAY_MS = 86_400_000;
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
/** Kabinet ochilganda eng ko'pi shuncha so'rov o'qiladi (har biri — bitta baza o'qishi) va ekranga chiqadi */
const CABINET_MAX = 40;
/** Yangi advokatga kutib turgan so'rovlar: eng yangi shuncha so'rov o'qiladi, shuncha kundan eskisi taklif qilinmaydi, eng ko'pi shunchasi beriladi */
const WAITING_READ = 40;
const WAITING_DAYS = 7;
const WAITING_MAX = 3;

export type LeadStatus = 'open' | 'taken';

export interface Lead {
  /** 10 ta kichik lotin harfi yoki raqam: bot tugmasi (callback_data) uchun qisqa */
  id: string;
  /** Fuqaro (Telegram ID) */
  tgId: number;
  name: string;
  username: string | null;
  /** LAW_AREAS kaliti; aniqlanmagan bo'lsa null */
  area: string | null;
  /** LAW_REGIONS qiymati; fuqaro tanlamagan bo'lsa null */
  region: string | null;
  /** Savol matni: shaxsiy raqamlar yashirilgan (maskPII), ≤ LEAD_TEXT_MAX; bo'sh bo'lishi mumkin */
  text: string;
  /** Fuqaro tili */
  lang: Lang;
  /** Davo suhbatidan tayyorlangan qisqa AI xulosasi (./lead-summary.ts): shaxsiy raqam va kontaktlar yashirilgan, ≤ SUMMARY_MAX. Yo'q bo'lishi mumkin */
  summary?: string;
  createdAt: number;
  status: LeadStatus;
  /** Shu so'rov yuborilgan advokatlar (Telegram ID), yuborilish tartibida */
  sentTo: number[];
  /** Necha marta tarqatilgan (1 — birinchi 3 ta, 2 — keyingi 3 ta ...); 0 — bazaga yozilmagan, hech kimga yuborilmagan */
  rounds: number;
  takenBy?: number;
  takenAt?: number;
}

export interface LeadWant {
  area: string | null;
  region: string | null;
  /** Bu advokatlarga allaqachon yuborilgan — qayta tanlanmaydi */
  exclude: number[];
}

/**
 * Sof funksiya (sinovda bazasiz tekshiriladi): so'rov kimlarga borishini tanlaydi.
 * Faqat ro'yxatdagi va ochiq ro'yxatda ko'rinadigan advokatlar (`showable`): ismi yaroqsiz, hali reyestrdan o'tmagan advokat
 * fuqaroga ko'rinmaydi — so'rov ham olmaydi. Yo'nalish ma'lum bo'lsa — shu yo'nalishdagilar; unday advokat umuman bo'lmasa — qolganlar
 * (so'rov egasiz qolmasin). Tanlangan guruh ichida avval reyestr bo'yicha tasdiqlanganlar (fuqaro tekshirilgan advokatni oladi),
 * keyin shu hududdagilar. Teng bo'lganda navbat: eng uzoq vaqt so'rov olmagan (`lastLeadAt` eng kichik yoki yo'q) oldinda;
 * shunda ham teng bo'lsa — tasodifiy (`rnd`).
 */
export function pickLawyers(lawyers: LawyerDoc[], want: LeadWant, n: number = LEAD_BATCH, rnd: () => number = Math.random): LawyerDoc[] {
  const skip = new Set(want.exclude);
  const free = lawyers.filter((l) => l.status === 'approved' && !skip.has(l.tgId) && showable(l));
  // «Umuman bo'lmasa» — hali tanlash mumkin bo'lganlar ichida: yo'nalishdagi hamma advokat so'rovni olib bo'lgan bo'lsa,
  // admin «yana yuborish»ni bosganda so'rov boshqa yo'nalishdagilarga o'tadi. Yo'nalishda bo'sh advokat bor ekan, boshqalar qo'shilmaydi.
  const sameArea = want.area ? free.filter((l) => l.area === want.area) : [];
  return (sameArea.length ? sameArea : free)
    .map((l) => ({ l, unchecked: l.verified === true ? 0 : 1, far: want.region && l.region === want.region ? 0 : 1, last: l.lastLeadAt || 0, dice: rnd() }))
    .sort((a, b) => a.unchecked - b.unchecked || a.far - b.far || a.last - b.last || a.dice - b.dice)
    .slice(0, Math.max(0, Math.floor(n)) || 0)
    .map((x) => x.l);
}

export interface NewLead {
  tgId: number;
  name: string;
  username: string | null;
  area?: string | null;
  region?: string | null;
  text?: string;
  /** AI xulosasi (bo'lsa); bu yerda yana yashiriladi va kesiladi */
  summary?: string | null;
  lang: Lang;
}

/** `<` `>` (Telegram HTML) va juftsiz surrogat belgilar olib tashlanadi: ikkinchisini baza ham, Telegram ham qabul qilmaydi */
const strip = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[<>]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
/** Belgi bo'yicha kesish: emoji o'rtasidan bo'linib qolmaydi */
const cut = (s: string, max: number) => Array.from(s.trim()).slice(0, max).join('');
const newId = () => Array.from({ length: 10 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('');

// So'rov matni qabul qilinguncha 3 tagacha advokatga boradi: fuqaro matnga yozib qo'ygan telefon, Telegram manzili yoki pochta
// ularga ko'rinmasin. Qabul qilgan advokat Telegram kontaktini baribir oladi — hech narsa yo'qolmaydi.
// Summa va sana telefon deb olinmaydi: «15 000 000», «150000000», «905000000 so'm», «2026-01-10» o'zgarmaydi.
const GAP = '[ \\u00A0().-]{0,3}';
const PHONE_RES = [
  // +998 90 123 45 67, 998901234567; boshqa davlat raqami ham — «+» bilan yozilgan bo'lsa
  new RegExp(`(?<![\\d+])(?:\\+?998(?:${GAP}\\d){9}|\\+(?:${GAP}\\d){10,15}?)(?!\\d)`, 'g'),
  // Kodi ajratib yozilgan 9 raqam: 90 123 45 67, 90-123-45-67, (90) 1234567. Summa bunday guruhlanmaydi
  /(?<!\d)(?:\(\d{2}\)[ -]?|\d{2}[ -])\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)/g,
  // Yaxlit yozilgan 9 raqam — faqat mobil kod bilan boshlansa; oxiri 000 bo'lgan yoki ketidan pul birligi kelgan son — summa
  /(?<!\d)(?:20|33|50|55|77|88|9[01345789])\d{4}(?!000)\d{3}(?!\d|[ \u00A0]?(?:so['ʻʼ’‘`]?m|sum|сум|сўм|uzs|usd|\$|dollar|доллар|rub|руб))/gi,
];
const maskPhones = (s: string) => PHONE_RES.reduce((t, re) => t.replace(re, '[telefon]'), s);
const maskHandles = (s: string) =>
  s
    // Boshidagi shart — tezlik uchun: probelsiz uzun matnda har bir harfdan qayta izlanmaydi
    .replace(/(?<![\w.+%-])[\w.+%-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '[email]')
    .replace(/(?<![A-Za-z0-9-])(?:(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/[\w+\/?=&%-]+|tg:\/\/[^\s<>]+)/gi, '[kontakt]')
    .replace(/@[A-Za-z0-9_]{3,}(?:\.[A-Za-z0-9_]+)*/g, '[kontakt]');
/** Raqamli ma'lumot: pasport, JShShIR, karta va telefon */
const maskNumbers = (s: string) => maskPhones(maskPII(s));

/**
 * Advokatga boradigan har qanday matn (savol, AI xulosasi, xulosa uchun modelga ketadigan suhbat): raqamlar `<` `>` olib tashlanishidan
 * oldin ham, keyin ham yashiriladi; manzillar (@nom, havola, pochta) — keyin. Natija `max` belgigacha kesiladi.
 */
export const cleanText = (s: unknown, max: number) => cut(maskHandles(maskNumbers(strip(maskNumbers(typeof s === 'string' ? s : '')))), max);

/**
 * Kiritilgan ma'lumotdan toza so'rov obyekti — hali bazaga yozilmagan va hech kimga yuborilmagan (`rounds: 0`).
 * Raqamlar `<` `>` olib tashlanishidan oldin ham, keyin ham yashiriladi: belgini raqam orasiga yoki yoniga
 * qo'yib niqobdan o'tib bo'lmaydi (birinchisi "AB1234567>8" ni, ikkinchisi "8600<>1234 5678 9012" ni tutadi).
 * Manzillar (@nom, havola, pochta) faqat keyin: belgi olib tashlangach ular butun holda ko'rinadi.
 */
export function draftLead(input: NewLead, now = Date.now()): Lead {
  const summary = cleanText(input.summary, SUMMARY_MAX);
  return {
    id: newId(),
    tgId: input.tgId,
    name: cut(strip(input.name), 60),
    username: typeof input.username === 'string' && USERNAME_RE.test(input.username) ? input.username : null,
    area: typeof input.area === 'string' && Object.hasOwn(LAW_AREAS, input.area) ? input.area : null,
    region: typeof input.region === 'string' && LAW_REGIONS.includes(input.region) ? input.region : null,
    text: cleanText(input.text, LEAD_TEXT_MAX),
    lang: asLang(input.lang) ?? 'uz',
    // Kalit faqat xulosa bo'lsa qo'shiladi: baza `undefined` qiymatni qabul qilmaydi
    ...(summary ? { summary } : {}),
    createdAt: now,
    status: 'open',
    sentTo: [],
    rounds: 0,
  };
}

/** Tasdiqlangan advokatlar, navbat belgilari bilan. Bitta maydon bo'yicha so'rov: murakkab indeks kerak emas. */
async function approvedLawyers(d: Firestore): Promise<LawyerDoc[]> {
  const snap = await d.collection('lawyers').where('status', '==', 'approved').limit(300).get();
  return snap.docs.map((x) => x.data() as LawyerDoc);
}

/** Fuqaroning so'nggi sutkadagi so'rovi hali ochiq bo'lsa — o'sha so'rov. `read` — oddiy yoki tranzaksiya ichidagi o'qish. */
async function waitingLead(d: Firestore, read: (ref: DocumentReference) => Promise<DocumentSnapshot>, tgId: number, now: number): Promise<Lead | undefined> {
  const last = await read(d.doc(`lawyerRequests/${tgId}`));
  const at = last.get('at') as number | undefined;
  const id = last.get('leadId') as string | undefined;
  // `leadId` yo'q — eski tartibdagi so'rov (faqat adminlarga borgan): yangisiga to'sqinlik qilmaydi
  if (!at || now - at >= DAY_MS || typeof id !== 'string' || !LEAD_ID_RE.test(id)) return undefined;
  const lead = (await read(d.doc(`leads/${id}`))).data() as Lead | undefined;
  return lead?.status === 'open' ? lead : undefined;
}

/**
 * Fuqaroning so'nggi 24 soatdagi hali ochiq so'rovi (bo'lmasa — undefined). Bot va ilova so'rov yozdirishdan oldin shuni tekshiradi:
 * so'rovi bor odam tavsifni bekorga qayta yozmasin. Baza javob bermasa xato chaqiruvchiga chiqadi (getLead kabi).
 */
export async function openLeadOf(tgId: number): Promise<Lead | undefined> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(tgId) || tgId <= 0) return undefined;
  return waitingLead(d, (ref) => ref.get(), tgId, Date.now());
}

/**
 * Yangi so'rov yaratadi va birinchi advokatlarni tanlaydi (ularning navbat belgisi `lastLeadAt` shu yerda yangilanadi).
 * `fresh: false` — shu fuqaroning so'nggi 24 soatdagi ochiq so'rovi bor: yangisi yaratilmaydi, o'sha qaytariladi (`lawyers` bo'sh).
 * Baza ulanmagan bo'lsa ham so'rov obyekti qaytadi (`lawyers` bo'sh, `fresh: true`) — adminlar xabardor bo'lsin.
 */
export async function createLead(input: NewLead): Promise<{ lead: Lead; lawyers: LawyerDoc[]; fresh: boolean }> {
  const now = Date.now();
  const draft = draftLead(input, now);
  const d = await getDb();
  if (!d) return { lead: draft, lawyers: [], fresh: true };
  // Arzon tekshiruv: tugma qayta bosilganda advokatlar ro'yxati (300 tagacha o'qish) bekorga o'qilmaydi
  const waiting = await waitingLead(d, (ref) => ref.get(), draft.tgId, now);
  if (waiting) return { lead: waiting, lawyers: [], fresh: false };
  // Fuqaroning o'zi ro'yxatdagi advokat bo'lsa, o'z so'rovi o'ziga bormaydi
  const picked = pickLawyers(await approvedLawyers(d), { area: draft.area, region: draft.region, exclude: [draft.tgId] });
  const lead: Lead = { ...draft, sentTo: picked.map((l) => l.tgId), rounds: 1 };
  const { FieldValue } = await import('firebase-admin/firestore');
  return d.runTransaction(async (tx) => {
    // Ikki so'rov bir vaqtda kelsa ham bittasi yaratiladi: tekshiruv tranzaksiya ichida takrorlanadi
    const raced = await waitingLead(d, (ref) => tx.get(ref), lead.tgId, now);
    if (raced) return { lead: raced, lawyers: [], fresh: false };
    tx.set(d.doc(`leads/${lead.id}`), lead);
    // Eski hujjat saqlanadi: admin statistikasi so'rov qoldirgan fuqarolarni shu to'plamdan sanaydi
    tx.set(d.doc(`lawyerRequests/${lead.tgId}`), { tgId: lead.tgId, name: lead.name, username: lead.username, area: lead.area, at: now, leadId: lead.id }, { merge: true });
    for (const l of picked) tx.set(d.doc(`lawyers/${l.tgId}`), { lastLeadAt: now, leadsSent: FieldValue.increment(1) }, { merge: true });
    return { lead, lawyers: picked, fresh: true };
  });
}

/** Ochiq so'rovni navbatdagi advokatlarga tarqatadi (admin tugmasi). So'rov yo'q yoki allaqachon qabul qilingan — null. */
export async function dispatchLead(id: string, n: number = LEAD_BATCH): Promise<{ lead: Lead; lawyers: LawyerDoc[] } | null> {
  const d = await getDb();
  if (!d || !LEAD_ID_RE.test(id)) return null;
  const ref = d.doc(`leads/${id}`);
  const seen = (await ref.get()).data() as Lead | undefined;
  if (!seen || seen.status !== 'open') return null;
  const picked = pickLawyers(await approvedLawyers(d), { area: seen.area, region: seen.region, exclude: [...seen.sentTo, seen.tgId] }, n);
  if (!picked.length) return { lead: seen, lawyers: [] };
  const now = Date.now();
  const { FieldValue } = await import('firebase-admin/firestore');
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as Lead | undefined;
    if (!cur || cur.status !== 'open') return null;
    // Tugma ikki marta (yoki ikki admin bir vaqtda) bosildi: so'rov shu orada tarqatilgan — ikkinchi bosish hech kimga yubormaydi
    if ((cur.rounds || 0) !== (seen.rounds || 0)) return { lead: cur, lawyers: [] };
    // Shu orada so'rov yangi qo'shilgan advokatga taklif qilingan bo'lishi mumkin (claimWaiting): u ikkinchi marta olmaydi
    const added = picked.filter((l) => !cur.sentTo.includes(l.tgId));
    if (!added.length) return { lead: cur, lawyers: [] };
    const lead: Lead = { ...cur, sentTo: [...cur.sentTo, ...added.map((l) => l.tgId)], rounds: (cur.rounds || 0) + 1 };
    tx.set(ref, { sentTo: lead.sentTo, rounds: lead.rounds }, { merge: true });
    for (const l of added) tx.set(d.doc(`lawyers/${l.tgId}`), { lastLeadAt: now, leadsSent: FieldValue.increment(1) }, { merge: true });
    return { lead, lawyers: added };
  });
}

/**
 * Yangi ro'yxatga qo'shilgan advokatga kutib turgan so'rovlar: uning yo'nalishidagi (yoki yo'nalishi aniqlanmagan), hali LEAD_BATCH ta
 * advokatga yetmagan, 7 kundan eski bo'lmagan ochiq so'rovlar — eng yangi 3 tasi. Ularsiz bunday so'rov hech kimga qayta taklif
 * qilinmas edi. Har biri alohida tranzaksiyada shu advokatga biriktiriladi; shu orada qabul qilingan yoki to'lgan so'rov o'tkazib yuboriladi.
 * Natija — biriktirilganlar, yangisi oldinda.
 */
export async function claimWaiting(lawyerId: number): Promise<Lead[]> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(lawyerId) || lawyerId <= 0) return [];
  const meRef = d.doc(`lawyers/${lawyerId}`);
  const me = (await meRef.get()).data() as LawyerDoc | undefined;
  // Yashirin profil (ismi yaroqsiz, reyestrdan o'tmagan) so'rov olmaydi — pickLawyers bilan bir xil qoida
  if (me?.status !== 'approved' || !showable(me)) return [];
  const now = Date.now();
  // So'nggi 7 kunning eng yangi so'rovlari, eng ko'pi WAITING_READ ta o'qish; shart ham, tartib ham bitta maydonda — murakkab indeks kerak emas.
  // Ochiqlarini `status` bo'yicha so'rab bo'lmaydi: u tartibsiz (hujjat ID'si bo'yicha) keladi va hech kim olmagan eski so'rovlar
  // to'planib, yangilarini to'sib qo'yadi. Ochiqligi va qolgan shartlar xotirada tekshiriladi.
  const snap = await d.collection('leads').where('createdAt', '>', now - WAITING_DAYS * DAY_MS).orderBy('createdAt', 'desc').limit(WAITING_READ).get();
  /** Hali ochiq, joyi bor, shu advokatga yuborilmagan va uning o'z so'rovi emas */
  const fits = (l: Lead | undefined): l is Lead => !!l && l.status === 'open' && Array.isArray(l.sentTo) && l.sentTo.length < LEAD_BATCH && !l.sentTo.includes(lawyerId) && l.tgId !== lawyerId;
  const seen = snap.docs
    .map((x) => x.data() as Lead)
    .filter((l) => fits(l) && LEAD_ID_RE.test(l.id) && (!l.area || l.area === me.area))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, WAITING_MAX);
  if (!seen.length) return [];
  const { FieldValue } = await import('firebase-admin/firestore');
  const claimed: Lead[] = [];
  for (const { id } of seen) {
    const ref = d.doc(`leads/${id}`);
    try {
      const lead = await d.runTransaction(async (tx) => {
        const cur = (await tx.get(ref)).data() as Lead | undefined;
        if (!fits(cur)) return null;
        const sentTo = [...cur.sentTo, lawyerId];
        tx.set(ref, { sentTo }, { merge: true });
        tx.set(meRef, { lastLeadAt: now, leadsSent: FieldValue.increment(1) }, { merge: true });
        return { ...cur, sentTo };
      });
      if (lead) claimed.push(lead);
    } catch (e) {
      // Bitta so'rov biriktirilmasa, qolganlari to'xtab qolmaydi
      console.error('lead waiting', String(e).slice(0, 160));
    }
  }
  return claimed;
}

/**
 * ok — shu advokat oldi; taken — boshqasi ulgurgan; not_yours — bu so'rov unga yuborilmagan; not_lawyer — tasdiqlangan advokat emas;
 * hidden — ro'yxatda, lekin profili yashirin (ism to'liq emas, reyestrdan o'tmagan): avval tasdiqlashi kerak;
 * gone — so'rov yo'q; limit — advokat bugun LEAD_TAKE_DAILY ta so'rov qabul qilib bo'lgan (so'rov ochiq qoladi)
 */
export type TakeResult = 'ok' | 'taken' | 'not_yours' | 'not_lawyer' | 'hidden' | 'gone' | 'limit';

/** `lead` va `lawyer` faqat `ok` da qaytadi (mijoz kimligi boshqa natijaga qo'shilmaydi); `repeat` — shu advokat oldin qabul qilgan */
export interface TakeOutcome {
  result: TakeResult;
  lead?: Lead;
  lawyer?: LawyerDoc;
  repeat?: boolean;
}

/**
 * Advokat so'rovni qabul qiladi: birinchi bosgan oladi (tranzaksiya). Shu advokat qayta bossa — yana `ok`.
 * Kuniga LEAD_TAKE_DAILY tadan ko'p qabul qilib bo'lmaydi: hisob advokat hujjatida (`takenDay`, `takenCount`) shu tranzaksiyada yuritiladi.
 */
export async function takeLead(id: string, lawyerId: number): Promise<TakeOutcome> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(lawyerId) || lawyerId <= 0) return { result: 'not_lawyer' };
  const lawyerRef = d.doc(`lawyers/${lawyerId}`);
  const leadRef = LEAD_ID_RE.test(id) ? d.doc(`leads/${id}`) : null;
  const { FieldValue } = await import('firebase-admin/firestore');
  return d.runTransaction<TakeOutcome>(async (tx) => {
    const [lawyerSnap, leadSnap] = await Promise.all([tx.get(lawyerRef), leadRef ? tx.get(leadRef) : null]);
    const lawyer = lawyerSnap.data() as LawyerDoc | undefined;
    // Avval advokatligi tekshiriladi: begona odam so'rov bor-yo'qligini ham bila olmaydi. Ro'yxatda yashirin profil (ism to'liq emas,
    // reyestrdan o'tmagan) avval yuborilgan so'rovni ham ololmaydi — fuqaro kim bilan gaplashayotganini bilishi kerak. Unga alohida javob:
    // u advokat, faqat avval tasdiqlashi kerak («advokat emassiz» desa, ilova kabinetni yopib qo'yardi)
    if (lawyer?.status !== 'approved') return { result: 'not_lawyer' };
    if (!showable(lawyer)) return { result: 'hidden' };
    const lead = leadSnap?.data() as Lead | undefined;
    if (!leadRef || !lead) return { result: 'gone' };
    if (!Array.isArray(lead.sentTo) || !lead.sentTo.includes(lawyerId) || lead.tgId === lawyerId) return { result: 'not_yours' };
    if (lead.status === 'taken') return lead.takenBy === lawyerId ? { result: 'ok', lead, lawyer, repeat: true } : { result: 'taken' };
    const takenAt = Date.now();
    // Chegara eng oxirida tekshiriladi: o'zi olgan so'rovni qayta bosish `ok` bo'lib qoladi. To'lgan bo'lsa so'rov o'zgarmaydi — boshqa advokat oladi
    const today = toshkentDay(takenAt);
    const before = lawyer.takenDay === today && typeof lawyer.takenCount === 'number' ? lawyer.takenCount : 0;
    if (before >= LEAD_TAKE_DAILY) return { result: 'limit' };
    tx.set(leadRef, { status: 'taken', takenBy: lawyerId, takenAt }, { merge: true });
    tx.set(lawyerRef, { leadsTaken: FieldValue.increment(1), takenDay: today, takenCount: before + 1 }, { merge: true });
    return { result: 'ok', lead: { ...lead, status: 'taken', takenBy: lawyerId, takenAt }, lawyer };
  });
}

export async function getLead(id: string): Promise<Lead | undefined> {
  const d = await getDb();
  if (!d || !LEAD_ID_RE.test(id)) return undefined;
  return (await d.doc(`leads/${id}`).get()).data() as Lead | undefined;
}

/** Kabinetdagi bitta so'rov. Mijoz kontakti (`client`) faqat shu advokat o'zi qabul qilgan so'rovda bo'ladi. */
export interface CabinetLead {
  id: string;
  area: string | null;
  region: string | null;
  text: string;
  /** AI xulosasi — bo'lsa */
  summary?: string;
  createdAt: number;
  /** new — qabul qilish mumkin; mine — men qabul qilganman; taken — boshqa advokat olgan */
  state: 'new' | 'mine' | 'taken';
  takenAt?: number;
  client?: { name: string; username: string | null; tgId: number };
}

export interface Cabinet {
  profile: {
    name: string;
    username: string;
    area: string;
    region: string;
    /** Adliya vazirligi reyestri bo'yicha tasdiqlangan */
    verified: boolean;
    /** Tasdiqlanmagan va ismi ro'yxatga yaroqsiz: profil ochiq ro'yxatda ko'rinmaydi, so'rov ham kelmaydi (lawyers.ts, showable) */
    hidden: boolean;
    /** Reyestrda topilgan, lekin telefon boshqa: admin qarori kutilyapti */
    review: boolean;
    /** Reyestr ma'lumoti — faqat tasdiqlangan advokatda */
    fullName?: string;
    firm?: string;
    licType?: string;
    since?: string;
  };
  /** received — menga yuborilgan so'rovlar, taken — men qabul qilganlarim (ikkalasi jami); open — quyidagi ro'yxatda hali qabul qilish mumkin bo'lganlar */
  stats: { received: number; taken: number; open: number };
  /** Yangilari tepada, eng ko'pi 40 ta */
  leads: CabinetLead[];
}

/** So'rovning shu advokatga ko'rinadigan qismi: mijoz kimligi faqat so'rovni uning o'zi qabul qilgan bo'lsa qo'shiladi */
export function toCabinetLead(lead: Lead, lawyerId: number): CabinetLead {
  const state = lead.status === 'open' ? 'new' : lead.takenBy === lawyerId ? 'mine' : 'taken';
  return {
    id: lead.id,
    area: lead.area,
    region: lead.region,
    text: lead.text,
    ...(typeof lead.summary === 'string' && lead.summary ? { summary: lead.summary } : {}),
    createdAt: lead.createdAt,
    state,
    ...(state !== 'new' && lead.takenAt ? { takenAt: lead.takenAt } : {}),
    ...(state === 'mine' ? { client: { name: lead.name, username: lead.username, tgId: lead.tgId } } : {}),
  };
}

/**
 * Kabinetdagi profil. Reyestr ma'lumoti (to'liq ism, tuzilma, litsenziya turi, sana) faqat tasdiqlangan advokatda va faqat bor bo'lsa.
 * Telefon, litsenziya raqami, urinishlar soni va reyestr yozuvining o'zi hech qachon chiqmaydi — maydonlar bittalab tanlanadi.
 */
function profileOf(me: LawyerDoc): Cabinet['profile'] {
  const verified = me.verified === true;
  const reg = verified ? me.reg : undefined;
  const extra: Pick<Cabinet['profile'], 'fullName' | 'firm' | 'licType' | 'since'> = {};
  for (const k of ['fullName', 'firm', 'licType', 'since'] as const) {
    const v = reg?.[k];
    if (typeof v === 'string' && v.trim()) extra[k] = v.trim();
  }
  return { name: me.name, username: me.username, area: me.area, region: me.region, verified, hidden: !showable(me), review: !!me.reg && !verified, ...extra };
}

/** Advokat kabineti. Tasdiqlangan advokat bo'lmasa — null. */
export async function cabinetOf(lawyerId: number): Promise<Cabinet | null> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(lawyerId) || lawyerId <= 0) return null;
  const me = (await d.doc(`lawyers/${lawyerId}`).get()).data() as LawyerDoc | undefined;
  if (me?.status !== 'approved') return null;
  // Bitta maydon bo'yicha so'rov (murakkab indeks yo'q): saralash xotirada
  const snap = await d.collection('leads').where('sentTo', 'array-contains', lawyerId).limit(CABINET_MAX).get();
  const mine = snap.docs
    .map((x) => x.data() as Lead)
    .filter((l) => Array.isArray(l.sentTo) && l.sentTo.includes(lawyerId))
    .sort((a, b) => b.createdAt - a.createdAt);
  // Jami sonlar advokat hujjatidagi hisoblagichdan: so'rovlar o'qilgan 40 tadan ko'p bo'lsa ham to'g'ri chiqadi. Hisoblagich yo'q bo'lsa — o'qilganlar sanaladi
  const total = (counter: unknown, read: number) => (typeof counter === 'number' ? counter : read);
  return {
    profile: profileOf(me),
    stats: { received: total(me.leadsSent, mine.length), taken: total(me.leadsTaken, mine.filter((l) => l.takenBy === lawyerId).length), open: mine.filter((l) => l.status === 'open').length },
    leads: mine.map((l) => toCabinetLead(l, lawyerId)),
  };
}
