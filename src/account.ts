// Telegram orqali kirgan foydalanuvchi (brauzerda saqlanadi) va kirish funksiyalari.
import { setupMiniApp } from './miniapp';
import { useSyncExternalStore } from 'react';
import { api, uid } from './analytics';
import { regionWatch } from './region';

export const BOT_USERNAME = 'mydavo_bot';

/** Advokat arizasining holati (serverdagi LawyerStatus bilan bir xil qiymatlar) */
export type LawyerState = 'draft' | 'pending' | 'approved' | 'rejected';

export interface Account {
  id: number;
  name: string;
  username: string | null;
  session: string;
  /** Obuna faol (serverdan yangilanadi) */
  pro?: boolean;
  proUntil?: number | null;
  /** Admin: sinovdagi vositalar ochiq */
  admin?: boolean;
  /** Advokat holati: kabinet faqat `approved` bo'lganda ochiladi. null — advokat emas; undefined — serverdan hali so'ralmagan */
  lawyer?: 'draft' | 'pending' | 'approved' | 'rejected' | null;
}

/** Serverdan kelgan advokat holati. Notanish qiymat yoki maydon yo'q (eski javob) — null */
export const asLawyerState = (v: unknown): LawyerState | null => (v === 'draft' || v === 'pending' || v === 'approved' || v === 'rejected' ? v : null);

const KEY = 'davo_account';
const listeners = new Set<() => void>();
let cached: Account | null | undefined;

function read(): Account | null {
  if (cached !== undefined) return cached;
  try {
    cached = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    cached = null;
  }
  return cached ?? null;
}

function write(a: Account | null) {
  cached = a;
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  listeners.forEach((l) => l());
}

export const getAccount = read;
export const logout = () => write(null);

export function useAccount(): Account | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );
}

// ---------- Telegram oynasi (Mini App): sof yordamchilar, tests/account-login.test.ts da tekshiriladi ----------

/**
 * Sahifa Telegram oynasi ichidami. Telegram'ning rasmiy Mini App skripti ilova bilan aynan shu uch yo'ldan biri orqali gaplashadi:
 * telefon va kompyuter ilovalari sahifaga TelegramWebviewProxy obyektini qo'yadi, eski Windows ilovasi — external.notify ni,
 * brauzerdagi Telegram esa sahifani iframe ichida ochadi (boshqa saytlarga iframe taqiqlangan: vercel.json, frame-ancestors).
 * Oddiy brauzer oynasida uchalasi ham yo'q.
 */
export function inTelegramContainer(w: { TelegramWebviewProxy?: unknown; external?: unknown; parent?: unknown }): boolean {
  try {
    if (w.TelegramWebviewProxy != null) return true;
    const ext = w.external;
    if (ext != null && (typeof ext === 'object' || typeof ext === 'function') && 'notify' in ext) return true;
    return w.parent != null && w.parent !== w;
  } catch {
    return false;
  }
}

/** Manzilning # qismidagi imzolangan Mini App ma'lumoti (yo'q bo'lsa — bo'sh satr) */
export const hashInitData = (hash: string): string => new URLSearchParams(hash.replace(/^#/, '')).get('tgWebAppData') || '';

export interface TgIdentity {
  id: number;
  name: string;
  username: string | null;
}

/** Mini App ma'lumoti kimga tegishli. Imzoni server tekshiradi; bu yerda faqat saqlangan hisob bilan solishtirish va ismni ko'rsatish uchun o'qiladi */
export function initDataUser(initData: string): TgIdentity | null {
  try {
    const u: unknown = JSON.parse(new URLSearchParams(initData).get('user') || 'null');
    if (!u || typeof u !== 'object') return null;
    const o = u as Record<string, unknown>;
    const id = Number(o.id);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 64) : '');
    const username = str(o.username);
    return { id, name: [str(o.first_name), str(o.last_name)].filter(Boolean).join(' ') || username, username: username || null };
  } catch {
    return null;
  }
}

