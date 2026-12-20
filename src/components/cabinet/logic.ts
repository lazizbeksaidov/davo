// Advokat kabineti va fuqaro so'rovi uchun sof yordamchilar: React ham, tarmoq ham yo'q — tests/cabinet.test.ts da tekshiriladi.
// Server javobi shu yerda tekshirib olinadi: maydon yetishmasa sahifa buzilmaydi, mijoz kontakti esa faqat
// advokat o'zi qabul qilgan so'rovda qoladi (server adashib yuborsa ham boshqa holatda ko'rsatilmaydi).
import { SUMMARY_MAX, SUMMARY_TURN_CHARS, SUMMARY_TURNS_MAX, type SummaryTurn } from '../../domain/chat';
import type { Lang } from '../../domain/lang';
import { LAW_AREAS, LAW_REGIONS, regionKey, type LawyerCard } from '../../domain/lawyers';
import { maskPII } from '../../domain/pii';
import type { Cabinet, CabinetLead } from '../../server/leads';
import type { CabinetText } from './text';

/** Savol matnining eng katta uzunligi — serverdagi LEAD_TEXT_MAX bilan bir xil (sinov ikkalasini solishtiradi) */
export const NEED_TEXT_MAX = 700;
/** Bitta so'rov bir martada nechta advokatga boradi — serverdagi LEAD_BATCH bilan bir xil */
export const LEAD_BATCH = 3;
/** Advokat bir kunda (Toshkent kuni) nechta so'rov qabul qila oladi — serverdagi LEAD_TAKE_DAILY bilan bir xil */
export const LEAD_TAKE_DAILY = 5;

const USERNAME = /^[A-Za-z0-9_]{4,32}$/;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const stamp = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

// ---------- Sahifa ----------

export type LawyersView = 'cabinet' | 'directory';

/** Manzildagi ?open=cabinet: botdagi «Kabinet» tugmasi ilovani shu belgi bilan ochadi */
export const opensCabinet = (search: string): boolean => new URLSearchParams(search).get('open') === 'cabinet';

