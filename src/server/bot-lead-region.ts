// Advokat so'rovidagi hudud qadami (fuqaro uchun): bot hududni bir marta so'raydi va hisobda eslab qoladi — so'rov avval shu hududdagi
// advokatlarga boradi (./leads.ts, pickLawyers). Bu faylda qadamning matnlari, hudud nomlari, tugmalari va tugma bosilgandagi qaror;
// suhbatning o'zi (javob va xabarlar) — ./bot-leads.ts.
import type { Lang } from '../domain/lang.js';
import { LAW_REGIONS } from '../domain/lawyers.js';
import { live, type Change, type Stored } from './bot-lead-draft.js';
import { langRow } from './bot-lang.js';

/** Tugmalar: lead:rg:<0..13> — hudud; lead:rg:skip — hududsiz davom etish; lead:rg — tavsif oynasida ro'yxatni ochish; lead:rg:back — yopish */
export const REGION_CB = { pick: (i: number) => `lead:rg:${i}`, skip: 'lead:rg:skip', list: 'lead:rg', back: 'lead:rg:back' } as const;

export type RegionTap = { kind: 'pick'; region: string } | { kind: 'skip' | 'list' | 'back' | 'bad' };

/**
 * Tugma ma'lumotini o'qiydi; hudud tugmasi bo'lmasa — null. `lead:rg:` bilan boshlanib, tanilmagan qiymat (ro'yxatda yo'q raqam, buzilgan
 * yozuv) — 'bad': u begona tugma deb o'tkazib yuborilmaydi, bosgan odam tushunarli javob oladi.
 */
export function regionTap(data: string | undefined): RegionTap | null {
  if (data === REGION_CB.list) return { kind: 'list' };
  if (!data?.startsWith(`${REGION_CB.list}:`)) return null;
  const tail = data.slice(REGION_CB.list.length + 1);
  if (tail === 'skip' || tail === 'back') return { kind: tail };
  // Faqat tugmada yozilgan ko'rinish: «07», «1e1», «-1» kabi yozuvlar raqam deb olinmaydi
  const region = /^(?:\d|1\d)$/.test(tail) ? LAW_REGIONS[Number(tail)] : undefined;
  return region ? { kind: 'pick', region } : { kind: 'bad' };
}

/** Hudud nomlari odam tanlagan tilda (LAW_REGIONS tartibida); o'zbekchasi — ro'yxatdagi qiymatning o'zi. Yozilishi ilovadagi tarjima bilan bir xil. */
const NAMES: Record<Exclude<Lang, 'uz'>, string[]> = {
  ru: ['г. Ташкент', 'Ташкентская область', 'Андижан', 'Бухара', 'Фергана', 'Джизак', 'Наманган', 'Навои', 'Кашкадарья', 'Каракалпакстан', 'Самарканд', 'Сырдарья', 'Сурхандарья', 'Хорезм'],
  en: ['Tashkent city', 'Tashkent region', 'Andijan', 'Bukhara', 'Fergana', 'Jizzakh', 'Namangan', 'Navoi', 'Kashkadarya', 'Karakalpakstan', 'Samarkand', 'Syrdarya', 'Surkhandarya', 'Khorezm'],
};
export const regionName = (region: string, lang: Lang): string => (lang === 'uz' ? undefined : NAMES[lang][LAW_REGIONS.indexOf(region)]) ?? region;

interface Texts {
  /** Savol va bir gaplik izoh: hudud nima uchun kerak. «Tugmani bosing» ataylab aytiladi: shu paytda yozilgan matn so'rov tavsifi bo'lib ketadi */
  ask: string;
  skip: string;
  /** Tavsif oynasidagi qator: hudud va u nima uchun kerakligi */
  line: (name: string) => string;
  /** Savolga javobdan keyingi oynadagi qisqa qator: izoh hozirgina savolda aytilgan, tepadagi xabarda tanlov turibdi */
  brief: (name: string) => string;
  /** Savol xabari tanlovdan keyin: tugmalar o'rnida */
  picked: (name: string) => string;
  change: string;
  back: string;
  /** Tugma javoblari: hudud allaqachon tanlangan (takroriy bosish), oyna eskirgan (hududi saqlangan / saqlanmagan), ro'yxatda yo'q hudud */
  chosen: (name: string) => string;
  old: (name: string) => string;
  gone: string;
  bad: string;
}

export const REGION_T: Record<Lang, Texts> = {
  uz: {
    ask: "Qaysi hududdasiz? Tugmalardan birini bosing — so'rovingiz avval shu hududdagi advokatlarga boradi.",
    skip: "⏭ O'tkazib yuborish",
    line: (name) => `📍 Hududingiz: ${name} — so'rov avval shu hududdagi advokatlarga boradi.`,
    brief: (name) => `📍 Hududingiz: ${name}`,
    picked: (name) => `📍 Hudud: <b>${name}</b> ✅`,
    change: "📍 Hududni o'zgartirish",
    back: '⬅️ Orqaga',
    chosen: (name) => `Hudud tanlangan: ${name}`,
    old: (name) => `Bu oyna eskirgan. Saqlangan hududingiz: ${name} — keyingi so'rovda uni o'zgartirishingiz mumkin.`,
    gone: "Bu oyna eskirgan. Hududni keyingi so'rovda tanlashingiz mumkin.",
    bad: "Bunday hudud yo'q. Ro'yxatdagi tugmalardan birini bosing.",
  },
  ru: {
    ask: 'В каком вы регионе? Нажмите кнопку — запрос сначала получат адвокаты этого региона.',
    skip: '⏭ Пропустить',
    line: (name) => `📍 Ваш регион: ${name} — запрос сначала получат адвокаты этого региона.`,
    brief: (name) => `📍 Ваш регион: ${name}`,
    picked: (name) => `📍 Регион: <b>${name}</b> ✅`,
    change: '📍 Изменить регион',
    back: '⬅️ Назад',
    chosen: (name) => `Регион уже выбран: ${name}`,
    old: (name) => `Это окно устарело. Ваш сохранённый регион: ${name} — его можно изменить при следующем запросе.`,
    gone: 'Это окно устарело. Регион можно выбрать при следующем запросе.',
    bad: 'Такого региона нет. Нажмите одну из кнопок в списке.',
  },
  en: {
    ask: 'Which region are you in? Tap a button — your request goes to lawyers in that region first.',
    skip: '⏭ Skip',
    line: (name) => `📍 Your region: ${name} — the request goes to lawyers in this region first.`,
    brief: (name) => `📍 Your region: ${name}`,
    picked: (name) => `📍 Region: <b>${name}</b> ✅`,
    change: '📍 Change region',
    back: '⬅️ Back',
    chosen: (name) => `Region already chosen: ${name}`,
    old: (name) => `This prompt has expired. Your saved region: ${name} — you can change it with your next request.`,
    gone: 'This prompt has expired. You can choose a region with your next request.',
    bad: 'There is no such region. Tap one of the buttons in the list.',
  },
};

