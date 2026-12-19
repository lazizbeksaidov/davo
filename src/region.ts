// Fuqaroning hududi. Kirishda so'ralmaydi: advokat kerak bo'lgan paytda bir marta so'raladi va eslab qolinadi — ro'yxatda shu hududdagi
// advokatlar birinchi turadi, so'rov ham avval ularga boradi. Tanlov shu qurilmada saqlanadi (hisobdan chiqilganda ham qoladi: u qurilmaniki)
// va Telegram orqali kirilgan bo'lsa hisobga ham yoziladi — bot va boshqa qurilma ham shu hududni biladi.
// account.ts bilan bir-birini import qiladi: ikkalasi ham ikkinchisini faqat chaqiruv paytida ishlatadi (yuklanishda emas), shuning uchun xavfsiz.
import { useSyncExternalStore } from 'react';
import { getAccount, useAccount } from './account';
import { api } from './analytics';
import { regionKey } from './domain/lawyers';

const KEY = 'davo_region';
/** Hisobga hali yetib bormagan tanlov belgisi. Qiymati — qaysi hisobniki (Telegram ID): boshqa hisob bilan kirilsa, unga tegishli emas */
const UNSENT = 'davo_region_unsent';
/**
 * Qurilmadagi qiymat qaysi hisobniki (Telegram ID): shu hisob bilan tasdiqlangan yoki kirilgan holda tanlangan. Yo'q — kirmasdan tanlangan.
 * Hisobda hudud yo'q bo'lsa, faqat kirmasdan tanlangan qiymat hisobga yoziladi (regionSync, 3-holat)
 */
const FROM = 'davo_region_from';
/** Hisobga yozish shuncha vaqtda javob bermasa to'xtatiladi (tanlov qurilmada qoladi, keyinroq qayta yuboriladi) */
const SEND_TIMEOUT_MS = 12_000;
const deadline = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(SEND_TIMEOUT_MS) : undefined);

