// Firestore bilan ishlash (firebase-admin). FIREBASE_SERVICE_ACCOUNT (JSON) bo'lmasa — hamma funksiya jim o'tadi.
// Saqlanadigan narsa minimal: anonim foydalanuvchi ID, hodisa turi, vosita nomi. Matn, ism, raqamlar saqlanmaydi.
import type { Firestore } from 'firebase-admin/firestore';
import { regionKey } from '../domain/lawyers.js';
import { tg } from './telegram.js';

let db: Firestore | null | undefined;

export async function getDb(): Promise<Firestore | null> {
  if (db !== undefined) return db;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return (db = null);
  try {
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(raw)) });
    db = getFirestore(app);
  } catch (e) {
    console.error('firestore init failed', String(e).slice(0, 200));
    db = null;
  }
  return db;
}

export const storeEnabled = async () => !!(await getDb());

// ---------- muddat va uzgich ----------
// Bepul rejadagi kunlik kvota tugasa yoki baza javob bermasa, SDK bitta yozuvni 10 daqiqagacha qayta urinadi, so'rov esa
// 60 soniyada o'ldiriladi — sayt ham, bot ham osilib qoladi. Shuning uchun javob oldida turgan har bir murojaat muddat bilan
// o'raladi. Muddat o'tsa yoki baza «kvota tugadi / ishlamayapti» desa, 30 soniya bazaga umuman bormaymiz (chaqiruvchi darhol
// zaxira yo'ldan ketadi: xotiradagi hisob, yozilmagan hodisa), keyin bitta so'rov bilan qayta sinab ko'ramiz.
// To'lov va advokat tranzaksiyalari bu yerdan o'tmaydi: ular getDb() bilan o'zi ishlaydi — yozuv jim tashlab yuborilmasligi kerak.

/** Javob kutish muddati (ms): hisoblagich va hodisalar — 1,5 s; hisob (akkaunt) yozuvlari — 3 s */
export const DB_DEADLINE = { counter: 1500, account: 3000 } as const;
const BREAK_MS = 30_000;
// Yangi ishga tushgan server birinchi murojaatda SDK'ni yuklaydi, kalit oladi va ulanadi: bu sog' bazada ham 1–2,5 soniya.
// Unga 1,5 soniya berilsa, har yangi serverning birinchi so'rovi «baza yo'q» deb o'tardi (parol bilan admin kirishi rad etilardi,
// birinchi hodisa yo'qolardi). Shuning uchun baza hali bir marta ham javob bermagan serverda birinchi urinish uzunroq kutadi.
const COLD_MS = 4000;
/** Kechikkan javob shu vaqt ichida kelsa — baza sog': bitta sekin murojaat 30 soniyalik statistikani yo'qotmasin */
const LATE_OK_MS = 6000;

let openUntil = 0; // shu vaqtgacha bazaga bormaymiz
let softUntil = 0; // shu vaqtgacha «server hali isinmoqda» deb hisoblaymiz: dbHealthy() yolg'on xabar bermasin
let tripped = false; // oxirgi murojaat javobsiz qolgan: tanaffusdan keyingi birinchi so'rov — sinov
let episode = 0; // aniq uzilishda ortadi: undan oldingi so'rovning kechikkan javobi uzgichni yopib qo'ymasin
let warm = false; // shu server bazadan kamida bir marta javob olgan
let hangingSince = 0; // tasdiqlangan kechikishlar shu paytdan beri uzilmasdan davom etyapti (0 — baza oxirgi marta javob bergan)
/** Baza o'zi rad etmasa (faqat kechiksa), egasiga xabar shuncha vaqt uzluksiz kechikishdan keyin boradi: bitta sekin daqiqa — xabar emas */
const HANG_ALERT_MS = 3 * 60_000;

/**
 * Baza yaqinda javob berdimi. false — oxirgi murojaat javobsiz qoldi yoki kvota tugagan: taxminan 30 soniya bazaga bormaymiz.
 * Baza umuman ulanmagan bo'lsa (xotira rejimi) ham true: «ishlamayapti» emas, «yo'q» — buni getDb() aytadi.
 */
export const dbHealthy = (): boolean => {
  const now = Date.now();
  return now >= openUntil || now < softUntil;
};

