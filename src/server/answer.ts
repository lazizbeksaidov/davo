// Savolga javob: sayt (/api/agent) va Telegram bot bir xil mantiqdan foydalanadi.
import { fallbackAgent, SUBMIT_TO } from '../agent/fallback.js';
import { executeTool, PRO_ONLY, type Action } from '../agent/tools.js';
import { chatLang, type Lang } from '../domain/lang.js';
import { runAgent, type ChatTurn } from './llm.js';
import { maskPII } from './pii.js';

export interface OpenTool {
  kind: string;
  id: string;
  values?: Record<string, unknown>;
}

// Bitta so'rovning narxi cheklangan bo'lishi kerak: suhbat tarixi har model chaqiruvida to'liq qayta yuboriladi (bitta savolda 4 martagacha)
const MAX_TURNS = 10;
// "Qayerga topshiraman?" savoli (uch tilda). So'zning o'zi emas, savol shakli qidiriladi: "The shop where I bought..." kabi gaplar bunga kirmaydi.
const ASKS_WHERE = /qa(?:y)?erga|topshir(?:a|sa|ish|il)|(^|[^а-яё])куда\s+(?:[а-яё]+\s+){0,2}(подать|подавать|обращаться|обратиться|нести|отправить|отправлять|сдать|сдавать|идти)|\bwhere (do|can|should|must) (i|we) (?:need to |have to )?(submit|file|send|take|bring|go|apply|hand|lodge)|\bwhere to (submit|file|send|go|apply)|\bhow (do|can|should) (i|we) (submit|file|send)/;
/** Bitta navbat shu uzunlikkacha o'qiladi: bot uzunroq matnda «faqat boshini o'qidim» deydi */
export const TURN_MAX_LEN = 1200;
const MAX_LEN = TURN_MAX_LEN;

/** Kiruvchi yozishmani tozalaydi: faqat matnli navbatlar, oxirgi 10 tasi (har biri 1200 belgigacha), shaxsiy identifikatorlar yashirilgan */
export function cleanTurns(raw: unknown): ChatTurn[] {
  return (Array.isArray(raw) ? (raw as ChatTurn[]) : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: maskPII(m.text.slice(0, MAX_LEN)) }));
}

/** Pullik vosita PRO bo'lmagan foydalanuvchiga ochilganmi (bot va sayt qulf tugmasini ko'rsatishi uchun) */
export const lockedFor = (actions: Action[], pro: boolean) => !pro && actions.some((a) => a.type === 'open_calculator' && a.id === 'tatil');

/**
 * Ikkinchi himoya qatlami: vosita o'zi hisoblamaydi (executeTool, pro: false), bu yerda esa javob matni ham almashtiriladi —
 * model yoki zaxira yo'l qulflangan vosita haqida boshqa gap aytgan bo'lsa ham foydalanuvchi faqat obuna haqidagi gapni ko'radi.
 */
function gate<T extends { reply: string; actions: Action[] }>(out: T, lang: Lang, pro: boolean): T {
  if (!lockedFor(out.actions, pro)) return out;
  return { ...out, reply: PRO_ONLY[lang], actions: out.actions.map((a) => (a.type === 'open_calculator' && a.id === 'tatil' ? { ...a, values: {} } : a)) };
}

export interface Answer {
  reply: string;
  actions: Action[];
  source: 'llm' | 'fallback';
  lang: Lang;
  /** Model javob bermadi va zaxira yo'l ham hech qanday vosita ochmadi: `reply` — «hozir javob bera olmayman» degan halol gap (bu javob emas) */
  unavailable?: true;
}

/**
 * Nega modelsiz javob berilyapti: `down` — model javob bermadi (vaqtincha); `daily` — bugungi umumiy javoblar chegarasi tugagan (ertagacha);
 * `address` — tizimga kirmaganlarning bepul savollari (shu tarmoq ulushi yoki mehmonlar jami) bugunga tugagan; Telegram orqali kirgan odamga qo'llanmaydi.
 */
export type OfflineReason = 'down' | 'daily' | 'address';

// Zaxira yo'l hech narsa topmaganda «muammoingizni aytib bering» deyish aldash bo'lardi: odam aytib bo'lgan, javob bera olmayotgan — biz
const SORRY: Record<OfflineReason, Record<Lang, string>> = {
  down: {
    uz: 'Hozir javob bera olmayapman. Bir necha daqiqadan keyin qayta yozing — kalkulyatorlar va arizalar ilovada ishlayapti.',
    ru: 'Сейчас я не могу ответить. Напишите ещё раз через несколько минут — калькуляторы и заявления в приложении работают.',
    en: 'I cannot answer right now. Please write again in a few minutes — the calculators and document templates in the app still work.',
  },
  daily: {
    uz: 'Bugungi javoblar chegarasi tugadi. Ertaga yana javob beraman — kalkulyatorlar va arizalar ilovada ishlayapti.',
    ru: 'Лимит ответов на сегодня исчерпан. Завтра я снова отвечу — калькуляторы и заявления в приложении работают.',
    en: 'Today’s answer limit is used up. I will answer again tomorrow — the calculators and document templates in the app still work.',
  },
  address: {
    uz: 'Tizimga kirmasdan beriladigan bugungi bepul savollar tugadi. Telegram orqali kirsangiz, yana javob beraman — kalkulyatorlar va arizalar ilovada ishlayapti.',
    ru: 'Бесплатные вопросы без входа на сегодня закончились. Войдите через Telegram, и я снова отвечу — калькуляторы и заявления в приложении работают.',
    en: 'Free questions without signing in are used up for today. Sign in with Telegram and I will answer again — the calculators and document templates in the app still work.',
  },
};