/** Brauzer saqlashga ruxsat bermasa (masalan, cookie taqiqlangan oynada), qiymat sahifa ochiq turguncha xotirada turadi */
const memory = new Map<string, string | null>();
function load(key: string): string | null {
  if (memory.has(key)) return memory.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

const subs = new Set<() => void>();
/**
 * Shu qurilmada hudud tanlanganda va hisobga yozish tugaganda oshadi. Yo'lda turgan `me` javobi shundan keyin kelsa, undagi qiymat
 * eskirgan bo'lishi mumkin: u odamning hozirgina qilgan tanlovini bosib ketmasligi kerak
 */
let epoch = 0;

/** Saqlangan hudud. Ro'yxatda yo'q qiymat (qo'lda yozilgan yoki eski versiyadan qolgan) hisobga olinmaydi */
export const getRegion = (): string | null => regionKey(load(KEY));

function keep(region: string | null) {
  save(KEY, region);
  subs.forEach((f) => f());
}

/** Qurilmadagi qiymat kimniki: guest — kirmasdan tanlangan; mine — shu hisobniki; other — shu qurilmada kirgan boshqa hisobniki */
export type RegionOrigin = 'guest' | 'mine' | 'other';

/**
 * Qurilmadagi tanlov va hisobdagi hududni moslash (sof funksiya, tests/region.test.ts). local — shu qurilmada saqlangani; unsent — u hali
 * hisobga yetib bormagan; server — `me` javobidagisi; origin — qurilmadagi qiymat kimniki. keep — qurilmada qoladigan qiymat;
 * send — hisobga yoziladigani (yo'q bo'lsa hech narsa yuborilmaydi)
 */
export function regionSync(local: string | null, unsent: boolean, server: string | null, origin: RegionOrigin): { keep: string | null; send?: string | null } {
  const mine = regionKey(local);
  const theirs = regionKey(server);
  // 1. Shu qurilmadagi tanlov hali yetib bormagan — u eng yangisi. Server allaqachon shuni bilsa (javob yo'lda yo'qolgan), qayta yozilmaydi
  if (unsent) return theirs === mine ? { keep: mine } : { keep: mine, send: mine };
  // 2. Hisobda boshqa hudud: odam uni botda yoki boshqa qurilmada tanlagan — o'shanisi olinadi
  if (theirs !== null && theirs !== mine) return { keep: theirs };
  if (theirs === null && mine !== null) {
    // 3. Hisobda hudud yo'q, qurilmada kirishdan oldin tanlangani bor — hisobga yoziladi
    if (origin === 'guest') return { keep: mine, send: mine };
    // Qurilmadagisi shu hisobniki edi — demak boshqa joyda olib tashlangan: qayta tiriltirilmaydi. Boshqa hisobniki bo'lsa (bitta telefonda
    // oila a'zolari) — bu hisobga o'tkazilmaydi: u hudud bu odam tanlamagan joyni advokatlarga ko'rsatardi
    return { keep: null };
  }
  return { keep: mine };
}

type Sent = 'done' | 'later';
/** Hisobga yozadi. done — server qabul qildi yoki qiymatni rad etdi (qayta yuborishdan foyda yo'q); later — keyinroq qayta urinish kerak */
async function post(session: string, region: string | null): Promise<Sent> {
  try {
    // Sessiya tanada boradi (server shuni tekshiradi); sarlavhadagisi faqat so'rovlar chegarasi uchun
    const res = await api('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'region', session, region }), signal: deadline() });
    if (res.status === 400) return 'done';
    const j: unknown = res.ok ? await res.json().catch(() => null) : null;
    return j && typeof j === 'object' && (j as { ok?: unknown }).ok === true ? 'done' : 'later';
  } catch {
    return 'later';
  }
}

async function flush() {
  // Javob kelguncha odam yana tanlasa, keyingi aylanishda eng oxirgisi yuboriladi. Aylanishlar soni cheklangan: tarmoq bilan cheksiz aylanib qolmaydi
  for (let round = 0; round < 4; round++) {
    const acc = getAccount();
    if (!acc || load(UNSENT) !== String(acc.id)) return;
    const region = getRegion();
    const out = await post(acc.session, region);
    epoch++;
    // Yetib bormadi: belgi turadi, keyingi hisob yangilanishida (ilova qayta ochilganda yoki oynaga qaytilganda) qayta yuboriladi
    if (out === 'later') return;
    if (getRegion() === region && load(UNSENT) === String(acc.id)) return save(UNSENT, null);
  }
}

let pushing: Promise<void> | undefined;
let pushAgain = false;
/** Belgilangan tanlovni hisobga yuboradi. Bir vaqtda bitta so'rov: ketma-ket tanlovlar serverga aralash tartibda yetib, eskisi oxirgisining ustidan yozmasin */
function push() {
  if (pushing) {
    pushAgain = true;
    return;
  }
  pushing = flush().finally(() => {
    pushing = undefined;
    if (!pushAgain) return;
    pushAgain = false;
    push();
  });
}

/**
 * Hududni tanlaydi (null — tanlovni olib tashlaydi). Ro'yxatda yo'q qiymat e'tiborsiz qoladi. Kirilgan bo'lsa hisobga ham yoziladi —
 * ekran buni kutmaydi va xato ko'rsatilmaydi: yetib bormasa, keyingi hisob yangilanishida qayta yuboriladi
 */
export function setRegion(region: string | null) {
  if (region !== null && !regionKey(region)) return;
  const acc = getAccount();
  if (region === getRegion()) {
    // O'sha tanlovning o'zi: faqat avval yetib bormagan bo'lsa yana bir urinib ko'riladi
    if (acc && load(UNSENT) === String(acc.id)) push();
    return;
  }
  epoch++;
  keep(region);
  // Kirilmagan: tanlov qurilmada qoladi, kirilgach hisobga o'tadi (regionSync, 3-holat)
  if (!acc) return save(FROM, null);
  save(FROM, String(acc.id));
  save(UNSENT, String(acc.id));
  push();
}

/**
 * `me` so'rovidan oldin chaqiriladi (account.ts, refreshAccount) va javobni oladigan funksiyani qaytaradi. So'rov yo'lda turganda shu qurilmada
 * hudud tanlangan yoki hisobga yozilgan bo'lsa, javobdagi qiymat eskirgan bo'lishi mumkin — u holda bu safar hech narsa qilinmaydi
 */
export function regionWatch(): (answer: object, accountId: number) => void {
  const at = epoch;
  const apply = (answer: object, accountId: number) => {
    // Javobda hudud maydoni yo'q — eski server: hech narsa o'zgartirilmaydi va yuborilmaydi
    if (at !== epoch || pushing || !Object.hasOwn(answer, 'region')) return;
    const id = String(accountId);
    // Boshqa hisobning yetib bormagan belgisi tashlanadi: u hisob qaytib kirganda qurilmadagi (endi boshqa odamniki bo'lgan) qiymatni yubormasin
    const mark = load(UNSENT);
    if (mark !== null && mark !== id) save(UNSENT, null);
    const unsent = mark === id;
    const from = load(FROM);
    const plan = regionSync(getRegion(), unsent, regionKey((answer as { region?: unknown }).region), from === null ? 'guest' : from === id ? 'mine' : 'other');
    if (plan.keep !== getRegion()) keep(plan.keep);
    // Endi qurilmadagi qiymat shu hisobniki: hisobdagi bilan teng yoki unga yozilmoqda
    save(FROM, id);
    if (plan.send === undefined) {
      if (unsent) save(UNSENT, null);
      return;
    }
    save(UNSENT, id);
    push();
  };
  return (answer, accountId) => {
    apply(answer, accountId);
    settle();
  };
}

/**
 * Sahifa ochilgandagi birinchi `me` javobi keldimi (yoki kutish vaqti tugadimi). Shungacha «Advokat» bo'limi hududga bog'liq qismni chizmaydi:
 * hisobdagi hudud kechikib kelsa, tugma va ro'yxat ko'z oldida sakrab, bosilgan joy boshqa advokatga tushib qolmasin
 */
const SETTLE_MS = 1500;
let settled = false;
const settledSubs = new Set<() => void>();
function settle() {
  if (settled) return;
  settled = true;
  settledSubs.forEach((f) => f());
}
// Brauzerda sahifa yuklanishidan boshlab hisoblanadi (testlarda window yo'q — taymer qo'yilmaydi)
if (typeof window !== 'undefined') setTimeout(settle, SETTLE_MS);

/** Hududni ishonch bilan ko'rsatsa bo'ladimi: kirilmagan bo'lsa — darhol; kirilgan bo'lsa — hisob javobidan keyin yoki ko'pi bilan 1,5 soniyada */
export function useRegionSettled(): boolean {
  const signedIn = useAccount() !== null;
  const done = useSyncExternalStore(
    (f) => {
      settledSubs.add(f);
      return () => settledSubs.delete(f);
    },
    () => settled,
  );
  return !signedIn || done;
}

export function useRegion(): string | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getRegion,
  );
}
