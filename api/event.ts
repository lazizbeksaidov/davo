// POST /api/event — { uid, type, detail? }. Faqat anonim hisoblagichlar; matn va shaxsiy ma'lumot qabul qilinmaydi.
import { DB_DEADLINE, EVENT_TYPES, recordEvent, setAccountRole, touchAccount, type EventType } from '../src/server/store.js';
import { allow, allowUser, clientIp, crossSite } from '../src/server/ratelimit.js';
import { CALCULATORS } from '../src/domain/calculators/index.js';
import { DOCUMENTS } from '../src/domain/documents.js';
import { PROBLEM_AREAS } from '../src/domain/lawyers.js';
import { SERVICES } from '../src/domain/services.js';
import { verifySession } from '../src/server/telegram.js';

const CLIENT_EVENTS = new Set<EventType>(['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request', 'onboard']);
const ROLES = new Set(['citizen', 'lawyer', 'business']);
// Statistikada faqat shu nomlar bo'yicha hisob yuritiladi; boshqa har qanday matn tashlab yuboriladi
const DETAILS = new Set<string>([...Object.keys(CALCULATORS), ...Object.keys(DOCUMENTS), ...Object.keys(SERVICES), ...Object.keys(SERVICES).map((k) => `${k}_link`), ...ROLES, 'guide', 'analysis', 'live', ...PROBLEM_AREAS, "iste'molchi"]);

const UID_RE = /^[a-z0-9-]{8,64}$/i;
const MAX_BODY = 4096; // haqiqiy hodisa 300 baytdan oshmaydi

// Har hodisa bazaga yozuv. Bepul rejada kuniga 20 ming yozuv bor: tizimga kirmagan (ID'ni o'zi tanlaydigan) yuboruvchilar uchun
// manzil bo'yicha chegara (10 daqiqada va kunda), Telegram orqali kirganlar esa imzolangan hisobi bo'yicha sanaladi — zaldagi Mini App
// foydalanuvchilari bitta Wi-Fi manzilini bo'lishsa ham bir-birini to'smaydi. Hisob shu server xotirasida (bazaga murojaatsiz).
// Yangi brauzer ID'li tashrif ikkita yozuv va «yangi foydalanuvchi»: uning chegarasi alohida va torroq.
const VISIT_NEW_MAX = 60; // manzilga, 10 daqiqada (kirmaganlar)
const VISIT_NEW_DAY = 600; // manzilga, kuniga (kirmaganlar)
const VISIT_NEW_USER = 10; // bitta Telegram hisobiga, 10 daqiqada (brauzer ID'larini almashtirib yozuv qilinmasin)
const ANON_EVENTS = { win: 150, day: 1500 }; // kirmaganlarning boshqa hodisalari, manzilga
// Ko'rilgan brauzerning qayta tashrifi ham bazaga yozuv: unga ham chegara bor (alohida hisob — tashriflar savol va vosita hodisalarini siqib chiqarmaydi).
// Chegarasiz qolsa, bir necha ID'ni aylantirib yuborilgan tashriflar bir necha soatda kunlik 20 ming yozuvni tugatardi
const ANON_REVISITS = { win: 150, day: 1500 }; // manzilga
// Kirgan odamning hodisalari hisobi bo'yicha sanaladi: 10 daqiqada 120 ta (pastda) va kuniga shuncha — bitta hisob ham kunlik yozuvlarni tugata olmasin
const USER_EVENTS_DAY = 600;
// Hisobdagi «oxirgi faollik» har hodisada emas, shuncha vaqtda bir marta yangilanadi: har hodisa ikkita yozuv bo'lmasin
const TOUCH_EVERY_MS = 60_000;
const WINDOW_MS = 600_000;
const DAY_MS = 86_400_000;
const hits = new Map<string, { n: number; reset: number }>();
/** Shu server ko'rgan brauzer ID'lari: qayta kelgan brauzer «yangi» sanalmaydi (uning tashrifi qayta tashriflar chegarasida) */
const known = new Set<string>();

