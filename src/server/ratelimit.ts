// So'rovlar cheklovi: bitta foydalanuvchi va bitta manzil (IP) ma'lum vaqt ichida ko'pi bilan N ta so'rov yuboradi;
// to'lovli xizmatlar uchun hamma foydalanuvchilar jami kuniga belgilangan sondan oshmaydi (kunlik umumiy chegara).
// Firestore javob bersa — hisob barcha serverlar uchun umumiy; bermasa — shu server xotirasida (hech qachon «cheksiz» emas).
import type { Lang } from '../domain/lang.js';
import { adminIds, getAccount, isPro } from './billing.js';
import { alertAdmins, incrementWindow } from './store.js';
import { verifySession } from './telegram.js';

export interface Limit {
  name: string;
  max: number;
  windowSec: number;
  /** false — faqat xotirada hisoblanadi (arzon so'rovlar uchun, baza yozuvini tejaydi) */
  shared?: boolean;
}

export const LIMITS = {
  // Hujjat tahlili: eng qimmat so'rov
  analyze: [
    { name: 'analyze-10m', max: 4, windowSec: 600 },
    { name: 'analyze-day', max: 12, windowSec: 86_400 },
  ],
  // Qo'llanma qidiruv bilan ishlaydi va qimmatroq — limiti torroq
  guide: [
    { name: 'guide-10m', max: 8, windowSec: 600 },
    { name: 'guide-day', max: 40, windowSec: 86_400 },
  ],
  agent: [
    { name: 'agent-10m', max: 25, windowSec: 600 },
    { name: 'agent-day', max: 150, windowSec: 86_400 },
  ],
  // Nutq (ElevenLabs) eng tez tugaydigan balans: bitta odamga kuniga 60 ta ovozli savol va 80 ta ovozli javob yetadi
  stt: [
    { name: 'stt-10m', max: 12, windowSec: 600 },
    { name: 'stt-day', max: 60, windowSec: 86_400 },
  ],
  tts: [
    { name: 'tts-10m', max: 15, windowSec: 600 },
    { name: 'tts-day', max: 80, windowSec: 86_400 },
  ],
} satisfies Record<string, Limit[]>;

const mem = new Map<string, { n: number; reset: number }>();

function memHit(key: string, windowSec: number, now: number) {
  const cur = mem.get(key);
  if (!cur || cur.reset <= now) {
    mem.set(key, { n: 1, reset: now + windowSec * 1000 });
    if (mem.size > 5000) for (const [k, v] of mem) if (v.reset <= now) mem.delete(k);
    return 1;
  }
  cur.n++;
  return cur.n;
}

/**
 * So'rov yuborgan IP. IPv6 manzil /64 tarmog'igacha qisqartiriladi: bitta uy yoki server odatda butun /64 ga ega va har so'rovda
 * yangi manzil olib, IP bo'yicha chegaralardan qochishi mumkin edi.
 */
export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') || '';
  const ip = (fwd.split(',')[0] || req.headers.get('x-real-ip') || 'local').trim().slice(0, 64);
  if (!ip.includes(':') || ip.includes('.')) return ip; // IPv4 (shu jumladan ::ffff:1.2.3.4)
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0').join(':')}::/64`;
}

/** Tasdiqlangan Telegram hisobi (X-Davo-Session sarlavhasi); yo'q yoki yaroqsiz bo'lsa null */
export function sessionOf(req: Request): number | null {
  try {
    return verifySession(req.headers.get('x-davo-session') || undefined);
  } catch {
    return null;
  }
}

/**
 * Boshqa saytdagi sahifadan brauzer yuborgan so'rov. O'z sahifamiz va Mini App `same-origin` yuboradi; begona sahifa esa
 * o'z mehmonlarining brauzeri orqali (ularning manzilidan) limit va kvotalarni to'ldirib qo'ya olmasin.
 */
export const crossSite = (req: Request): boolean => (req.headers.get('sec-fetch-site') || '').trim().toLowerCase() === 'cross-site';

const UID_RE = /^[a-z0-9-]{8,64}$/i;
/** Bitta IP ortida ko'p odam bo'lishi mumkin (hakaton zali, ofis, uy Wi-Fi) — IP chegarasi shuncha marta kengroq */
const SHARED_IP_FACTOR = 10;