/**
 * Kelgan hisob bilan kirish mumkinmi. Shu brauzerda boshqa hisob saqlangan bo'lsa, u jimgina almashtirilmaydi — faqat odam o'zi
 * tanlasa (chosen): aks holda begona ma'lumot bilan ochilgan sahifa odamni boshqa birovning hisobiga o'tkazib qo'yishi mumkin edi.
 * Kimligi o'qilmagan ma'lumot (incomingId yo'q) ham boshqa hisob deb olinadi.
 */
export const maySignIn = (storedId: number | undefined, incomingId: number | undefined, chosen: boolean): boolean => storedId === undefined || chosen || storedId === incomingId;

/**
 * Mini App orqali kirish nima uchun o'tmadi: other — shu brauzerda boshqa hisob saqlangan (odam tanlashi kerak);
 * stale — Telegram bergan ma'lumot eskirgan yoki yaroqsiz (qayta urinish yordam bermaydi); many — juda ko'p urinish; network — server javob bermadi.
 */
export type MiniAppFail = 'other' | 'stale' | 'many' | 'network';
export const failOf = (status: number): MiniAppFail => (status === 401 || status === 403 ? 'stale' : status === 429 ? 'many' : 'network');

// ---------- Kirish ----------

type SignIn = { account: Account } | { fail: MiniAppFail };

