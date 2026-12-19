// Fuqaro so'rovlari (lidlar): fuqaro advokat so'raydi → so'rov navbat bilan 3 ta mos advokatga boradi →
// birinchi qabul qilgan advokat mijoz kontaktini oladi. Bu fayl — ma'lumot qatlami (Firestore: `leads` to'plami).
// Xabar yuborish va to'liq oqim: ./lead-flow.ts. Advokatlar ro'yxati: ./lawyers.ts.
import { randomInt } from 'node:crypto';
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import { asLang, type Lang } from '../domain/lang.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { maskPII } from '../domain/pii.js';
import type { LawyerDoc } from './lawyers.js';
import { getDb } from './store.js';

/** Bitta so'rov bir martada nechta advokatga yuboriladi */
export const LEAD_BATCH = 3;
/** Savol matnining eng katta uzunligi (belgi) */
export const LEAD_TEXT_MAX = 700;
/** So'rov ID'si: bot tugmasi (./lead-flow.ts dagi LEAD_CB_RE) ham shu ko'rinishni kutadi */
export const LEAD_ID_RE = /^[a-z0-9]{10}$/;

const DAY_MS = 86_400_000;
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
/** Kabinet ochilganda o'qiladigan so'rovlar (har biri — bitta baza o'qishi) va ekranga chiqadiganlari */
const CABINET_READ = 60;
const CABINET_SHOW = 40;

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
 * Faqat tasdiqlangan advokatlar. Yo'nalish ma'lum bo'lsa — shu yo'nalishdagilar; unday advokat umuman bo'lmasa — qolganlar
 * (so'rov egasiz qolmasin). Ular ichida avval shu hududdagilar. Teng bo'lganda navbat: eng uzoq vaqt so'rov olmagan
 * (`lastLeadAt` eng kichik yoki yo'q) oldinda; shunda ham teng bo'lsa — tasodifiy (`rnd`).
 */
export function pickLawyers(lawyers: LawyerDoc[], want: LeadWant, n: number = LEAD_BATCH, rnd: () => number = Math.random): LawyerDoc[] {
  const skip = new Set(want.exclude);
  const free = lawyers.filter((l) => l.status === 'approved' && !skip.has(l.tgId));
  // «Umuman bo'lmasa» — hali tanlash mumkin bo'lganlar ichida: yo'nalishdagi hamma advokat so'rovni olib bo'lgan bo'lsa,
  // admin «yana yuborish»ni bosganda so'rov boshqa yo'nalishdagilarga o'tadi. Yo'nalishda bo'sh advokat bor ekan, boshqalar qo'shilmaydi.
  const sameArea = want.area ? free.filter((l) => l.area === want.area) : [];
  return (sameArea.length ? sameArea : free)
    .map((l) => ({ l, far: want.region && l.region === want.region ? 0 : 1, last: l.lastLeadAt || 0, dice: rnd() }))
    .sort((a, b) => a.far - b.far || a.last - b.last || a.dice - b.dice)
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
  lang: Lang;
}

/** `<` `>` (Telegram HTML) va juftsiz surrogat belgilar olib tashlanadi: ikkinchisini baza ham, Telegram ham qabul qilmaydi */
const strip = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[<>]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
/** Belgi bo'yicha kesish: emoji o'rtasidan bo'linib qolmaydi */
const cut = (s: string, max: number) => Array.from(s.trim()).slice(0, max).join('');
const newId = () => Array.from({ length: 10 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('');

/**
 * Kiritilgan ma'lumotdan toza so'rov obyekti — hali bazaga yozilmagan va hech kimga yuborilmagan (`rounds: 0`).
 * Shaxsiy raqamlar `<` `>` olib tashlanishidan oldin ham, keyin ham yashiriladi: belgini raqam orasiga yoki yoniga
 * qo'yib niqobdan o'tib bo'lmaydi (birinchisi "AB1234567>8" ni, ikkinchisi "8600<>1234 5678 9012" ni tutadi).
 */
export function draftLead(input: NewLead, now = Date.now()): Lead {
  return {
    id: newId(),
    tgId: input.tgId,
    name: cut(strip(input.name), 60),
    username: typeof input.username === 'string' && USERNAME_RE.test(input.username) ? input.username : null,
    area: typeof input.area === 'string' && Object.hasOwn(LAW_AREAS, input.area) ? input.area : null,
    region: typeof input.region === 'string' && LAW_REGIONS.includes(input.region) ? input.region : null,
    text: cut(maskPII(strip(maskPII(typeof input.text === 'string' ? input.text : ''))), LEAD_TEXT_MAX),
    lang: asLang(input.lang) ?? 'uz',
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
async function openLeadOf(d: Firestore, read: (ref: DocumentReference) => Promise<DocumentSnapshot>, tgId: number, now: number): Promise<Lead | undefined> {
  const last = await read(d.doc(`lawyerRequests/${tgId}`));
  const at = last.get('at') as number | undefined;
  const id = last.get('leadId') as string | undefined;
  // `leadId` yo'q — eski tartibdagi so'rov (faqat adminlarga borgan): yangisiga to'sqinlik qilmaydi
  if (!at || now - at >= DAY_MS || typeof id !== 'string' || !LEAD_ID_RE.test(id)) return undefined;
  const lead = (await read(d.doc(`leads/${id}`))).data() as Lead | undefined;
  return lead?.status === 'open' ? lead : undefined;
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
  const waiting = await openLeadOf(d, (ref) => ref.get(), draft.tgId, now);
  if (waiting) return { lead: waiting, lawyers: [], fresh: false };
  // Fuqaroning o'zi ro'yxatdagi advokat bo'lsa, o'z so'rovi o'ziga bormaydi
  const picked = pickLawyers(await approvedLawyers(d), { area: draft.area, region: draft.region, exclude: [draft.tgId] });
  const lead: Lead = { ...draft, sentTo: picked.map((l) => l.tgId), rounds: 1 };
  const { FieldValue } = await import('firebase-admin/firestore');
  return d.runTransaction(async (tx) => {
    // Ikki so'rov bir vaqtda kelsa ham bittasi yaratiladi: tekshiruv tranzaksiya ichida takrorlanadi
    const raced = await openLeadOf(d, (ref) => tx.get(ref), lead.tgId, now);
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
    const lead: Lead = { ...cur, sentTo: [...cur.sentTo, ...picked.map((l) => l.tgId)], rounds: (cur.rounds || 0) + 1 };
    tx.set(ref, { sentTo: lead.sentTo, rounds: lead.rounds }, { merge: true });
    for (const l of picked) tx.set(d.doc(`lawyers/${l.tgId}`), { lastLeadAt: now, leadsSent: FieldValue.increment(1) }, { merge: true });
    return { lead, lawyers: picked };
  });
}

/** ok — shu advokat oldi; taken — boshqasi ulgurgan; not_yours — bu so'rov unga yuborilmagan; not_lawyer — tasdiqlangan advokat emas; gone — so'rov yo'q */
export type TakeResult = 'ok' | 'taken' | 'not_yours' | 'not_lawyer' | 'gone';

/** `lead` va `lawyer` faqat `ok` da qaytadi (mijoz kimligi boshqa natijaga qo'shilmaydi); `repeat` — shu advokat oldin qabul qilgan */
export interface TakeOutcome {
  result: TakeResult;
  lead?: Lead;
  lawyer?: LawyerDoc;
  repeat?: boolean;
}

/** Advokat so'rovni qabul qiladi: birinchi bosgan oladi (tranzaksiya). Shu advokat qayta bossa — yana `ok`. */
export async function takeLead(id: string, lawyerId: number): Promise<TakeOutcome> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(lawyerId) || lawyerId <= 0) return { result: 'not_lawyer' };
  const lawyerRef = d.doc(`lawyers/${lawyerId}`);
  const leadRef = LEAD_ID_RE.test(id) ? d.doc(`leads/${id}`) : null;
  const { FieldValue } = await import('firebase-admin/firestore');
  return d.runTransaction<TakeOutcome>(async (tx) => {
    const [lawyerSnap, leadSnap] = await Promise.all([tx.get(lawyerRef), leadRef ? tx.get(leadRef) : null]);
    const lawyer = lawyerSnap.data() as LawyerDoc | undefined;
    // Avval advokatligi tekshiriladi: begona odam so'rov bor-yo'qligini ham bila olmaydi
    if (lawyer?.status !== 'approved') return { result: 'not_lawyer' };
    const lead = leadSnap?.data() as Lead | undefined;
    if (!leadRef || !lead) return { result: 'gone' };
    if (!Array.isArray(lead.sentTo) || !lead.sentTo.includes(lawyerId) || lead.tgId === lawyerId) return { result: 'not_yours' };
    if (lead.status === 'taken') return lead.takenBy === lawyerId ? { result: 'ok', lead, lawyer, repeat: true } : { result: 'taken' };
    const takenAt = Date.now();
    tx.set(leadRef, { status: 'taken', takenBy: lawyerId, takenAt }, { merge: true });
    tx.set(lawyerRef, { leadsTaken: FieldValue.increment(1) }, { merge: true });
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
  createdAt: number;
  /** new — qabul qilish mumkin; mine — men qabul qilganman; taken — boshqa advokat olgan */
  state: 'new' | 'mine' | 'taken';
  takenAt?: number;
  client?: { name: string; username: string | null; tgId: number };
}

export interface Cabinet {
  profile: { name: string; username: string; area: string; region: string };
  /** received — menga yuborilgan so'rovlar; taken — men qabul qilganlarim; open — hali qabul qilish mumkin bo'lganlar */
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
    createdAt: lead.createdAt,
    state,
    ...(state !== 'new' && lead.takenAt ? { takenAt: lead.takenAt } : {}),
    ...(state === 'mine' ? { client: { name: lead.name, username: lead.username, tgId: lead.tgId } } : {}),
  };
}

/** Advokat kabineti. Tasdiqlangan advokat bo'lmasa — null. */
export async function cabinetOf(lawyerId: number): Promise<Cabinet | null> {
  const d = await getDb();
  if (!d || !Number.isSafeInteger(lawyerId) || lawyerId <= 0) return null;
  const me = (await d.doc(`lawyers/${lawyerId}`).get()).data() as LawyerDoc | undefined;
  if (me?.status !== 'approved') return null;
  // Bitta maydon bo'yicha so'rov (murakkab indeks yo'q): saralash va sanash xotirada
  const snap = await d.collection('leads').where('sentTo', 'array-contains', lawyerId).limit(CABINET_READ).get();
  const mine = snap.docs
    .map((x) => x.data() as Lead)
    .filter((l) => Array.isArray(l.sentTo) && l.sentTo.includes(lawyerId))
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    profile: { name: me.name, username: me.username, area: me.area, region: me.region },
    stats: { received: mine.length, taken: mine.filter((l) => l.takenBy === lawyerId).length, open: mine.filter((l) => l.status === 'open').length },
    leads: mine.slice(0, CABINET_SHOW).map((l) => toCabinetLead(l, lawyerId)),
  };
}