/** Umumiy hisoblagich; javob bo'lmasa (yoki xato bo'lsa) null — cheklovning o'zi so'rovni yiqitmasin */
async function sharedCount(key: string, windowSec: number, by = 1): Promise<number | null> {
  try {
    return await incrementWindow(key, windowSec, by);
  } catch {
    return null;
  }
}

/** Umumiy hisobda chegaradan oshgani ma'lum kalitlar: keyingi so'rovlar bazaga bormasdan rad etiladi (rad etilgan so'rov yozuv kvotasini yemasin) */
const over = new Map<string, number>();

/** `ipFactor` — manzil chegarasi (max × shu son); 0 bo'lsa manzil bo'yicha sanalmaydi */
async function check(ip: string, who: string | null, ipFactor: number, limits: Limit[], now: number): Promise<boolean> {
  for (const [i, l] of limits.entries()) {
    const bucket = Math.floor(now / (l.windowSec * 1000));
    if (ipFactor && memHit(`${l.name}:${ip}:${bucket}`, l.windowSec, now) > l.max * ipFactor) return false;
    if (!who) continue;
    const key = `${l.name}:${who}:${bucket}`;
    if (memHit(key, l.windowSec, now) > l.max) return false;
    // Bazada faqat oxirgi (eng uzun, odatda kunlik) oyna sanaladi: qisqa oyna xotirada ham ishini qiladi, kunlik hisob esa
    // server qayta ishga tushganda yoki yonida yangisi ochilganda noldan boshlanmasligi kerak. Yozuvlar soni o'zgarmaydi.
    if (i !== limits.length - 1 || l.shared === false) continue;
    if ((over.get(key) ?? 0) > now) return false;
    const n = await sharedCount(key, l.windowSec);
    if (n !== null && n > l.max) {
      if (over.size > 5000) for (const [k, until] of over) if (until <= now) over.delete(k);
      over.set(key, (bucket + 1) * l.windowSec * 1000);
      return false;
    }
  }
  return true;
}

/**
 * true = ruxsat; false = limit oshdi.
 * Limit har bir foydalanuvchiga (brauzer ID, X-Davo-Uid sarlavhasi) alohida qo'llanadi;
 * IP bo'yicha esa 10 baravar kengroq umumiy chegara turadi — bitta Wi-Fi'dagi odamlar bir-birini to'sib qo'ymaydi,
 * lekin ID'ni almashtirib cheksiz so'rov yuborib ham bo'lmaydi.
 * Oxirgi (kunlik) oyna Firestore'da umumiy hisoblanadi, qolganlari shu server xotirasida — baza yozuvlarini tejash uchun.
 */
export async function allow(req: Request, limits: Limit[], now = Date.now()): Promise<boolean> {
  const uid = req.headers.get('x-davo-uid') || '';
  const who = UID_RE.test(uid) ? `u_${uid}` : null;
  return check(clientIp(req), who, who ? SHARED_IP_FACTOR : 2, limits, now);
}

/**
 * To'lovli xizmatlar uchun cheklov. Telegram orqali kirgan foydalanuvchi tasdiqlangan hisobi bo'yicha sanaladi: brauzer ID'sini
 * almashtirib chegaradan o'tib bo'lmaydi, shuning uchun unga manzil (IP) chegarasi ham kerak emas — namoyish zalida yuzlab odam
 * bitta Wi-Fi manzilidan Mini App orqali kiradi va bir-birini to'sib qo'ymasligi kerak. Kirmaganlar — avvalgidek (allow).
 */
export async function allowUser(req: Request, limits: Limit[], now = Date.now()): Promise<boolean> {
  const tgId = sessionOf(req);
  if (!tgId) return allow(req, limits, now);
  if (await check(clientIp(req), `tg_${tgId}`, 0, limits, now)) return true;
  // Admin (egasi) sanaladi, lekin to'xtatilmaydi: namoyish va sinov paytida o'z limitiga urilib, xizmat aynan unga yopilib qolmasin
  // (kunlik umumiy chegaralarda ham shunday). Faqat limit oshganda tekshiriladi — oddiy so'rovga baza o'qishi qo'shilmaydi
  return adminUser(tgId, now);
}

/**
 * Tasdiqlangan Telegram hisobi bo'yicha cheklov — manzil (IP) umuman sanalmaydi. Kimligi so'rov tanasidagi imzodan (sessiya, Telegram
 * ma'lumoti) aniqlangan joylar uchun: zaldagi yuzlab odam bitta Wi-Fi manzilidan kiradi, har birining hisobi esa o'ziniki.
 */