/** gRPC: 4 — muddat o'tdi, 8 — kvota tugadi, 14 — xizmat ishlamayapti. Qolgan xatolar (masalan, «allaqachon bor») — baza sog' degani. */
const isOutage = (e: unknown): boolean => {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === 4 || code === 8 || code === 14) return true;
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|quota exceeded/i.test(String((e as { message?: unknown } | null)?.message ?? e));
};

function closeBreaker() {
  openUntil = 0;
  softUntil = 0;
  tripped = false;
  warm = true;
  hangingSince = 0;
}

const DB_ALERT =
  "⚠️ <b>Baza (Firestore) javob bermayapti</b>\n" +
  "Baza so'rovlarni rad etyapti yoki bir necha daqiqadan beri javobsiz. Holatini ko'ring: console.cloud.google.com → davo-uz → Firestore " +
  "(Usage va xatolar) hamda status.cloud.google.com.\n\n" +
  "Davo javob berishda davom etyapti: limitlar shu server xotirasida sanalyapti. Statistika va yangi hisoblar yozilmayapti; " +
  "to'lov, advokat so'rovlari va jonli suhbat ishlamasligi mumkin.";

/**
 * Uzgichni ochadi. `soft` — yangi server birinchi murojaatda kechikdi: bazaga bormaymiz, lekin shu vaqtgacha uni «ishlamayapti» demaymiz.
 * `confirmed` — uzilish aniq (baza o'zi rad etdi yoki tanaffusdan keyingi sinov ham javobsiz qoldi).
 * Egasiga xabar: baza o'zi rad etganda (`refused`) darhol; faqat kechikayotgan bo'lsa — kechikish HANG_ALERT_MS uzluksiz davom etsa.
 */
function openBreaker(why: string, soft: number, confirmed: boolean, refused = false): number {
  const now = Date.now();
  if (!tripped || confirmed) console.error(`firestore: ${BREAK_MS / 1000} soniya bazasiz —`, why);
  tripped = true;
  openUntil = now + BREAK_MS;
  softUntil = confirmed ? 0 : Math.max(softUntil, soft);
  if (confirmed) {
    episode++;
    if (!hangingSince) hangingSince = now;
    // kutilmaydi: ogohlantirish javobni kechiktirmasin
    if (refused || now - hangingSince >= HANG_ALERT_MS) void alertAdmins('firestore', DB_ALERT, now);
  }
  return episode;
}

type Got<T> = { ok: true; value: T } | { ok: false };
const LATE = Symbol('late');

/**
 * Bazaga murojaatni muddat bilan bajaradi. `ok: false` — baza yo'q, tanaffusda yoki muddatida javob bermadi (chaqiruvchi zaxira yo'ldan ketadi).
 * Bazaning mantiqiy xatosi (kvota va uzilishdan boshqa hammasi) avvalgidek tashlanadi.
 */
function guarded<T>(what: string, ms: number, run: (d: Firestore) => Promise<T>): Promise<Got<T>> {
  const p = guard(what, ms, run);
  keepAlive(p);
  return p;
}

/**
 * Javob yuborilgach Vercel funksiyani muzlatadi: kutilmagan yozuv (statistika) yarim yo'lda qolib, server uyg'onganda muddati «o'tgan» bo'lardi —
 * hodisa yo'qolar, uzgich esa sog' bazani 30 soniyaga yopardi. waitUntil funksiyani shu yozuv tugaguncha uyg'oq ushlaydi, javobni kechiktirmaydi.
 * Vercel'dan tashqarida (sinov, mahalliy server) kontekst yo'q — hech narsa qilmaydi.
 */
function keepAlive(p: Promise<unknown>): void {
  const holder = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for('@vercel/request-context')];
  try {
    holder?.get?.()?.waitUntil?.(p.catch(() => {}));
  } catch {
    // Yordamchi qadam: ishlamasa ham yozuvning o'zi davom etadi
  }
}

/** Taymer belgilangan vaqtdan shuncha kech ishlasa — baza emas, serverning o'zi muzlatilgan edi */
const FROZEN_MS = 1000;