/** 14 ta hudud, qatoriga ikkitadan */
const regionRows = (lang: Lang) =>
  LAW_REGIONS.reduce<{ text: string; callback_data: string }[][]>((rows, region, i) => {
    const button = { text: regionName(region, lang), callback_data: REGION_CB.pick(i) };
    if (i % 2) rows[rows.length - 1].push(button);
    else rows.push([button]);
    return rows;
  }, []);

/**
 * Hudud savoli ostidagi tugmalar: hududlar, «O'tkazib yuborish» va til. Til qatori shu yerda ham kerak: havola bilan kelgan odam botni
 * o'zbekcha ko'radi va birinchi ko'rgan xabari — shu savol.
 */
export const regionAskKeyboard = (lang: Lang) => ({ inline_keyboard: [...regionRows(lang), [{ text: REGION_T[lang].skip, callback_data: REGION_CB.skip }], langRow('need')] });

/** Tavsif oynasida ochiladigan ro'yxat: hududlar va «Orqaga» (oynaning o'z tugmalari qaytadi) */
export const regionListKeyboard = (lang: Lang) => ({ inline_keyboard: [...regionRows(lang), [{ text: REGION_T[lang].back, callback_data: REGION_CB.back }]] });

/**
 * Hudud tugmasidan keyin nima bo'ladi; `region` (skip, stale) — hisobdagi hudud, `live` — tavsif hali kutilyapti.
 * `close` (list) — ro'yxat shu oqimning boshqa xabarida ochiq qolgan edi: u xabarga oyna tugmalari qaytariladi
 */
export type RegionStep =
  | { kind: 'list'; area: string | null; close?: number }
  | { kind: 'back'; area: string | null }
  | { kind: 'skip'; area: string | null; region: string | null }
  | { kind: 'pick'; area: string | null; region: string; here: boolean }
  | { kind: 'stale'; live: boolean; region: string | null };

/**
 * Hudud tugmasi bo'yicha qaror va holatning yangi ko'rinishi (bot-lead-draft.ts, changeState tranzaksiyasi ichida — faqat hisoblaydi).
 * Tanlov faqat tavsif kutilayotgan paytda va faqat o'z joyida qabul qilinadi: hudud savoli javobsiz turgan bo'lsa yoki ro'yxat aynan shu
 * xabarda ochilgan bo'lsa. Ro'yxatdagi tanlovdan keyin ham ro'yxat shu xabarniki bo'lib qoladi: telefonda ro'yxat hali turgan paytda
 * bosilgan ikkinchi hudud (tuzatish) qabul qilinadi — oxirgisi qoladi; kechikkan «Orqaga» oyna tugmalarini qaytaradi, o'chirib yubormaydi.
 */
export function regionStep(tap: Exclude<RegionTap, { kind: 'bad' }>, s: Stored, msgId: number | undefined, now = Date.now()): Change<RegionStep> {
  const draft = live(s.draft);
  const area = draft?.area ?? null;
  const list = draft?.list !== undefined && draft.list === msgId ? draft.list : undefined;
  // Ro'yxat bir vaqtda faqat bitta xabarda ochiq: eslab qolinadigani — shu xabar. Oldingisi (ovoz tanilmaganda kelgan nusxa yoki asl
  // oyna) yopiladi — aks holda undagi tanlov qabul qilinmay, xabar tugmasiz qolardi. `list` faqat shu oqimniki: ask() uni har safar tozalaydi
  if (draft && tap.kind === 'list' && msgId !== undefined) {
    const close = draft.list !== undefined && draft.list !== msgId ? draft.list : undefined;
    return { out: { kind: 'list', area, ...(close !== undefined ? { close } : {}) }, draft: { ...draft, at: now, list: msgId } };
  }
  if (draft && tap.kind === 'back' && list !== undefined) return { out: { kind: 'back', area } };
  // Savol o'tkazib yuborildi: hisobga hech narsa yozilmaydi (savol keyingi so'rovda yana beriladi), shu so'rovda esa qaytmaydi
  if (draft?.pick && tap.kind === 'skip') return { out: { kind: 'skip', area, region: s.region }, draft: { area, at: now } };
  if (draft && tap.kind === 'pick' && (draft.pick || list !== undefined)) {
    const step = { kind: 'pick' as const, area, region: tap.region, here: list !== undefined };
    return { out: step, region: tap.region, draft: { area, at: now, ...(list !== undefined ? { list } : {}) } };
  }
  return { out: { kind: 'stale', live: !!draft, region: s.region } };
}