export const allowAccount = (tgId: number, limits: Limit[], now = Date.now()): Promise<boolean> => check('', `tg_${tgId}`, 0, limits, now);

/** Admin: muhitdagi ro'yxat (bazasiz) yoki bazadagisi — bir daqiqa eslab qolinadi, 2 soniyadan uzoq kutilmaydi; javob bo'lmasa «yo'q» */
async function adminUser(tgId: number, now: number): Promise<boolean> {
  if (envAdmins().includes(tgId)) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listed = admins(now).then(
    (ids) => ids.includes(tgId),
    () => false,
  );
  const yes = await Promise.race([listed, new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), PRO_CHECK_MS)))]);
  clearTimeout(timer);
  return yes;
}

// ---------- kunlik umumiy chegara ----------

/**
 * Kunlik umumiy chegara (barcha foydalanuvchilar jami): brauzer ID'sini almashtirib ham, ko'p IP'dan ham to'lovli xizmatlar
 * balansini bir kunda tugatib bo'lmaydi. `tts`, `stt`, `agent`, `guide`, `analyze`, `speaker` — chaqiruvlar soni;
 * `ttsChars` — ovozga aylantirishga yuborilgan belgilar soni (ElevenLabs belgi uchun haq oladi, sayt va bot birga).
 */
// Sonlar 300 faol foydalanuvchili kunga yetadi. Odatdagi narxlarda (admin-stats.ts, UNIT_USD: javob ≈ 0,004 $, qo'llanma ≈ 0,04 $,
// tahlil ≈ 0,02 $) chegaralar to'lsa Gemini sarfi kuniga taxminan 35 $. Og'ir so'rovlar qimmatroq (uzun suhbatda model 4 martagacha
// chaqiriladi, qo'llanma ikki marta qidirishi mumkin), shuning uchun bitta chaqiruvning hajmi ham cheklangan: suhbat — 10 navbat ×
// 1200 belgi (answer.ts), javob — 600 token (llm.ts), PDF — 1,5 MB va 20 sahifa (analyze.ts). Jonli suhbat alohida: voice-quota.ts.
export const DAILY_BUDGET = { agent: 3000, guide: 400, tts: 600, stt: 800, analyze: 300, ttsChars: 120_000, speaker: 300 } as const;
export type BudgetName = keyof typeof DAILY_BUDGET;

/** Baza javob bermaganda bitta server o'zi sanab bera oladigan ulush: yangi ochilgan har bir server butun kunlik chegarani qayta bermasin */
const LOCAL_SHARE = 0.25;
/** Bitta manzil (IP) kunlik chegaraning shu qismidan oshira olmaydi (Telegram orqali kirmaganlar uchun) */
const ADDRESS_SHARE = 0.25;
/**
 * Ulushlar (umumiy hisobda): `guest` — tizimga kirmaganlar jami (bir necha manzildan kelgan mehmonlar kirgan foydalanuvchilarni,
 * Mini App'dagi zalni ham, «kunlik chegara tugadi» holatiga tushira olmasin); `free` — obunasiz foydalanuvchilar
 * (jonli suhbat ovozi: obunachi va namoyish uchun joy qoladi).
 */
export const POOL_SHARE = { guest: 0.6, free: 2 / 3 } as const;
type Pool = 'all' | keyof typeof POOL_SHARE;

const tashkentDay = (now: number) => new Date(now + 5 * 3600_000).toISOString().slice(0, 10);
const unitsOf = (amount: number) => (Number.isFinite(amount) ? Math.ceil(amount) : 1);

interface BudgetState {
  /** Umumiy hisoblagichning oxirgi ma'lum qiymati */
  known: number | null;
  /** Shundan beri shu server xotirada sanagan birliklar */
  since: number;
  /** Bugun shu server xotirada sanagan jami birliklar */
  local: number;
  /** Umumiy hisob bo'yicha chegara tugagani ma'lum */
  out: boolean;
  warned: boolean;
}
const budgets = new Map<string, BudgetState>();

function budgetState(key: string, day: string): BudgetState {
  let s = budgets.get(key);
  if (!s) {
    for (const k of budgets.keys()) if (!k.endsWith(`:${day}`)) budgets.delete(k); // kechagi kun kerak emas
    budgets.set(key, (s = { known: null, since: 0, local: 0, out: false, warned: false }));
  }
  return s;
}