async function guard<T>(what: string, ms: number, run: (d: Firestore) => Promise<T>): Promise<Got<T>> {
  const d = await getDb();
  if (!d) return { ok: false };
  const started = Date.now();
  if (started < openUntil) return { ok: false };
  // Tanaffus tugadi: bitta so'rov sinab ko'radi; u javob olguncha qolganlari bazani kutmaydi
  const probe = tripped;
  if (probe) openUntil = started + ms + 500;
  const wait = warm || tripped ? ms : Math.max(ms, COLD_MS);
  const op = Promise.resolve().then(() => run(d));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => {
    timer = setTimeout(() => resolve(LATE), wait);
  });
  try {
    const out = await Promise.race([op, late]);
    if (out !== LATE) {
      closeBreaker();
      return { ok: true, value: out as T };
    }
  } catch (e) {
    if (!isOutage(e)) {
      closeBreaker(); // baza javob berdi: xato mantiqiy, uni chaqiruvchi hal qiladi
      throw e;
    }
    openBreaker(`${what}: ${String(e).slice(0, 120)}`, 0, true, true);
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
  // Server orada muzlatilgan (taymer ancha kech ishladi): bu bazaning aybi emas — uzgich ochilmaydi, yozuv orqada tugaydi
  if (Date.now() - started > wait + FROZEN_MS) {
    if (probe) openUntil = 0;
    return { ok: false };
  }
  // Muddat o'tdi. So'rov orqada davom etadi (SDK'ni to'xtatib bo'lmaydi); tez orada javob kelsa — baza sog', uzgich yopiladi.
  const mine = openBreaker(`${what}: ${wait} ms ichida javob yo'q`, warm ? 0 : started + LATE_OK_MS, probe);
  op.then(
    () => {
      if (episode === mine && Date.now() - started <= LATE_OK_MS) closeBreaker();
    },
    () => {},
  );
  return { ok: false };
}

/** Sinovlar uchun: uzgich va ogohlantirishlar holatini boshiga qaytaradi (`warmed` — server allaqachon bazadan javob olgandek) */
export const resetDbGuard = (warmed = false) => {
  openUntil = 0;
  softUntil = 0;
  tripped = false;
  episode = 0;
  warm = warmed;
  hangingSince = 0;
  alerted.clear();
};

// ---------- adminlarga ogohlantirish ----------

const ALERT_EVERY_MS = 30 * 60_000;
const alerted = new Map<string, number>();

/** Ogohlantirish oladiganlar: muhitdagi adminlar (ADMIN_TG_ID) va bazadagi ro'yxat; baza javob bermasa — faqat muhitdagilar */
async function adminChats(): Promise<number[]> {
  const fromEnv = (process.env.ADMIN_TG_ID || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  const d = await getDb();
  if (!d) return fromEnv;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = d
    .doc('config/admin')
    .get()
    .then(
      (s) => ((s.get('tgIds') as unknown[] | undefined) ?? []).filter((n): n is number => Number.isSafeInteger(n)),
      () => [] as number[],
    );
  const stored = await Promise.race([read, new Promise<number[]>((resolve) => (timer = setTimeout(() => resolve([]), 1500)))]);
  clearTimeout(timer);
  return [...new Set([...fromEnv, ...stored])];
}

/**
 * Adminlarga botda ogohlantirish: xizmat jim to'xtab qolmasin, egasi buni namoyish paytida emas, darhol bilsin.
 * Bitta kalit bo'yicha shu serverdan 30 daqiqada bir marta. Hech qachon xato tashlamaydi va 3 soniyadan uzoq kutmaydi.
 */
export async function alertAdmins(key: string, html: string, now = Date.now()): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!process.env.TELEGRAM_BOT_TOKEN) return;
    if (now - (alerted.get(key) ?? -ALERT_EVERY_MS) < ALERT_EVERY_MS) return;
    if (alerted.size > 200) alerted.clear();
    alerted.set(key, now);
    await Promise.race([
      (async () => {
        for (const id of await adminChats()) await tg('sendMessage', { chat_id: id, text: html, parse_mode: 'HTML', disable_web_page_preview: true }).catch(() => {});
      })(),
      new Promise((resolve) => (timer = setTimeout(resolve, 3000))),
    ]);
  } catch (e) {
    console.error('admin alert', String(e).slice(0, 120));
  } finally {
    clearTimeout(timer);
  }
}

