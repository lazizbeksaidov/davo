// Bot tili. Bot doim o'zbekcha boshlaydi; boshqa tilga faqat foydalanuvchi o'zi tanlaganda o'tadi
// (salomlashuv ostidagi til tugmalari yoki /til buyrug'i). Telegram ilovasining tili (language_code) hisobga olinmaydi:
// O'zbekistonda ko'pchilikning Telegrami inglizcha yoki ruscha turadi, lekin ular bot bilan o'zbekcha gaplashadi.
// Savolga javob tili bunga bog'liq emas: Davo odam qaysi tilda yozsa, o'sha tilda javob beradi (./bot-chat.ts).
import { asLang, type Lang } from '../domain/lang.js';
import { getDb } from './store.js';

/** Shu yangilanishdagi foydalanuvchi tili. Har yangilanish boshida bazadan qayta o'qiladi: boshqa serverda tanlangan til ham darhol ko'rinadi. */
const current = new Map<number, Lang>();

/** Foydalanuvchi tili: o'zi tanlagani, tanlamagan bo'lsa o'zbekcha. `primeLang` dan keyin chaqiriladi. */
export const botLang = (id: number | undefined): Lang => (id === undefined ? undefined : current.get(id)) ?? 'uz';

/** Yangilanish boshida: tanlangan tilni o'qiydi (accounts/<id>.langPick). Baza ulanmagan yoki javob bermasa — oxirgi ma'lum til, u ham bo'lmasa o'zbekcha. */
export async function primeLang(id: number): Promise<Lang> {
  try {
    const d = await getDb();
    if (!d) return botLang(id);
    const lang = asLang((await d.doc(`accounts/${id}`).get()).data()?.langPick) ?? 'uz';
    if (current.size > 5000) current.clear();
    current.set(id, lang);
    return lang;
  } catch (e) {
    console.error('bot lang', String(e).slice(0, 120));
    return botLang(id);
  }
}

/** Foydalanuvchi tilni tanladi: darhol kuchga kiradi va hisobga yoziladi (`lang` — boshqa xabarlar, masalan advokatga bildirishnoma, shu tilda borishi uchun) */
export async function pickLang(id: number, lang: Lang): Promise<void> {
  current.set(id, lang);
  try {
    const d = await getDb();
    if (d) await d.doc(`accounts/${id}`).set({ langPick: lang, lang }, { merge: true });
  } catch (e) {
    console.error('bot lang save', String(e).slice(0, 120));
  }
}

export const LANG_CB_RE = /^lang:(uz|ru|en)$/;
/** Til tugmalari: har biri o'z tilida yozilgan */
export const langRow = () => [
  { text: "🇺🇿 O'zbekcha", callback_data: 'lang:uz' },
  { text: '🇷🇺 Русский', callback_data: 'lang:ru' },
  { text: '🇬🇧 English', callback_data: 'lang:en' },
];
export const LANG_ASK = 'Tilni tanlang · Выберите язык · Choose a language';
export const LANG_DONE: Record<Lang, string> = { uz: "Til: o'zbekcha ✅", ru: 'Язык: русский ✅', en: 'Language: English ✅' };

/** Sinovlar uchun */
export const resetBotLang = () => current.clear();