const BUDGET_LABEL: Record<BudgetName, string> = {
  agent: 'savollarga javob',
  guide: "qo'llanma",
  tts: "ovoz chiqarish (so'rovlar soni)",
  ttsChars: 'ovoz chiqarish (belgilar soni)',
  stt: 'nutqni tanish',
  analyze: 'hujjat tahlili',
  speaker: 'jonli suhbat ovozi',
};

/** Chegara tugaganini egasi bilishi kerak: aks holda xizmat hamma uchun jim o'chib qoladi */
async function budgetReached(name: BudgetName, key: string, offline: boolean, now: number) {
  const cap = offline ? Math.ceil(DAILY_BUDGET[name] * LOCAL_SHARE) : DAILY_BUDGET[name];
  console.error(`budget reached: ${name} (${cap}${offline ? ', local count: store unavailable' : ''})`);
  const text =
    `⚠️ <b>Kunlik umumiy chegara tugadi: ${BUDGET_LABEL[name]}</b> (${cap.toLocaleString('ru-RU')})\n` +
    (offline ? "Baza javob bermayapti: bu shu serverning o'z hisobi (kunlik chegaraning chorak qismi).\n" : '') +
    `Obunachi va adminlarga ishlayveradi (saytda ham, botda ham); qolganlarga Toshkent vaqti bilan yarim tunda qayta ochiladi.` +
    (name === 'agent' ? ' Savollarga Davo modelsiz, sodda zaxira javob beryapti.' : '') +
    `\nChegara: src/server/ratelimit.ts → DAILY_BUDGET.`;
  try {
    await alertAdmins(key, text, now);
  } catch {
    /* ogohlantirish so'rovni yiqitmaydi */
  }
}

/**
 * Sanaydi va chegaradan oshmaganini aytadi. `force` — chegara tugagani ma'lum bo'lsa ham sanaladi (obunachi va adminlar).
 * `pool` — umumiy chegaraning bir qismi uchun alohida hisoblagich (POOL_SHARE); egasiga xabar faqat umumiy chegara uchun.
 */
async function charge(name: BudgetName, units: number, now: number, force = false, pool: Pool = 'all'): Promise<boolean> {
  const cap = pool === 'all' ? DAILY_BUDGET[name] : Math.ceil(DAILY_BUDGET[name] * POOL_SHARE[pool]);
  const day = tashkentDay(now);
  const key = pool === 'all' ? `budget:${name}:${day}` : `budget-${pool}:${name}:${day}`;
  const s = budgetState(key, day);
  // Chegara tugagani ma'lum: rad etiladigan so'rov bazaga yozilmaydi (aks holda rad etilganlar kunlik yozuv kvotasini yeydi)
  if (s.out && !force) return false;
  const n = await sharedCount(key, 86_400, units);
  let ok: boolean;
  let crossed: boolean;
  if (n !== null) {
    s.known = n;
    s.since = 0;
    ok = n <= cap;
    if (!ok) s.out = true;
    crossed = !ok && n - units <= cap; // aynan shu so'rov chegaradan o'tkazdi: barcha serverlar ichida bitta xabar
  } else {
    // Umumiy hisoblagich javob bermadi (baza yo'q, sekin yoki kvotasi tugagan): shu server o'zi sanaydi.
    // Oxirgi ma'lum umumiy qiymatdan davom etadi va o'zi ko'pi bilan chorak chegarani beradi — hech qachon «cheksiz» emas.
    s.since += units;
    s.local += units;
    ok = s.local <= Math.ceil(cap * LOCAL_SHARE) && (s.known ?? 0) + s.since <= cap;
    crossed = !ok && !s.warned;
  }
  if (!ok && !s.warned) {
    s.warned = true;
    if (pool !== 'all') console.error(`budget share reached: ${name} (${pool})`);
    else if (crossed) await budgetReached(name, key, n === null, now);
    else console.error(`budget reached: ${name}`);
  }
  return ok;
}

/**
 * `amount` birlikni kunlik umumiy hisobga yozadi; true — chegara ichida.
 * So'rov tekshiruvdan o'tgach chaqiriladi: yaroqsiz so'rovlar hammaning chegarasini yemasligi kerak.
 */