/** replace: saqlangan boshqa hisobni almashtirish mumkinmi (odamning o'zi tanlagan bo'lsa) */
async function signIn(payload: { widget?: unknown; initData?: string }, replace: boolean, signal?: AbortSignal): Promise<SignIn> {
  let res: Response;
  let j: { user?: Omit<Account, 'session'>; session?: unknown };
  try {
    res = await api('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, uid: uid() }), signal });
    j = (await res.json().catch(() => ({}))) ?? {};
  } catch {
    return { fail: 'network' };
  }
  if (!res.ok) return { fail: failOf(res.status) };
  if (typeof j.user?.id !== 'number' || typeof j.session !== 'string') return { fail: 'network' };
  // Javobda advokat holati bo'lmasa (eski server) maydon bo'sh qoladi: uni pastdagi refreshAccount to'ldiradi
  const acc: Account = { ...j.user, lawyer: j.user.lawyer === undefined ? undefined : asLawyerState(j.user.lawyer), session: j.session };
  // Ikkinchi tekshiruv — server tasdiqlagan hisob bo'yicha (so'rov ketgunicha yoki javob kelguncha saqlangan hisob o'zgargan bo'lishi mumkin)
  if (!maySignIn(read()?.id, acc.id, replace)) return { fail: 'other' };
  write(acc);
  void refreshAccount();
  return { account: acc };
}

/** Saytdagi «Telegram orqali kirish» tugmasi. Uni odam o'zi bosadi va Telegram'da tasdiqlaydi — saqlangan hisob almashishi uning tanlovi */
export async function loginWithWidget(user: unknown): Promise<Account> {
  const r = await signIn({ widget: user }, true);
  if ('fail' in r) throw new Error('Kirishda xatolik');
  return r.account;
}

let launch: string | undefined;
/**
 * Sahifa Mini App sifatida ochilgan bo'lsa — Telegram bergan imzolangan ma'lumot, aks holda bo'sh satr (sahifa ochilganda bir marta aniqlanadi).
 * Manzildagi ma'lumot faqat Telegram oynasi ichida ishlatiladi: oddiy brauzerda havolaga yopishtirib yuborilgan begona satr hisobga olinmaydi.
 */
export function miniAppData(): string {
  if (launch === undefined) {
    launch = '';
    try {
      const data = hashInitData(location.hash);
      if (data && inTelegramContainer(window)) launch = data;
    } catch {
      /* brauzer emas */
    }
  }
  return launch;
}
/** Ilova Telegram ichida ochilgan: kirish Telegram ma'lumoti bilan, tayyor fayl esa chatga yuboriladi (u yerda yuklab olish va chop etish ishlamaydi) */
export const inMiniApp = (): boolean => miniAppData() !== '';

/** Oddiy brauzerda manzilga qo'shib yuborilgan Mini App satri manzilda ham qolmaydi (keyin ulashilsa yoki Telegram ichida ochilsa ishlab ketmasin) */
function dropForeignData() {
  try {
    if (!miniAppData() && hashInitData(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
  } catch {
    /* manzilni o'zgartirib bo'lmadi: ma'lumot baribir ishlatilmaydi */
  }
}

/** Telegram oynasidagi hisob shu brauzerda saqlangan hisobdan boshqami (kirish oynasi shuni ko'rsatib, odamdan so'raydi) */
export function miniAppOther(): { stored: Account; incoming: TgIdentity | null } | null {
  const data = miniAppData();
  const stored = read();
  if (!data || !stored) return null;
  const incoming = initDataUser(data);
  return incoming?.id === stored.id ? null : { stored, incoming };
}

let scriptAdded = false;
/** Telegram'ning rasmiy skripti: oynani to'liq ochadi va ranglarni moslaydi (yuklanmasa ham ilova ishlayveradi) */
function loadMiniAppScript() {
  if (scriptAdded) return;
  scriptAdded = true;
  const s = document.createElement('script');
  s.src = 'https://telegram.org/js/telegram-web-app.js';
  s.async = true;
  s.onload = setupMiniApp;
  // Yuklanmagan bo'lsa keyingi urinishda («Qayta urinish») yana so'raladi
  s.onerror = () => {
    scriptAdded = false;
    s.remove();
  };
  document.head.appendChild(s);
}

/** Kirish so'rovi shuncha vaqtda javob bermasa to'xtatiladi: kutish belgisi abadiy turib qolmaydi. Eski brauzerlarda AbortSignal.timeout yo'q — u yerda brauzerning o'z kutish vaqti */
const SIGN_IN_TIMEOUT_MS = 12_000;
/** Sahifa ochilgandagi birinchi urinish o'tmasa (aloqa uzildi, server javob bermadi) — shuncha vaqtdan keyin bir marta qayta uriniladi */
const RETRY_AFTER_MS = 3_000;
const deadline = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(SIGN_IN_TIMEOUT_MS) : undefined);

let autoRetry = true;
let otherAnnounced = false;
let lastFail: MiniAppFail | null = null;
let inFlight: { chosen: boolean; done: Promise<Account | null> } | undefined;

/** Oxirgi Mini App kirishi nima uchun o'tmadi (o'tgan bo'lsa yoki hali urinilmagan bo'lsa — null) */
export const miniAppFail = (): MiniAppFail | null => lastFail;

async function miniAppAttempt(initData: string, chosen: boolean): Promise<Account | null> {
  const fail = (why: MiniAppFail) => {
    lastFail = why;
    return null;
  };
  if (!maySignIn(read()?.id, initDataUser(initData)?.id, chosen)) {
    // Boshqa hisob saqlangan: so'rov ham yuborilmaydi. Kirish oynasi bir marta o'zi ochiladi va odamdan so'raydi
    // (keyinroq, navbat bilan: ilova tinglovchini shu chaqiruvdan keyin o'rnatadi)
    if (!otherAnnounced) {
      otherAnnounced = true;
      setTimeout(() => requestLogin(), 0);
    }
    return fail('other');
  }
  const retry = autoRetry;
  autoRetry = false;
  let r = await signIn({ initData }, chosen, deadline());
  if (retry && 'fail' in r && r.fail === 'network') {
    await new Promise((done) => setTimeout(done, RETRY_AFTER_MS));
    r = await signIn({ initData }, chosen, deadline());
  }
  if ('fail' in r) return fail(r.fail);
  lastFail = null;
  return r.account;
}

/**
 * Sayt Telegram ichida (Mini App) ochilgan bo'lsa, foydalanuvchi Telegram bergan ma'lumot bilan kiradi. Kirilmasa — null, sababi miniAppFail() da.
 * Ilova ochilganda o'zi chaqiriladi; kirish oynasidagi «Qayta urinish» ham shuni chaqiradi (Telegram oynasida Login Widget ishlamaydi).
 * switchAccount — odam saqlangan hisob o'rniga Telegram'dagi hisobga o'tishni o'zi tanladi.
 */
export function loginFromMiniApp(opts: { switchAccount?: boolean } = {}): Promise<Account | null> {
  dropForeignData();
  const initData = miniAppData();
  if (!initData) return Promise.resolve(null);
  loadMiniAppScript();
  const chosen = !!opts.switchAccount;
  // Ketayotgan urinish bo'lsa ikkinchi so'rov yuborilmaydi (ilova ochilishidagi kirish va oynadagi «Qayta urinish» ustma-ust tushadi).
  // Faqat odamning tanlovi tanlovsiz boshlangan urinishga qo'shilmaydi: u tugagach, tanlov bilan alohida uriniladi.
  if (inFlight && (inFlight.chosen || !chosen)) return inFlight.done;
  // Saqlangan hisob bo'lsa, obuna va admin holati darhol yangilanadi: kirish so'rovi sekin tarmoqda 20+ soniya olishi mumkin,
  // shu vaqt ichida eskirgan PRO yoki admin belgisi ekranda qolmasin
  if (!inFlight && read()) void refreshAccount();
  const before = inFlight?.done ?? Promise.resolve(null);
  const done: Promise<Account | null> = before
    .then(() => miniAppAttempt(initData, chosen))
    // Chaqiruvchilar xatoni ushlamaydi (ilova ochilishi): kutilmagan xato ham «kirilmadi» bo'lib qaytadi
    .catch(() => {
      lastFail = 'network';
      return null;
    })
    .finally(() => {
      if (inFlight?.done === done) inFlight = undefined;
    });
  inFlight = { chosen, done };
  return done;
}

/** Obuna va advokat holatini serverdan yangilaydi (masalan, to'lov yoki advokat arizasi tasdiqlangandan keyin) */
export async function refreshAccount(): Promise<void> {
  const asked = read();
  if (!asked) return;
  // Hudud so'rov ketishidan oldin belgilanadi: javob kelguncha shu qurilmada tanlansa, eskirgan javob uni bosib ketmaydi (region.ts)
  const region = regionWatch();
  try {
    const res = await api('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'me', session: asked.session }) });
    const j = res.ok ? await res.json() : null;
    // Javob kelguncha qayta kirilgan bo'lsa (yangi sessiya), eski javob yangi hisobni o'chirmaydi va ustiga yozmaydi
    const acc = read();
    if (!acc || acc.session !== asked.session) return;
    if (res.status === 401) return write(null); // sessiya eskirgan
    if (!j) return;
    const lawyer = asLawyerState(j.lawyer);
    if (j.pro !== acc.pro || j.proUntil !== acc.proUntil || !!j.admin !== !!acc.admin || lawyer !== acc.lawyer) write({ ...acc, pro: !!j.pro, proUntil: j.proUntil ?? null, admin: !!j.admin, lawyer });
    // Hudud hisobdagi bilan moslanadi (kirgandan keyin ham shu yo'l: kirish o'zi refreshAccount ni chaqiradi)
    if (typeof j === 'object') region(j, acc.id);
  } catch {
    /* tarmoq xatosi — keyingi safar */
  }
}

/** Kirish oynasini ochish so'rovi (istalgan komponentdan) */
export const requestLogin = (reason?: string) => window.dispatchEvent(new CustomEvent('davo:login', { detail: reason }));