// Zaxira yo'lning gaplari o'zbekcha (kalit so'zlar, maydon nomlari, hisob izohi). Rus va ingliz tilidagi odam o'zbekcha javob olmasin
// (ovozli savolda u boshqa tildagi ovoz bilan o'qilardi): nima ochilgani uning tilida aytiladi, qiymatlarni vositaning o'zi ko'rsatadi
const OPENED: Record<Exclude<Lang, 'uz'>, Record<'service' | 'document' | 'calculator', string>> = {
  ru: {
    service: 'Готовое заявление подаётся через этот официальный сайт.',
    document: 'Открыл черновик заявления. Если каких-то данных не хватает, напишите их — я заполню.',
    calculator: 'Открыл калькулятор. Если каких-то данных не хватает, напишите их — я посчитаю.',
  },
  en: {
    service: 'You submit the finished application through this official website.',
    document: 'I opened a draft of the application. If any details are missing, tell me and I will fill them in.',
    calculator: 'I opened the calculator. If any details are missing, tell me and I will calculate.',
  },
};
function inLang<T extends { reply: string; actions: Action[] }>(out: T, lang: Lang): T {
  const a = out.actions[0];
  if (lang === 'uz' || !a) return out;
  return { ...out, reply: OPENED[lang][a.type === 'open_service' ? 'service' : a.type === 'draft_document' ? 'document' : 'calculator'] };
}

const langOf = (messages: ChatTurn[], preferred?: Lang) => chatLang(messages.filter((m) => m.role === 'user').map((m) => m.text), preferred);
// Qulflangan vosita "ochiq vosita" sifatida modelga aytilmaydi: aks holda model uni har xabarda qayta chaqiraverardi
const visible = (ws: OpenTool | undefined, pro: boolean) => (!pro && ws?.kind === 'calculator' && ws.id === 'tatil' ? undefined : ws);

function offline(messages: ChatTurn[], ws: OpenTool | undefined, lang: Lang, pro: boolean, why: OfflineReason): Answer {
  const userText = messages.filter((m) => m.role === 'user').map((m) => m.text).join('. ');
  const out = gate(inLang(fallbackAgent(userText, messages[messages.length - 1].text, ws), lang), lang, pro);
  if (out.actions.length) return { ...out, source: 'fallback', lang };
  return { reply: SORRY[why][lang], actions: [], source: 'fallback', lang, unavailable: true };
}

/**
 * Modelsiz javob (pulsiz): kalit so'zlar bo'yicha kalkulyator yoki arizani ochadi; hech biri mos kelmasa — halol «javob bera olmayapman».
 * Kunlik umumiy chegara tugaganda sayt 429 o'rniga shuni qaytaradi: asosiy vositalar ishlashda davom etadi.
 */
export function answerOffline(messages: ChatTurn[], ws?: OpenTool, preferred?: Lang, pro = false, why: OfflineReason = 'down'): Answer {
  return offline(messages, visible(ws, pro), langOf(messages, preferred), pro, why);
}

export async function answer(messages: ChatTurn[], ws?: OpenTool, preferred?: Lang, pro = false): Promise<Answer> {
  const lang = langOf(messages, preferred);
  ws = visible(ws, pro);
  const context = ws?.id
    ? `\n\nHozir ekranda ochiq: ${ws.kind} "${ws.id}", maydonlar: ${maskPII(JSON.stringify(ws.values || {})).slice(0, 1500)}. Yangi ma'lumot kelsa, shu vositani yangi qiymatlar bilan qayta chaqir.`
    : '';
  const last = messages[messages.length - 1].text;
  try {
    const out = await runAgent(messages, context, ws?.id ? { id: ws.id, values: ws.values } : undefined, lang, pro);
    // Model "qayerga topshiraman" savoliga faqat matn bilan javob bergan bo'lsa — xizmat oynasini kod ochadi.
    // Model shu navbatda o'zi biror vosita chaqirgan bo'lsa (masalan, arizani to'ldirishda davom etsa), ustiga oyna ochilmaydi.
    // Talabnoma va pretenziya (zakalat, ish haqi, sotuvchiga) sudga topshirilmaydi: ular uchun sud oynasi ochilmaydi
    if (ws?.kind === 'document' && ASKS_WHERE.test(last.toLowerCase()) && !out.actions.length && SUBMIT_TO[ws.id]) {
      const r = executeTool('open_service', { id: SUBMIT_TO[ws.id] });
      if (r.action) out.actions.push(r.action);
    }
    if (!out.reply && !out.actions.length) throw new Error('empty');
    return { ...gate(out, lang, pro), source: 'llm', lang };
  } catch (e) {
    console.error('agent llm failed:', String(e).slice(0, 300));
    return offline(messages, ws, lang, pro, 'down');
  }
}