export async function withinBudget(name: BudgetName, amount = 1, now = Date.now()): Promise<boolean> {
  const units = unitsOf(amount);
  return units > 0 ? charge(name, units, now) : true;
}

/**
 * Kim ekaniga qarab: obunasiz foydalanuvchi umumiy chegaraning faqat `free` ulushini ishlata oladi (qolgani obunachilarga),
 * admin sanaladi, lekin hech qachon to'xtatilmaydi (namoyish). Jonli suhbatdagi «Amaki» ovozi tokeni shu bilan beriladi.
 */
export async function withinBudgetAs(name: BudgetName, who: 'free' | 'pro' | 'admin', amount = 1, now = Date.now()): Promise<boolean> {
  const units = unitsOf(amount);
  if (units <= 0) return true;
  if (who === 'admin') return void (await charge(name, units, now, true)), true;
  if (who === 'free' && !(await charge(name, units, now, false, 'free'))) return false;
  return charge(name, units, now);
}

// ---------- obunachi va adminlar ----------

const PRO_CHECK_MS = 2000;
const proYes = new Map<number, number>();
const proNo = new Map<number, number>();
let proCheckOffUntil = 0;
let adminList: { ids: number[]; until: number } | null = null;

const envAdmins = () =>
  (process.env.ADMIN_TG_ID || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);

async function admins(now: number): Promise<number[]> {
  if (adminList && adminList.until > now) return adminList.ids;
  const ids = await adminIds();
  adminList = { ids, until: now + 60_000 };
  return ids;
}

/**
 * Faol obunachi yoki admin. Javob oldida turgani uchun 2 soniyadan uzoq kutmaydi: baza javob bermasa «yo'q» deb davom etamiz
 * (va 30 soniya qayta so'ramaymiz), muhitdagi adminlar (ADMIN_TG_ID) esa bazasiz taniladi — baza to'xtaganda ham namoyish to'xtamasin.
 * «Ha» javobi 5 daqiqa eslab qolinadi (bazadan o'qishlar tejaladi). `relaxed` — «yo'q» javobi ham 1 daqiqa eslab qolinadi:
 * faqat kunlik chegara uchun; vosita qulfi uchun ishlatilmaydi, chunki hozirgina to'lagan odam obunasini darhol ko'rishi kerak.
 */
export async function proOrAdmin(tgId: number, opts: { relaxed?: boolean } = {}, now = Date.now()): Promise<boolean> {
  if (envAdmins().includes(tgId)) return true;
  if ((proYes.get(tgId) ?? 0) > now) return true;
  if (opts.relaxed && (proNo.get(tgId) ?? 0) > now) return false;
  if (now < proCheckOffUntil) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lookup = (async () => {
    try {
      const [acc, ids] = await Promise.all([getAccount(tgId).catch(() => undefined), admins(now).catch(() => [] as number[])]);
      return isPro(acc, now) || ids.includes(tgId);
    } catch {
      return false;
    }
  })();
  const yes = await Promise.race([lookup, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), PRO_CHECK_MS)))]);
  clearTimeout(timer);
  if (yes === null) {
    proCheckOffUntil = now + 30_000;
    return false;
  }
  if (proYes.size > 5000) proYes.clear();
  if (proNo.size > 5000) proNo.clear();
  if (yes) proYes.set(tgId, now + 5 * 60_000);
  else proNo.set(tgId, now + 60_000);
  return yes;
}

// ---------- to'lovli chaqiruv oldidan ----------

const shares = new Map<string, number>();

export type Spend = 'ok' | 'address' | 'daily';

/**
 * To'lovli chaqiruv oldidan (so'rov tekshiruvdan o'tgach) sarfni hisobga yozadi: { tts: 1, ttsChars: 240 } kabi.
 *   'address' — shu manzil (IP) bugungi umumiy chegaraning chorak qismini ishlatib bo'lgan (hisob shu server xotirasida)
 *               yoki tizimga kirmaganlar jami 60 foizni ishlatib bo'lgan (umumiy hisobda, POOL_SHARE.guest).
 *               Telegram orqali kirganlar bunga kirmaydi: zaldagi odamlar bitta Wi-Fi manzilidan Mini App orqali kiradi.
 *   'daily'   — kunlik umumiy chegara tugagan. Faol obunachi va adminlar to'xtatilmaydi (lekin sanaladi).
 */