// ---------- hodisalar va foydalanuvchilar ----------

export const EVENT_TYPES = ['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request', 'agent_request', 'agent_fallback', 'rate_limited', 'signup', 'login', 'doc_telegram', 'bot_start', 'stt_fail', 'live_start', 'live_limit', 'sub_interest', 'payment', 'bot_text', 'bot_voice', 'guide', 'guide_fail', 'onboard', 'analyze', 'analyze_fail', 'lawyer_lead', 'referral', 'lab'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const day = (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10); // Toshkent vaqti
export const toshkentDay = day;

const UID_RE = /^[a-z0-9-]{8,64}$/i;

/**
 * Hodisani kunlik hisoblagichga qo'shadi (bitta yozuv). Statistika javobni to'xtatmaydi: baza javob bermasa hodisa
 * tashlab yuboriladi, xato tashlanmaydi. `ms` — kutish muddati (hech kim javob kutmaydigan joyda uzunroq berish mumkin).
 * Brauzer ID'si bilan kelgan tashrif — recordVisit: yangi va faol foydalanuvchilar ham shu yerda sanaladi.
 */
/**
 * Kunlik hisoblagich bo'laklari. Bitta hujjatga Firestore soniyasiga taxminan bitta yozuvni ko'taradi: zalda ko'p odam bir vaqtda kirsa
 * hamma hodisa bitta `daily/<kun>` hujjatiga navbatga tushib kechikardi (uzgich ochilib, statistika yo'qolardi). Shuning uchun hodisa, tashrif
 * va kirish hisoblari tasodifiy bo'lakka yoziladi (`daily/<kun>/shards/<0..7>`), readStats ularni asosiy hujjat bilan qo'shib o'qiydi.
 * Ovoz soniyalari va to'lov tushumi asosiy hujjatda qoladi: ular tranzaksiyada aniq chegara bilan tekshiriladi.
 */
export const DAY_SHARDS = 8;
const dayShard = (d: Firestore, dt: string) => d.doc(`daily/${dt}/shards/${Math.floor(Math.random() * DAY_SHARDS)}`);

type Counts = { [k: string]: number | string | Counts };
/** Ichma-ich hisoblarni qo'shadi (sonlar yig'iladi, matn — masalan `date` — tegilmaydi) */
function addCounts(into: Counts, from: Counts): Counts {
  for (const [k, v] of Object.entries(from)) {
    if (typeof v === 'number') into[k] = (typeof into[k] === 'number' ? (into[k] as number) : 0) + v;
    else if (v && typeof v === 'object') into[k] = addCounts(into[k] && typeof into[k] === 'object' ? (into[k] as Counts) : {}, v);
  }
  return into;
}

export async function recordEvent(type: EventType, opts: { uid?: string; detail?: string } = {}, ms: number = DB_DEADLINE.counter): Promise<void> {
  if (process.env.DAVO_NO_STATS) return; // mahalliy sinovlar haqiqiy statistikani buzmasin
  if (type === 'visit' && opts.uid && UID_RE.test(opts.uid)) return recordVisit(opts.uid);
  try {
    await guarded('event', ms, async (d) => {
      const { FieldValue } = await import('firebase-admin/firestore');
      const today = day();
      // set(..., {merge}) ichida nuqtali kalit oddiy nom bo'lib qoladi, shuning uchun ichma-ich obyekt ishlatiladi
      const inc: Record<string, unknown> = { date: today, events: { [type]: FieldValue.increment(1) } };
      if (opts.detail) inc.details = { [type]: { [opts.detail.replace(/[^a-z0-9_]/gi, '_').slice(0, 40)]: FieldValue.increment(1) } };
      await dayShard(d, today).set(inc, { merge: true });
    });
  } catch (e) {
    console.error('event', type, String(e).slice(0, 160));
  }
}

/**
 * Tashrif: brauzer ID'si birinchi marta ko'rilsa — yangi foydalanuvchi, shu kuni birinchi marta ko'rilsa — kunning faol foydalanuvchisi.
 * Bitta o'qish va ko'pi bilan ikkita yozuv (oldin beshta edi): bepul rejadagi kunlik 20 ming yozuv soxta tashriflar bilan tugab qolmasin.
 * Faollar endi kun hujjatidagi `activeUsers` hisoblagichida; eski kunlardagi `active` to'plami readStats ichida qo'shib o'qiladi.
 */
export async function recordVisit(uid: string): Promise<void> {
  if (process.env.DAVO_NO_STATS) return;
  if (!UID_RE.test(uid)) return recordEvent('visit');
  try {
    // Muddat uzunroq (hisob yozuvi kabi): bu so'rovni hech kim kutmaydi (sendBeacon), yangi serverda esa birinchi yozuv 1–2 soniya oladi
    await guarded('visit', DB_DEADLINE.account, async (d) => {
      const { FieldValue } = await import('firebase-admin/firestore');
      const ref = d.doc(`users/${uid}`);
      await d.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const now = Date.now();
        const today = day(now);
        const isNew = !snap.exists || !snap.get('firstSeen');
        const firstToday = isNew || snap.get('lastDay') !== today;
        // Shu kuni qayta kirgan brauzer uchun foydalanuvchi hujjati qayta yozilmaydi: faqat tashrif sanaladi (bitta yozuv)
        if (firstToday) tx.set(ref, { lastSeen: now, lastDay: today, events: FieldValue.increment(1), ...(isNew ? { firstSeen: now, firstDay: today } : {}) }, { merge: true });
        tx.set(
          dayShard(d, today),
          { date: today, events: { visit: FieldValue.increment(1) }, ...(isNew ? { newUsers: FieldValue.increment(1) } : {}), ...(firstToday ? { activeUsers: FieldValue.increment(1) } : {}) },
          { merge: true },
        );
      });
    });
  } catch (e) {
    console.error('visit', String(e).slice(0, 160));
  }
}