/** Ilova Telegram ichida ochilganmi (imzolangan ma'lumot manzilning # qismida keladi) */
export const inTelegram = (hash: string): boolean => new URLSearchParams(hash.replace(/^#/, '')).has('tgWebAppData');

/** Kabinet faqat tasdiqlangan advokatga ko'rinadi; u boshqa bo'limni o'zi tanlamaguncha birinchi bo'lib ochiladi */
export const viewOf = (approved: boolean, choice: LawyersView | null): LawyersView => (approved ? (choice ?? 'cabinet') : 'directory');

const AREA_TINT: Record<string, string> = { oila: 'tint-oila', mehnat: 'tint-mehnat', fuqarolik: 'tint-qarz', uy: 'tint-uy', jinoyat: 'tint-sud', biznes: 'tint-istemolchi' };
/** Yo'nalishning rangi (styles.css dagi tint-* sinfi); noma'lum yo'nalishga umumiy rang */
export const tintOf = (area: string | null | undefined): string => (area && Object.hasOwn(AREA_TINT, area) ? AREA_TINT[area] : 'tint-sud');

/**
 * Ro'yxatni fuqaroning hududi bo'yicha ikkiga ajratadi: shu hududdagilar va qolganlar. Ikkala qismda ham server bergan tartib saqlanadi
 * (avval reyestr bo'yicha tasdiqlanganlar). Hudud tanlanmagan bo'lsa — null: ro'yxat avvalgidek bitta bo'lib ko'rsatiladi
 */
export function splitByRegion<T extends { region: string }>(list: readonly T[], region: string | null | undefined): { near: T[]; far: T[] } | null {
  const home = regionKey(region);
  if (!home) return null;
  return { near: list.filter((l) => l.region === home), far: list.filter((l) => l.region !== home) };
}

/** Shu hududdagilar oldinda, qolganlari ortidan — har qismda server tartibi o'zgarmaydi (suhbatdagi «Advokatga ulanish» oynasi) */
export function regionFirst<T extends { region: string }>(list: readonly T[], region: string | null | undefined): T[] {
  const split = splitByRegion(list, region);
  return split ? [...split.near, ...split.far] : [...list];
}

/** Ismning bosh harfi (avatar uchun). Emoji yoki boshqa ikki bo'lakli belgi yarmidan kesilmaydi */
export const initialOf = (name: string): string => ([...name.trim()][0] ?? '').toUpperCase();

/**
 * Advokat avatari uchun ikkitagacha bosh harf: ismning birinchi ikki so'zidan (reyestrda «Familiya Ism») — bitta harfda adashlar ko'p bo'lardi.
 * So'z boshidagi belgilar (@username, «…», emoji) tashlanadi; harfi yo'q ismda birinchi belgining o'zi qoladi.
 * Ro'yxat sahifasi ham, suhbatdagi «Advokatga ulanish» oynasi ham shuni ishlatadi: bitta advokat ikki joyda bir xil ko'rinadi
 */
export const initialsOf = (name: string): string => {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((word) => initialOf(word.replace(/^[^\p{L}\p{N}]+/u, '')))
    .filter(Boolean);
  return letters.slice(0, 2).join('') || initialOf(name);
};

/**
 * Ochiq ro'yxat javobi (GET /api/lawyers). null — yuklab bo'lmadi (tarmoq, server xatosi yoki tushunarsiz javob):
 * sahifa buni bo'sh ro'yxat («hali advokat yo'q») bilan adashtirmaydi. Yaroqsiz yozuvlar tashlab yuboriladi.
 */
export function asDirectory(status: number, body: unknown): LawyerCard[] | null {
  const list = status === 200 ? obj(body).lawyers : null;
  if (!Array.isArray(list)) return null;
  return list.flatMap((v) => {
    const o = obj(v);
    const username = str(o.username, 40).replace(/^@/, '');
    // Username — «Telegramda yozish» havolasi: ruxsat etilgan belgilardan iborat bo'lmasa kartochka ko'rsatilmaydi
    if (!USERNAME.test(username)) return [];
    const card: LawyerCard = { name: str(o.name, 80) || `@${username}`, username, area: str(o.area, 40), region: str(o.region, 60) };
    // Belgi faqat aniq `true` bo'lsa: server adashsa ham tekshirilmagan advokat «tasdiqlangan» bo'lib ko'rinmaydi
    if (o.verified === true) {
      card.verified = true;
      const firm = str(o.firm, 160);
      if (firm) card.firm = firm;
    }
    return [card];
  });
}

// ---------- Fuqaro so'rovi ----------

export interface NeedDraft {
  /** LAW_AREAS kaliti; null — ataylab tanlanmagan; undefined — foydalanuvchi tegmagan (sahifadagi filtr bo'yicha) */
  area?: string | null;
  /** LAW_REGIONS dan biri; null — ataylab «Farqi yo'q»; undefined — tegilmagan (formada saqlangan hudud ko'rinadi) */
  region?: string | null;
  text?: string;
  /** Davo bilan joriy suhbat (AI xulosasi uchun): needBody oxirgi SUMMARY_TURNS_MAX navbatni oladi. Qoralamada saqlanmaydi */
  turns?: readonly { role: string; text: string }[];
}

export interface NeedBody {
  action: 'need';
  lang: Lang;
  area?: string;
  /** null — «Farqi yo'q»: server hisobdagi hududni ham ishlatmaydi. Kalit umuman bo'lmasa — server hisobdagi hududni oladi */
  region?: string | null;
  text?: string;
  /** Advokat uchun AI xulosasi tayyorlanadigan suhbat — bo'sh bo'lsa kalit yuborilmaydi */
  turns?: SummaryTurn[];
}

const knownArea = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(LAW_AREAS, v);
const knownRegion = (v: unknown): v is string => typeof v === 'string' && LAW_REGIONS.includes(v);

/** Savol matni: ortiqcha bo'sh qatorlar olinadi, pasport/JShShIR/karta raqamlari yashiriladi, uzunligi cheklanadi */
export function cleanText(raw: string): string {
  const text = maskPII(
    raw
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  );
  // Avval yashirish, keyin qirqish: raqam chegaraga to'g'ri kelsa yarmi ochiq qolmaydi. Oxirgi belgi ham yarmidan kesilmaydi
  return text.slice(0, NEED_TEXT_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * POST /api/lawyers tanasi: noma'lum yo'nalish va hudud tashlanadi, bo'sh maydonlar yuborilmaydi. Hudud null bo'lsa kalit null bilan
 * boradi — odam ataylab «Farqi yo'q»ni tanlagan, server hisobdagi hududni ham qo'ymasligi kerak (forma shuning uchun kalitni doim yuboradi)
 */
export function needBody(draft: NeedDraft, lang: Lang): NeedBody {
  const body: NeedBody = { action: 'need', lang };
  if (knownArea(draft.area)) body.area = draft.area;
  if (knownRegion(draft.region) || draft.region === null) body.region = draft.region;
  const text = cleanText(draft.text ?? '');
  if (text) body.text = text;
  const turns = summaryTurns(draft.turns ?? []);
  if (turns.length) body.turns = turns;
  return body;
}

/**
 * AI xulosasi uchun suhbat: oxirgi SUMMARY_TURNS_MAX ta navbat, har biri SUMMARY_TURN_CHARS belgigacha. Bo'sh va notanish rolli navbatlar
 * tashlanadi; pasport/JShShIR/karta raqamlari brauzerdan chiqmasdan yashiriladi (server ham yana yashiradi)
 */
export function summaryTurns(messages: readonly { role: string; text: string }[]): SummaryTurn[] {
  const out: SummaryTurn[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = maskPII(typeof m.text === 'string' ? m.text.replace(/\r\n?/g, '\n').trim() : '')
      .slice(0, SUMMARY_TURN_CHARS)
      .replace(/[\uD800-\uDBFF]$/, '');
    if (text) out.push({ role: m.role, text });
  }
  return out.slice(-SUMMARY_TURNS_MAX);
}

/** Yuborishga arziydimi: yo'nalish ham, matn ham bo'lmasa advokat so'rov nima haqida ekanini bilmaydi */
export const needReady = (draft: NeedDraft): boolean => knownArea(draft.area) || cleanText(draft.text ?? '').length > 0;

/** Formadagi hudud: odam tanlamagan bo'lsa (undefined) — saqlangan hududi; «Farqi yo'q» — null. Natija doim aniq: forma kalitni doim yuboradi */
export const formRegion = (pick: string | null | undefined, saved: string | null): string | null => regionKey(pick === undefined ? saved : pick);

/**
 * So'rov qabul qilingach, undagi hudud fuqaroning «o'z hududi» bo'lib saqlanadimi: faqat saqlangan hududi hali yo'q bo'lsa.
 * Bitta so'rov uchun boshqa hudud tanlansa (masalan, qarindoshi uchun), saqlangani almashmaydi
 */
export const keepsRegion = (sent: string | null | undefined, saved: string | null): sent is string => !regionKey(saved) && regionKey(sent) !== null;

/** Brauzerda saqlangan qoralama (kirish oynasi ochilganda yoki bo'lim almashganda yozilgan matn yo'qolmasin). Buzilgan yozuv — bo'sh qoralama */
export function parseDraft(raw: string | null | undefined): NeedDraft {
  let v: unknown;
  try {
    v = JSON.parse(raw || 'null');
  } catch {
    return {};
  }
  const o = obj(v);
  const out: NeedDraft = {};
  if (o.area === null || knownArea(o.area)) out.area = o.area;
  // null — odam ataylab «Farqi yo'q»ni tanlagan: forma qayta ochilganda saqlangan hudud uning o'rniga qo'yilmaydi
  if (o.region === null || knownRegion(o.region)) out.region = o.region;
  if (typeof o.text === 'string' && o.text) out.text = o.text.slice(0, NEED_TEXT_MAX);
  return out;
}

/** sent — advokatlarga yuborildi; queued — qabul qilindi, lekin hali hech bir advokatga yetib bormadi; again — ochiq so'rovi bor, yangisi yuborilmadi */
export type NeedOutcome = { kind: 'sent'; sent: number } | { kind: 'queued' } | { kind: 'again' } | { kind: 'auth' } | { kind: 'busy' } | { kind: 'error' };

export function needOutcome(status: number, body: unknown): NeedOutcome {
  if (status === 401) return { kind: 'auth' };
  if (status === 429) return { kind: 'busy' };
  const b = obj(body);
  if (status !== 200 || b.ok !== true) return { kind: 'error' };
  if (b.again === true) return { kind: 'again' };
  const sent = typeof b.sent === 'number' && b.sent >= 1 ? Math.floor(b.sent) : 0;
  return sent ? { kind: 'sent', sent } : { kind: 'queued' };
}

/** Natijadan keyin forma tozalanadimi. «again» — ochiq so'rov bor, yangisi yuborilmadi: yozilgan matn joyida qoladi (xatoda ham) */
export const clearsDraft = (out: NeedOutcome): boolean => out.kind === 'sent' || out.kind === 'queued';

// ---------- Kabinet ----------

function asClient(v: unknown): CabinetLead['client'] {
  const o = obj(v);
  const name = str(o.name, 80);
  const username = str(o.username, 40).replace(/^@/, '');
  const tgId = typeof o.tgId === 'number' && Number.isSafeInteger(o.tgId) && o.tgId > 0 ? o.tgId : 0;
  if (!name && !tgId && !USERNAME.test(username)) return undefined;
  return { name, username: USERNAME.test(username) ? username : null, tgId };
}

/** Serverdan kelgan bitta so'rov. Yaroqsiz yozuv — null (ro'yxatdan tushirib qoldiriladi) */
export function asLead(v: unknown): CabinetLead | null {
  const o = obj(v);
  const state = o.state === 'new' || o.state === 'mine' || o.state === 'taken' ? o.state : null;
  if (typeof o.id !== 'string' || !o.id || !state) return null;
  const lead: CabinetLead = {
    id: o.id,
    area: str(o.area, 40) || null,
    region: str(o.region, 60) || null,
    text: maskPII(typeof o.text === 'string' ? o.text : '').trim().slice(0, NEED_TEXT_MAX),
    createdAt: stamp(o.createdAt),
    state,
  };
  const summary = str(o.summary, SUMMARY_MAX);
  if (summary) lead.summary = summary;
  if (stamp(o.takenAt)) lead.takenAt = stamp(o.takenAt);
  // Maxfiylik: mijoz kontakti faqat shu advokat qabul qilgan so'rovda saqlanadi
  if (state === 'mine') {
    const client = asClient(o.client);
    if (client) lead.client = client;
  }
  return lead;
}

export function asCabinet(v: unknown): Cabinet | null {
  const o = obj(v);
  if (!o.profile || typeof o.profile !== 'object' || !Array.isArray(o.leads)) return null;
  const p = obj(o.profile);
  const s = obj(o.stats);
  const leads = o.leads
    .map(asLead)
    .filter((l): l is CabinetLead => l !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
  const count = (n: unknown, fallback: number) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback);
  const having = (state: CabinetLead['state']) => leads.filter((l) => l.state === state).length;
  const verified = p.verified === true;
  const profile: Cabinet['profile'] = {
    name: str(p.name, 80),
    username: str(p.username, 40).replace(/^@/, ''),
    area: str(p.area, 40),
    region: str(p.region, 60),
    // Eski server bu maydonlarni yubormaydi: yo'q bo'lsa — false (hech narsa va'da qilinmaydi)
    verified,
    hidden: p.hidden === true,
    review: !verified && p.review === true,
  };
  // Reyestr ma'lumoti faqat tasdiqlangan advokatda ko'rsatiladi; bo'sh yoki boshqa turdagi qiymat tashlanadi
  if (verified) {
    const fullName = str(p.fullName, 120);
    const firm = str(p.firm, 160);
    const licType = str(p.licType, 160);
    const since = str(p.since, 10);
    if (fullName) profile.fullName = fullName;
    if (firm) profile.firm = firm;
    if (licType) profile.licType = licType;
    if (ISO_DAY.test(since)) profile.since = since;
  }
  return {
    profile,
    stats: { received: count(s.received, leads.length), taken: count(s.taken, having('mine')), open: count(s.open, having('new')) },
    leads,
  };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Profil ostidagi xabar: verified — reyestr ma'lumoti; review — telefon mos kelmagan, admin kutilyapti;
 * hidden — ismi yaroqsiz, ro'yxatda ko'rinmaydi va so'rov olmaydi; offer — eski tartibda qo'shilgan, tasdiqlash taklif qilinadi.
 * Ko'rib chiqilayotgan ariza «yashirin» xabaridan ustun: advokat botda yana nimadir qilishi shart emas.
 */
export type ProfileNotice = 'verified' | 'review' | 'hidden' | 'offer';

export function profileNotice(p: Pick<Cabinet['profile'], 'verified' | 'hidden' | 'review'>): ProfileNotice {
  if (p.verified) return 'verified';
  if (p.review) return 'review';
  return p.hidden ? 'hidden' : 'offer';
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Reyestr sanasi (YYYY-MM-DD) joriy tilda: o'zbek va rus — 05.03.2015, ingliz — 5 March 2015. Yaroqsiz sana — bo'sh satr */
export function regDate(iso: string | undefined, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  const month = m ? Number(m[2]) : 0;
  const day = m ? Number(m[3]) : 0;
  if (!m || month < 1 || month > 12 || day < 1 || day > 31) return '';
  return lang === 'en' ? `${day} ${MONTHS_EN[month - 1]} ${m[1]}` : `${m[3]}.${m[2]}.${m[1]}`;
}

/** auth — sessiya eskirgan (qayta kirish kerak); denied — tasdiqlangan advokat emas (kabinet yashiriladi) */
export type CabinetOutcome = { kind: 'ok'; cabinet: Cabinet } | { kind: 'auth' } | { kind: 'denied' } | { kind: 'error' };

export function cabinetOutcome(status: number, body: unknown): CabinetOutcome {
  if (status === 401) return { kind: 'auth' };
  if (status === 403) return { kind: 'denied' };
  const cabinet = status === 200 ? asCabinet(body) : null;
  return cabinet ? { kind: 'ok', cabinet } : { kind: 'error' };
}

/**
 * `lead: null` — server qabul qilganini aytdi, lekin so'rovning o'zini qaytarmadi: kontakt keyingi yangilanishda keladi.
 * limit — advokat bugun LEAD_TAKE_DAILY ta so'rov qabul qilib bo'lgan; busy — juda tez-tez bosildi (so'rovlar cheklovi);
 * hidden — profil ro'yxatda yashirin (reyestrdan o'tmagan): u advokat, kabinet yopilmaydi — avval tasdiqlashi kerak.
 */
export type TakeOutcome = { kind: 'ok'; lead: CabinetLead | null } | { kind: 'taken' | 'gone' | 'not_yours' | 'not_lawyer' | 'hidden' | 'limit' | 'auth' | 'busy' | 'error' };

export function takeOutcome(status: number, body: unknown): TakeOutcome {
  const b = obj(body);
  if (status === 200 && b.result === 'ok') {
    const lead = asLead(b.lead);
    return { kind: 'ok', lead: lead?.state === 'mine' ? lead : null };
  }
  if (status === 409 || b.result === 'taken') return { kind: 'taken' };
  if (status === 404 || b.result === 'gone') return { kind: 'gone' };
  if (status === 403) return { kind: b.result === 'not_lawyer' ? 'not_lawyer' : b.result === 'hidden' ? 'hidden' : 'not_yours' };
  if (status === 401) return { kind: 'auth' };
  // Kunlik chegara ham 429 bilan keladi, lekin javobida `result: 'limit'` bor: «birozdan keyin urinib ko'ring» bilan adashtirilmaydi
  if (b.result === 'limit') return { kind: 'limit' };
  if (status === 429) return { kind: 'busy' };
  return { kind: 'error' };
}

/**
 * Qabul qilish natijasini ekrandagi kabinetga qo'llaydi: so'rov va sonlar shu zahoti o'zgaradi
 * (serverdagi aniq holatni keyingi yangilanish olib keladi). Boshqa natijalarda kabinet o'zgarmaydi —
 * kunlik chegarada ham: so'rov ro'yxatda yangi bo'lib qoladi, ertaga qabul qilish mumkin.
 */
export function applyTake(cab: Cabinet, id: string, out: TakeOutcome): Cabinet {
  const before = cab.leads.find((l) => l.id === id);
  if (!before || (out.kind !== 'ok' && out.kind !== 'taken' && out.kind !== 'gone')) return cab;
  const stats = { ...cab.stats };
  if (before.state === 'new') stats.open = Math.max(0, stats.open - 1);
  if (out.kind === 'gone') return { ...cab, stats, leads: cab.leads.filter((l) => l.id !== id) };
  let next: CabinetLead;
  if (out.kind === 'ok') {
    if (before.state !== 'mine') stats.taken += 1;
    next = out.lead ?? { ...before, state: 'mine' };
  } else {
    // Boshqa advokat ulgurdi: so'rov ro'yxatda qoladi, lekin mijoz kontaktisiz
    next = { id: before.id, area: before.area, region: before.region, text: before.text, createdAt: before.createdAt, state: 'taken', ...(before.summary ? { summary: before.summary } : {}) };
  }
  return { ...cab, stats, leads: cab.leads.map((l) => (l.id === id ? next : l)) };
}

/** Qabul qilishga urinishdan keyin ro'yxat serverdan qayta o'qiladimi. Kunlik chegara va «tez-tez bosildi» javobida serverda hech narsa o'zgarmagan — bekorga o'qilmaydi */
export const reloadsAfterTake = (kind: TakeOutcome['kind']): boolean => kind !== 'limit' && kind !== 'busy';

/** «Qabul qilaman» bosilgandan keyin so'rov ostida chiqadigan xabar turi (kirish va ruxsat xatolari butun kabinetga tegishli — ular bu yerda yo'q) */
export type LeadNote = Exclude<TakeOutcome['kind'], 'auth' | 'not_lawyer'>;

export const noteText = (kind: LeadNote, T: CabinetText['cab']): string =>
  ({ ok: T.accepted, taken: T.lostRace, gone: T.gone, not_yours: T.notYours, hidden: T.takeHidden, limit: T.takeLimit(LEAD_TAKE_DAILY), busy: T.takeBusy, error: T.takeFailed })[kind];

/**
 * Ochiq kabinet ro'yxatni shuncha vaqtda bir marta o'zi yangilaydi. Har yangilanish bazadan o'nlab hujjat o'qiydi
 * (bepul reja — kuniga 50 ming o'qish, u tugasa bot ham to'xtaydi); yangi so'rovni esa bot baribir o'zi yuboradi.
 */
export const REFRESH_MS = 120_000;
/** Shuncha vaqt ekranga tegilmasa (bosish, surish, klaviatura) avtomatik yangilanish to'xtaydi: unutilgan ochiq sahifa bazani band qilmaydi */
export const IDLE_MS = 600_000;

/** Avtomatik yangilash vaqti keldimi: sahifa ko'rinib turibdi, foydalanuvchi yaqinda ekranga tekkan va oxirgi urinishdan beri yetarli vaqt o'tgan */
export const refreshDue = (c: { now: number; lastTry: number; lastActive: number; visible: boolean }): boolean =>
  c.visible && c.now - c.lastActive < IDLE_MS && c.now - c.lastTry >= REFRESH_MS;

/**
 * Advokat mijozga yozadigan havola: username bo'lsa — t.me, bo'lmasa Telegram'ning ichki havolasi (ID orqali).
 * Username faqat ruxsat etilgan belgilardan iborat bo'lsa ishlatiladi — havolaga begona manzil qo'shib bo'lmaydi.
 */
export function contactLink(client: { username: string | null; tgId: number }): string | null {
  const username = (client.username ?? '').trim().replace(/^@/, '');
  if (USERNAME.test(username)) return `https://t.me/${username}`;
  return Number.isSafeInteger(client.tgId) && client.tgId > 0 ? `tg://user?id=${client.tgId}` : null;
}

export type Ago = { unit: 'now' } | { unit: 'min' | 'hour' | 'day'; n: number } | { unit: 'date' };

/** Necha vaqt oldin: bir daqiqagacha «hozirgina», bir haftadan keyin — sana */
export function ago(at: number, now: number): Ago {
  const sec = Math.max(0, now - at) / 1000;
  if (sec < 60) return { unit: 'now' };
  if (sec < 3600) return { unit: 'min', n: Math.floor(sec / 60) };
  if (sec < 86_400) return { unit: 'hour', n: Math.floor(sec / 3600) };
  if (sec < 7 * 86_400) return { unit: 'day', n: Math.floor(sec / 86_400) };
  return { unit: 'date' };
}
