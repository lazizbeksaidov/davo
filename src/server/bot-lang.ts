// Bot tili. Bot doim o'zbekcha boshlaydi; boshqa tilga faqat foydalanuvchi o'zi tanlaganda o'tadi
// (salomlashuv, advokat oqimi va advokat so'rovi ostidagi til tugmalari yoki /til buyrug'i). Telegram ilovasining tili (language_code)
// hisobga olinmaydi: O'zbekistonda ko'pchilikning Telegrami inglizcha yoki ruscha turadi, lekin ular bot bilan o'zbekcha gaplashadi.
// Savolga javob tili bunga bog'liq emas: Davo odam qaysi tilda yozsa, o'sha tilda javob beradi (./bot-chat.ts).
import { asLang, type Lang } from '../domain/lang.js';
import { dbHealthy, getDb } from './store.js';

/** Til o'qilishi shuncha kutiladi: bu o'qish har bir yangilanish oldida turadi — baza osilib qolsa ham javob ushlanib qolmasin */
const READ_MS = 1_500;

/** Shu yangilanishdagi foydalanuvchi tili. Har yangilanish boshida bazadan qayta o'qiladi: boshqa serverda tanlangan til ham darhol ko'rinadi. */
const current = new Map<number, Lang>();

/** Foydalanuvchi tili: o'zi tanlagani, tanlamagan bo'lsa o'zbekcha. `primeLang` dan keyin chaqiriladi. */
export const botLang = (id: number | undefined): Lang => (id === undefined ? undefined : current.get(id)) ?? 'uz';

/**
 * Bazadagi tanlov (accounts/<id>.langPick); tanlanmagan bo'lsa o'zbekcha. Baza ulanmagan yoki javob bermasa — undefined.
 * `lang` maydoniga qaralmaydi: unda Telegram ilovasi tilidan olingan eski qiymat qolgan bo'lishi mumkin — u tanlov emas.
 */
async function storedPick(id: number): Promise<Lang | undefined> {
  // Baza hozirgina javob bermagan (store.ts uzgichi): o'qilmaydi — oxirgi ma'lum til ishlatiladi
  if (!dbHealthy()) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const d = await getDb();
    if (!d) return undefined;
    const read = d.doc(`accounts/${id}`).get();
    // Kechikkan o'qish xatosi javobdan keyin «ushlanmagan xato» bo'lib chiqmasin
    read.catch(() => {});
    const snap = await Promise.race([read, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), READ_MS)))]);
    return snap ? (asLang(snap.data()?.langPick) ?? 'uz') : undefined;
  } catch (e) {
    console.error('bot lang', String(e).slice(0, 120));
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Yangilanish boshida: tanlangan tilni o'qiydi. Baza ulanmagan yoki javob bermasa — oxirgi ma'lum til, u ham bo'lmasa o'zbekcha. */
export async function primeLang(id: number): Promise<Lang> {
  const lang = await storedPick(id);
  if (!lang) return botLang(id);
  if (current.size > 5000) current.clear();
  current.set(id, lang);
  return lang;
}

/**
 * Boshqa odamga boradigan xabar tili (shu yangilanishni u yubormagan: admin tasdiqlagan advokat, do'stini taklif qilgan odam) —
 * uning o'zi tanlagani; tanlamagan bo'lsa o'zbekcha. Bazani o'qib bo'lmasa — oxirgi ma'lum tili, u ham bo'lmasa o'zbekcha.
 */
export async function langFor(id: number): Promise<Lang> {
  return (await storedPick(id)) ?? botLang(id);
}

/**
 * Foydalanuvchi tilni tanladi: darhol kuchga kiradi va hisobga yoziladi. `lang` ham birga yangilanadi — eski maydon tanlovga zid bo'lib qolmasin.
 * Yozuv READ_MS dan ortiq kutilmaydi: baza osilib qolsa ham salomlashuv yangi tilda darhol chiqadi (til shu server xotirasida turibdi)
 */
export async function pickLang(id: number, lang: Lang): Promise<void> {
  current.set(id, lang);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const d = await getDb();
    if (!d || !dbHealthy()) return;
    const write = d.doc(`accounts/${id}`).set({ langPick: lang, lang }, { merge: true });
    write.catch((e) => console.error('bot lang save', String(e).slice(0, 120)));
    await Promise.race([write.catch(() => {}), new Promise<void>((resolve) => (timer = setTimeout(resolve, READ_MS)))]);
  } catch (e) {
    console.error('bot lang save', String(e).slice(0, 120));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Til tugmalari qaysi oynada turgani: tanlangach o'sha oyna yangi tilda qayta yuboriladi (lawyer — advokat oqimi, need — advokat so'rovi).
 * Belgisiz tugma (salomlashuv, /til) — salomlashuv yangi tilda.
 */
export type LangContext = 'lawyer' | 'need';
export const LANG_CB_RE = /^lang:(uz|ru|en)(?::(lawyer|need))?$/;
/** Til tugmalari: har biri o'z tilida yozilgan */
const LANG_NAMES: [Lang, string][] = [['uz', "🇺🇿 O'zbekcha"], ['ru', '🇷🇺 Русский'], ['en', '🇬🇧 English']];
export const langRow = (ctx?: LangContext) => LANG_NAMES.map(([lang, text]) => ({ text, callback_data: `lang:${lang}${ctx ? `:${ctx}` : ''}` }));
export const LANG_ASK = 'Tilni tanlang · Выберите язык · Choose a language';
export const LANG_DONE: Record<Lang, string> = { uz: "Til: o'zbekcha ✅", ru: 'Язык: русский ✅', en: 'Language: English ✅' };

/** Sinovlar uchun */
export const resetBotLang = () => current.clear();