export type AccountSource = 'widget' | 'miniapp' | 'bot';

/**
 * Telegram orqali ro'yxatdan o'tgan foydalanuvchi. Faqat ism, username va vaqtlar saqlanadi.
 * Baza 3 soniyada javob bermasa kirish to'xtab qolmaydi: hisob yozilmaydi (`stored: false`), keyingi kirishda yoziladi.
 * `stored` — chaqiruvchi «yozildi» va «yozilmadi»ni ajrata olishi uchun: taklif (referral) faqat yozilgan hisob uchun sanaladi.
 * `region` — hisobda saqlangan hudud (bo'lsa): shu tranzaksiya o'qigan hujjatdan olinadi — kirish javobi uchun hisob alohida o'qilmaydi.
 */
export async function upsertAccount(u: { id: number; first_name?: string; last_name?: string; username?: string }, source: AccountSource, uid?: string): Promise<{ isNew: boolean; stored: boolean; region?: string }> {
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 80);
  const r = await guarded('account', DB_DEADLINE.account, async (d) => {
    const { FieldValue } = await import('firebase-admin/firestore');
    const ref = d.doc(`accounts/${u.id}`);
    return d.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const isNew = !snap.exists;
      // Hisob boshqa yozuv bilan (faollik hisoblagichi, toifa) yaratilib qolgan bo'lsa ham birinchi kirish vaqti va joyi yoziladi
      const blank = !isNew && typeof snap.get('firstSeen') !== 'number';
      // `seen` — odam shu joydan kamida bir marta kirgan (bot, Mini App, sayt); `source` — birinchi kirgan joyi
      const data: Record<string, unknown> = { id: u.id, name, username: u.username || null, lastSeen: Date.now(), lastSource: source, seen: { [source]: true } };
      if (uid && UID_RE.test(uid)) data.uid = uid;
      if (isNew) Object.assign(data, { firstSeen: Date.now(), firstDay: day(), source, events: 0 });
      else if (blank) Object.assign(data, { firstSeen: Date.now(), firstDay: day(), source });
      tx.set(ref, data, { merge: true });
      tx.set(dayShard(d, day()), { date: day(), events: { [isNew ? 'signup' : 'login']: FieldValue.increment(1) } }, { merge: true });
      const region = regionKey(snap.get('region'));
      return { isNew, stored: true, ...(region ? { region } : {}) };
    });
  });
  return r.ok ? r.value : { isNew: false, stored: false };
}