export async function spend(req: Request, charges: Partial<Record<BudgetName, number>>, now = Date.now()): Promise<Spend> {
  const items = (Object.entries(charges) as [BudgetName, number][]).map(([name, amount]) => ({ name, units: unitsOf(amount) })).filter((c) => c.units > 0);
  if (!items.length) return 'ok';
  const day = tashkentDay(now);
  const tgId = sessionOf(req);
  if (!tgId) {
    const ip = clientIp(req);
    const slot = (name: BudgetName) => `${name}:${ip}:${day}`;
    if (items.some((c) => (shares.get(slot(c.name)) ?? 0) + c.units > Math.ceil(DAILY_BUDGET[c.name] * ADDRESS_SHARE))) return 'address';
    if (shares.size > 20_000) for (const k of shares.keys()) if (!k.endsWith(`:${day}`)) shares.delete(k);
    for (const c of items) shares.set(slot(c.name), (shares.get(slot(c.name)) ?? 0) + c.units);
  }
  // Chegara tugagani ma'lum bo'lsa, oddiy foydalanuvchi bazaga yozmasdan rad etiladi; obunachi va admin esa sanalib o'tadi
  const spent = items.some((c) => budgets.get(`budget:${c.name}:${day}`)?.out);
  const vip = spent && tgId ? await proOrAdmin(tgId, { relaxed: true }, now) : false;
  if (spent && !vip) return 'daily';
  if (!tgId) {
    // Mehmonlar jami ham kunlik chegaraning 60 foizidan oshmaydi: qolgani Telegram orqali kirganlar uchun (umumiy hisobda)
    const guest = await Promise.all(items.map((c) => charge(c.name, c.units, now, false, 'guest')));
    if (!guest.every(Boolean)) return 'address';
  }
  const within = await Promise.all(items.map((c) => charge(c.name, c.units, now, vip)));
  if (within.every(Boolean) || vip) return 'ok';
  return tgId && (await proOrAdmin(tgId, { relaxed: true }, now)) ? 'ok' : 'daily';
}

export const tooMany = () =>
  Response.json(
    { error: "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring." },
    { status: 429, headers: { 'Retry-After': '120', 'Cache-Control': 'no-store' } },
  );

const LIMIT_TEXT: Record<Exclude<Spend, 'ok'>, Record<Lang, string>> = {
  daily: {
    uz: "Bugun bu xizmatdan juda ko'p foydalanildi va kunlik chegara tugadi. Ertaga yana ishlaydi.",
    ru: 'Сегодня этой функцией пользовались очень много, и дневной лимит исчерпан. Завтра она снова заработает.',
    en: 'This feature has been used a lot today and the daily limit is reached. It will work again tomorrow.',
  },
  address: {
    uz: "Tizimga kirmasdan beriladigan bugungi bepul so'rovlar tugadi. Telegram orqali kiring yoki ertaga urinib ko'ring.",
    ru: 'Бесплатные запросы без входа на сегодня закончились. Войдите через Telegram или попробуйте завтра.',
    en: 'Free requests without signing in are used up for today. Sign in with Telegram or try again tomorrow.',
  },
};

/**
 * Kunlik chegara javobi. «Bir necha daqiqadan keyin» deyish yolg'on bo'lardi: xizmat ertaga ochiladi, shuning uchun alohida kod va matn.
 * Holat 429 bo'lib qoladi (ilovaning hozirgi versiyasi shuni tushunadi); `error` — kod, `message` — foydalanuvchi tilidagi matn.
 */
export const limitReached = (kind: Exclude<Spend, 'ok'>, lang: Lang = 'uz', now = Date.now()) =>
  Response.json(
    { error: kind, message: LIMIT_TEXT[kind][lang] },
    // Toshkent vaqti bilan yarim tungacha qolgan soniyalar
    { status: 429, headers: { 'Retry-After': String(86_400 - (Math.floor((now + 5 * 3600_000) / 1000) % 86_400)), 'Cache-Control': 'no-store' } },
  );

/** Sinovlar uchun: xotiradagi barcha hisoblagichlarni tozalaydi */
export const resetLimits = () => {
  mem.clear();
  over.clear();
  budgets.clear();
  shares.clear();
  proYes.clear();
  proNo.clear();
  proCheckOffUntil = 0;
  adminList = null;
};