/** Xotiradagi oynali hisoblagich: chegaradan oshmagan bo'lsa sanaydi va true qaytaradi */
function take(key: string, max: number, windowMs: number, now: number): boolean {
  let w = hits.get(key);
  if (!w || w.reset <= now) {
    if (hits.size > 20_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    hits.set(key, (w = { n: 0, reset: now + windowMs }));
  }
  if (w.n >= max) return false;
  w.n++;
  return true;
}
const peek = (key: string, max: number, now: number) => {
  const w = hits.get(key);
  return !w || w.reset <= now || w.n < max;
};

/** Manzil bo'yicha ikki oynali hisob: 10 daqiqada `win` ta, kuniga `day` ta */
function addressCounts(kind: string, ip: string, cap: { win: number; day: number }, now: number): boolean {
  if (!peek(`${kind}d:${ip}`, cap.day, now) || !take(`${kind}w:${ip}`, cap.win, WINDOW_MS, now)) return false;
  return take(`${kind}d:${ip}`, cap.day, DAY_MS, now);
}

/** Bu tashrif bazaga yoziladimi. false — chegara to'lgan (keyingi oynada yana qabul qilinadi). */
function visitCounts(ip: string, uid: string | undefined, tgId: number | null, now: number): boolean {
  // Ko'rilgan brauzer: kirgan odamniki — hisobining kunlik chegarasida (chaqiruvchi sanaydi), kirmaganniki — manzil chegarasida
  if (uid && known.has(uid)) return !!tgId || addressCounts('r', ip, ANON_REVISITS, now);
  if (tgId) {
    if (!take(`vu:${tgId}`, VISIT_NEW_USER, WINDOW_MS, now)) return false;
  } else {
    if (!peek(`vd:${ip}`, VISIT_NEW_DAY, now) || !take(`vw:${ip}`, VISIT_NEW_MAX, WINDOW_MS, now)) return false;
    take(`vd:${ip}`, VISIT_NEW_DAY, DAY_MS, now);
  }
  if (uid) {
    if (known.size >= 20_000) known.clear();
    known.add(uid);
  }
  return true;
}

/** Kirmagan yuboruvchining (tashrifdan boshqa) hodisasi: manzilga 10 daqiqada 150 ta, kuniga 1500 ta */
const anonEventCounts = (ip: string, now: number): boolean => addressCounts('e', ip, ANON_EVENTS, now);

export async function POST(req: Request) {
  if (crossSite(req)) return new Response(null, { status: 400 });
  if (Number(req.headers.get('content-length')) > MAX_BODY) return new Response(null, { status: 400 });
  let body: { uid?: string; type?: string; detail?: string; session?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!body || typeof body !== 'object') return new Response(null, { status: 400 });
  const uid = typeof body.uid === 'string' && UID_RE.test(body.uid) ? body.uid : undefined;
  // Ilova hodisalarni sendBeacon bilan yuboradi, u esa X-Davo-Uid sarlavhasini qo'sha olmaydi. Brauzer ID'si tanadan olinmasa,
  // bitta Wi-Fi'dagi hamma odam «ID'siz» qattiq chegarani (manzilga 240 ta) bo'lishardi va zaldagi hodisalarning bir qismi sanalmay qolardi.
  const header = req.headers.get('x-davo-uid') || '';
  const who = UID_RE.test(header) ? header : uid;
  // Telegram orqali kirgan odam (imzolangan sessiya tanada) hisobi bo'yicha sanaladi: manzil chegarasi unga qo'llanmaydi
  const tgId = verifySession(body.session);
  const asUser = new Request(req.url, { headers: { 'x-forwarded-for': clientIp(req), ...(who ? { 'x-davo-uid': who } : {}), ...(tgId ? { 'x-davo-session': String(body.session) } : {}) } });
  const limit = [{ name: 'event-10m', max: 120, windowSec: 600, shared: false }];
  if (!(await (tgId ? allowUser(asUser, limit) : allow(asUser, limit)))) return new Response(null, { status: 429 });
  const type = body.type as EventType;
  if (!EVENT_TYPES.includes(type) || !CLIENT_EVENTS.has(type)) return new Response(null, { status: 400 });
  const now = Date.now();
  const raw = typeof body.detail === 'string' ? body.detail.slice(0, 40) : undefined;
  const norm = raw?.trim().toLowerCase().replace(/[‘’ʻ`]/g, "'");
  const detail = norm && DETAILS.has(norm) ? norm : raw && DETAILS.has(raw) ? raw : type === 'lawyer_request' ? 'boshqa' : undefined;
  try {
    // Bu so'rovni hech kim kutmaydi (sendBeacon), shuning uchun bazaga uzunroq muddat beriladi: yangi ishga tushgan
    // serverdagi birinchi yozuv (1–2 soniya) ham yetib boradi. Baza javob bermasa hodisa tashlab yuboriladi, javob baribir 204.
    // Kirgan odamning kunlik chegarasi: oshgani jim tashlab yuboriladi (javob baribir 204). Toifa tanlovi — hodisa emas, hisob yozuvi: u yo'qolmaydi
    const counted = !tgId || take(`ud:${tgId}`, USER_EVENTS_DAY, DAY_MS, now);
    if (type === 'visit') {
      if (counted && visitCounts(clientIp(req), uid, tgId, now)) await recordEvent('visit', { uid }, DB_DEADLINE.account);
    } else if (tgId ? counted : anonEventCounts(clientIp(req), now)) {
      await recordEvent(type, { detail }, DB_DEADLINE.account);
      if (tgId && take(`ut:${tgId}`, 1, TOUCH_EVERY_MS, now)) await touchAccount(tgId);
    }
    // Toifa yozuvi chegarali: kuniga 3 marta (aks holda bitta hisob tsiklda cheksiz yozuv qila olardi)
    if (counted && tgId && type === 'onboard' && detail && ROLES.has(detail) && take(`role:${tgId}`, 3, DAY_MS, now)) await setAccountRole(tgId, detail);
  } catch (e) {
    console.error('event', String(e).slice(0, 200));
  }
  return new Response(null, { status: 204 });
}

/** Sinovlar uchun: xotiradagi tashrif hisobini tozalaydi */
export const resetVisits = () => {
  hits.clear();
  known.clear();
};