/**
 * Yo'qolmasligi kerak bo'lgan hisob yozuvi (toifa, hudud, advokat belgisi): uzgich ochiq bo'lsa ham yozishga urinadi.
 * Javob 3 soniyadan uzoq kutilmaydi; yozuv orqada davom etadi (SDK o'zi qayta urinadi), xato tashlanmaydi.
 * true — baza yozuvni shu muddatda tasdiqladi. false — rad etdi, ulgurmadi yoki baza ulanmagan: chaqiruvchi «saqlandi» demasin
 * (osilgan yozuv keyinroq yetib borishi mumkin — shuning uchun «saqlanmadi» ham aniq emas, faqat «tasdiqlanmadi»).
 */
async function keepWrite(what: string, run: (d: Firestore) => Promise<unknown>): Promise<boolean> {
  const d = await getDb();
  if (!d) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const op = Promise.resolve()
    .then(() => run(d))
    .then(
      () => true,
      (e) => (console.error(what, String(e).slice(0, 160)), false),
    );
  const done = await Promise.race([op, new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), DB_DEADLINE.account)))]);
  clearTimeout(timer);
  return done;
}

/** Kirishda tanlangan toifa: fuqaro, advokat/yurist yoki tadbirkor */
export async function setAccountRole(tgId: number, role: string) {
  await keepWrite('account role', (d) => d.doc(`accounts/${tgId}`).set({ role }, { merge: true }));
}

/**
 * Fuqaro tanlagan hudud (LAW_REGIONS dan biri): advokat so'rovi avval shu hududdagi advokatlarga boradi. null — tanlov olib tashlanadi.
 * Ro'yxatda yo'q qiymat yozilmaydi (null bo'lib ketadi): bazada faqat tanilgan hudud turadi.
 * false — yozuv tasdiqlanmadi (keepWrite): ilovaga «saqlandi» deyilmaydi.
 */
export async function setAccountRegion(tgId: number, region: string | null): Promise<boolean> {
  return keepWrite('account region', (d) => d.doc(`accounts/${tgId}`).set({ region: regionKey(region) }, { merge: true }));
}

/** Advokat mijoz so'rovlarini olishga rozi (ro'yxat ochilganda xabar berish uchun) */
export async function markLawyerLead(tgId: number) {
  await keepWrite('lawyer lead', (d) => d.doc(`accounts/${tgId}`).set({ lawyerLead: true, lawyerLeadAt: Date.now() }, { merge: true }));
}

/** Hisoblar soni: maydon qiymati bo'yicha (admin hisoboti uchun) */
export async function countAccounts(field: 'role' | 'lawyerLead', value: string | boolean): Promise<number> {
  const d = await getDb();
  if (!d) return 0;
  return (await d.collection('accounts').where(field, '==', value).count().get()).data().count;
}

/** Ro'yxatdan o'tgan foydalanuvchining faolligi */
export async function touchAccount(tgId: number) {
  await guarded('account', DB_DEADLINE.account, async (d) => {
    const { FieldValue } = await import('firebase-admin/firestore');
    await d.doc(`accounts/${tgId}`).set({ lastSeen: Date.now(), events: FieldValue.increment(1) }, { merge: true });
  });
}

/**
 * Cheklov uchun umumiy hisoblagich: `by` birlik qo'shadi (manfiy bo'lsa — qaytaradi) va yangi qiymatni beradi.
 * null — baza yo'q, sekin, ishlamayapti yoki kvota tugagan: hech qachon osilib qolmaydi va xato tashlamaydi (chaqiruvchi xotirada sanaydi).
 */
export async function incrementWindow(key: string, windowSec: number, by = 1): Promise<number | null> {
  const step = Number.isFinite(by) ? by : 1;
  try {
    const r = await guarded('counter', DB_DEADLINE.counter, async (d) => {
      const { FieldValue } = await import('firebase-admin/firestore');
      const ref = d.doc(`ratelimit/${key.replace(/[/.]/g, '_')}`);
      await ref.set({ n: FieldValue.increment(step), expireAt: new Date(Date.now() + windowSec * 2000) }, { merge: true });
      const snap = await ref.get();
      return (snap.get('n') as number) ?? step;
    });
    return r.ok ? r.value : null;
  } catch (e) {
    console.error('counter', String(e).slice(0, 160));
    return null;
  }
}

export interface Stats {
  enabled: boolean;
  totalUsers: number;
  /** `liveVoice` — message_voice hodisasining «jonli suhbat boshlandi» belgisi bilan kelgan qismi (bu savol emas) */
  days: { date: string; newUsers: number; activeUsers: number; voiceSec: number; events: Record<string, number>; liveVoice?: number }[];
  tools: Record<string, number>;
  registered: number;
  accounts: { id: number; name: string; username: string | null; source: string; firstSeen: number; lastSeen: number; events: number; wantsPro: boolean; plan: string | null }[];
}

/** O'tgan kunlar o'zgarmaydi: ularning hujjati va faollar soni shu server xotirasida saqlanadi, bazadan qayta o'qilmaydi */
const pastDays = new Map<string, { day: Stats['days'][number]; tools: Record<string, number> }>();

/**
 * Statistika. Bepul rejada baza kuniga 50 ming o'qish beradi, shuning uchun o'qishlar tejaladi:
 * o'tgan kunlar xotiradan olinadi, hisoblar ro'yxati esa cheklangan (`accounts: 0` — umuman o'qilmaydi, bot uchun).
 */
export async function readStats(lastDays = 14, opts: { accounts?: number } = {}): Promise<Stats> {
  const d = await getDb();
  if (!d) return { enabled: false, totalUsers: 0, days: [], tools: {}, registered: 0, accounts: [] };
  const limit = opts.accounts ?? 50;
  const today = day();
  const dates = Array.from({ length: lastDays }, (_, i) => day(Date.now() - i * 86_400_000));
  const fresh = dates.filter((dt) => dt === today || !pastDays.has(dt));
  const [total, registered, accSnap, docs, actives, shards] = await Promise.all([
    d.collection('users').count().get(),
    d.collection('accounts').count().get(),
    limit > 0 ? d.collection('accounts').orderBy('firstSeen', 'desc').limit(limit).get() : null,
    Promise.all(fresh.map((dt) => d.doc(`daily/${dt}`).get())),
    Promise.all(fresh.map((dt) => d.collection(`daily/${dt}/active`).count().get())),
    Promise.all(fresh.map((dt) => d.collection(`daily/${dt}/shards`).get())),
  ]);
  const loaded = new Map<string, { day: Stats['days'][number]; tools: Record<string, number> }>();
  fresh.forEach((dt, i) => {
    const merged = addCounts({}, (docs[i].data() || {}) as Counts);
    for (const s of shards[i].docs) addCounts(merged, (s.data() || {}) as Counts);
    const data = merged as { newUsers?: number; activeUsers?: number; voiceSec?: number; events?: Record<string, number>; details?: Record<string, Record<string, number>> };
    const entry = {
      // Faollar: eski tartibdagi `active` to'plami + yangi hisoblagich. Bir brauzer ikkalasiga tushmaydi (recordVisit `lastDay` ga qaraydi)
      day: { date: dt, newUsers: data.newUsers || 0, activeUsers: actives[i].data().count + Math.max(0, data.activeUsers || 0), voiceSec: Math.max(0, data.voiceSec || 0), events: data.events || {}, liveVoice: data.details?.message_voice?.live || 0 },
      tools: { ...(data.details?.tool_open || {}) },
    };
    loaded.set(dt, entry);
    if (dt !== today) pastDays.set(dt, entry);
  });
  if (pastDays.size > 60) for (const k of [...pastDays.keys()].slice(0, pastDays.size - 60)) pastDays.delete(k);
  const tools: Record<string, number> = {};
  const days = dates.map((dt) => {
    const entry = loaded.get(dt) ?? pastDays.get(dt)!;
    for (const [k, v] of Object.entries(entry.tools)) tools[k] = (tools[k] || 0) + v;
    return entry.day;
  });
  const accounts = (accSnap?.docs ?? []).map((a) => {
    const x = a.data();
    return { id: x.id as number, name: (x.name as string) || '', username: (x.username as string) || null, source: (x.source as string) || '', firstSeen: (x.firstSeen as number) || 0, lastSeen: (x.lastSeen as number) || 0, events: (x.events as number) || 0, wantsPro: !!x.wantsPro, plan: (x.plan as string) || null };
  });
  return { enabled: true, totalUsers: total.data().count, days, tools, registered: registered.data().count, accounts };
}
