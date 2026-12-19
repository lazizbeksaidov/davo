// Botning o'zida savol-javob: foydalanuvchi yozadi yoki ovozli xabar yuboradi — Davo xuddi saytdagidek javob beradi.
// Hisob kod bilan, tayyor ariza fayl bo'lib keladi, ovozli savolga "Amaki" ovozida javob qaytadi.
import { LAWYER_SAY, type Action } from '../agent/tools.js';
import { DOCUMENTS, docFileName, renderDocHtml } from '../domain/documents.js';
import { DISCLAIMER } from '../domain/legal.js';
import { SERVICES } from '../domain/services.js';
import { lawyerAreaOf } from '../domain/lawyers.js';
import { TURN_MAX_LEN, answer, answerOffline, cleanTurns, lockedFor, type OpenTool } from './answer.js';
import { adminIds, getAccount, hasPro } from './billing.js';
import type { ChatTurn } from './llm.js';
import { withinBudget, withinBudgetAs, type BudgetName } from './ratelimit.js';
import { synthesize, transcribe, type SttResult } from './speech.js';
import { dbHealthy, getDb, recordEvent, toshkentDay, incrementWindow } from './store.js';
import { GUIDE_LABELS, guideToText } from '../domain/guide.js';
import type { Lang } from '../domain/lang.js';
import { researchGuide } from './guide.js';
import { maskPII } from './pii.js';
import { APP_URL, MINI_APP_URL, tg, tgDownload } from './telegram.js';
import { botLang } from './bot-lang.js';

const STATE_TTL_MS = 24 * 3_600_000; // suhbat konteksti bir sutkadan keyin unutiladi
const KEEP_TURNS = 8;
// Kunlik limit: bepul tarifda 5 ta yozma va 3 ta ovozli savol
export const BOT_LIMITS = { free: { text: 5, voice: 3 }, pro: { text: 150, voice: 30 } };
const MAX_VOICE_SEC = 90;
// 90 soniyalik Telegram ovozli xabari 1 MB dan ancha kichik. Soniyani yuboruvchi o'zi aytadi — unga ishonib bo'lmaydi, hajm esa haqiqiy
const MAX_VOICE_BYTES = 1_000_000;
// Fayl sifatida yuborilgan audio (MP3, M4A) bir xil uzunlikda ancha katta: 80 soniya 128 kbit/s da ≈ 1,3 MB
const MAX_AUDIO_BYTES = 1_600_000;
/** Telegram ovozli xabari (ogg/opus) yoki boshqa audio fayl: hajm chegarasi shunga qarab */
export const voiceByteLimit = (mime?: string) => (/ogg|opus/i.test(mime ?? 'audio/ogg') ? MAX_VOICE_BYTES : MAX_AUDIO_BYTES);
// Kunlik limit bo'yicha faqat yetkazilgan javoblar sanaladi (suhbat holatida). Javobsiz qolgan urinish — model yoki xizmat ishlamadi,
// umumiy chegara tugagan, ovoz tanilmadi — limitni kamaytirmaydi. Urinishlarning o'zi ham sanaladi (atomar hisoblagich, takeTry) va
// limitdan shuncha ko'p bo'lishi mumkin: aks holda nosozlik paytida bitta hisob qayta-qayta yozib pullik xizmatlarni cheksiz chaqirardi
const SPARE = { text: 5, voice: 3, doc: 2 };
// Suhbat holatini o'qish va yozish shuncha kutiladi: baza sekin yoki kunlik chegarasi tugagan bo'lsa ham javob kechikmaydi.
// Hisob (tarif) uzoqroq kutiladi: o'qilmasa obunachi shu savolda bepul tarifdagidek ko'rinadi
const DB_WAIT_MS = 2_500;
const ACCOUNT_WAIT_MS = 4_000;

type Kind = 'text' | 'voice';
/** Kunlik limit turlari: yozma savol, ovozli savol, hujjat tahlili (./bot-docs.ts) */
export type QuotaKind = Kind | 'doc';

interface ChatState {
  messages: ChatTurn[];
  ws?: OpenTool;
  updated: number;
  day: string;
  text: number;
  voice: number;
  /** Bugun yetkazilgan hujjat tahlillari (./bot-docs.ts) */
  doc?: number;
}

/**
 * Bitta yangilanishga ajratilgan vaqt. Vercel funksiyani 60 soniyada to'xtatadi, api/telegram.ts esa 50 soniyada «javob bera olmadim» deydi.
 * Uzoq chaqiruvlar (tanish, model, ovoz, qo'llanma, tahlil) shu vaqtga sig'adigan qilib cheklanadi: odam jim qolgan botni emas, aniq xabarni ko'radi.
 * `answered` — odam shu yangilanishga javob oldi, kechikish xabari endi kerak emas.
 */
export interface Run {
  until: number;
  answered?: boolean;
}
export const newRun = (ms = 50_000): Run => ({ until: Date.now() + ms });
export const timeLeft = (run: Run) => run.until - Date.now();

/** `p` ni ko'pi bilan `ms` kutadi; ulgurmasa yoki xato bersa — `otherwise` (chaqiruvchi shu holatga o'z xabarini beradi) */
export function capped<R>(p: Promise<R>, ms: number, otherwise: R): Promise<R> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), Math.max(0, ms));
    p.then(resolve, (e) => (console.error('bot: chaqiruv xatosi', String(e).slice(0, 160)), resolve(otherwise))).finally(() => clearTimeout(timer));
  });
}

const fresh = (): ChatState => ({ messages: [], updated: Date.now(), day: toshkentDay(), text: 0, voice: 0, doc: 0 });

// ---------- sof funksiyalar (test qilinadi) ----------

/** Eski holatni tozalaydi: sutka o'tgan bo'lsa suhbat unutiladi, yangi kunda hisoblagichlar nolga tushadi */
export function normalize(s: ChatState | undefined, now = Date.now()): ChatState {
  if (!s) return fresh();
  const today = toshkentDay(now);
  const expired = now - (s.updated || 0) > STATE_TTL_MS;
  const kept = (n: number | undefined) => (s.day === today ? n || 0 : 0);
  return { messages: expired ? [] : s.messages || [], ws: expired ? undefined : s.ws, updated: now, day: today, text: kept(s.text), voice: kept(s.voice), doc: kept(s.doc) };
}

export const quotaLeft = (s: ChatState, kind: 'text' | 'voice', pro: boolean) => BOT_LIMITS[pro ? 'pro' : 'free'][kind] - s[kind];

/** Agent ochgan vositani botdagi "ochiq vosita"ga aylantiradi (qiymatlar ustma-ust qo'shiladi) */
export function applyActions(ws: OpenTool | undefined, actions: Action[]): OpenTool | undefined {
  let cur = ws;
  for (const a of actions) {
    if (a.type !== 'open_calculator' && a.type !== 'draft_document') continue;
    const kind = a.type === 'open_calculator' ? 'calculator' : 'document';
    const base = cur && cur.id === a.id ? cur.values || {} : {};
    cur = { kind, id: a.id, values: { ...base, ...a.values } };
  }
  return cur;
}

/** To'liq to'ldirilgan ariza (majburiy maydonlar bo'sh emas) */
export function readyDocument(ws: OpenTool | undefined) {
  if (ws?.kind !== 'document') return null;
  const doc = DOCUMENTS[ws.id];
  if (!doc) return null;
  const v = ws.values || {};
  return doc.fields.every((f) => f.optional || (v[f.key] !== undefined && String(v[f.key]).trim() !== '')) ? doc : null;
}

/** Sayt uchun yozilgan gaplarni chatga moslaydi (botda "ekran" yo'q) */
export function forChat(reply: string): string {
  return reply
    .replace(/qoralamasini ekranda ochdim/g, 'tayyorlashni boshladim')
    .replace(/vositasini ekranda ochdim/g, 'bo\'yicha hisoblab beraman')
    .replace("Ekranda tekshirib ko'ring: yuklab olishingiz yoki Telegram'ga yuborishingiz mumkin.", 'Faylni hozir yuboraman.')
    .replace(/Hujjat yuklash oynasini ochdim\. Rasm yoki PDF tanlang/g, 'Hujjat rasmini yoki PDF faylini shu yerga yuboring')
    .replace(/Открыл окно загрузки документа\. Выберите фото или PDF/g, 'Отправьте сюда фото или PDF документа')
    .replace(/I opened the upload window\. Choose a photo or PDF/g, 'Send a photo or PDF of the document here')
    .replace(LAWYER_SAY.uz, "Advokat kerak bo'lsa, pastdagi tugma bilan so'rov qoldiring yoki ilovadagi «Advokat» bo'limidan mos advokatga o'zingiz yozing.")
    .replace(LAWYER_SAY.ru, 'Если нужен адвокат, оставьте запрос кнопкой ниже или сами напишите подходящему адвокату из раздела «Адвокат» в приложении.')
    .replace(LAWYER_SAY.en, 'If you need a lawyer, leave a request with the button below or write to a suitable lawyer from the “Lawyer” section of the app yourself.')
    .replace(/[Ee]kranda /g, '');
}

// ---------- holat ----------

/** Bitta savol davomidagi holat: suhbat, tarif va odamning bot tili. `loaded: false` — holatni o'qib bo'lmadi (baza javob bermadi) */
export interface Session {
  s: ChatState;
  loaded: boolean;
  pro: boolean;
  lang: Lang;
}

/** Baza javob bermasa ham savol javobsiz qolmaydi: suhbat bo'sh holatdan boshlanadi, hisob o'qilmasa bepul tarif deb olinadi */
export async function openSession(tgId: number): Promise<Session> {
  const [st, acc] = await Promise.all([load(tgId), capped(getAccount(tgId), ACCOUNT_WAIT_MS, undefined)]);
  return { ...st, pro: await capped(hasPro(tgId, acc), ACCOUNT_WAIT_MS, false), lang: botLang(tgId) };
}

async function load(tgId: number): Promise<{ s: ChatState; loaded: boolean }> {
  const d = await getDb();
  const snap = d ? await capped(d.doc(`botChats/${tgId}`).get(), DB_WAIT_MS, null) : null;
  return snap ? { s: normalize(snap.data() as ChatState | undefined), loaded: true } : { s: fresh(), loaded: false };
}
/** Holatni saqlaydi. Xato yoki kechikish javobni to'xtatmaydi: saqlanmasa ham pullik chaqiruvlar soni urinishlar hisobi bilan cheklangan (takeTry) */
async function save(tgId: number, c: Session) {
  // O'qib bo'lmagan holat saqlanmaydi: aks holda bazadagi suhbat va hisoblagichlar ustidan bo'sh holat yozilardi.
  // Baza hozir javob bermayotgan bo'lsa (store.ts uzgichi) yozishga urinilmaydi: har javob 2,5 soniyaga kechikmasin
  const d = c.loaded && dbHealthy() ? await getDb() : null;
  if (!d) return;
  const s = c.s;
  // Pasport, JShShIR va karta raqamlari saqlanmaydi; yozuv bir sutkadan keyin o'chadi (expireAt — Firestore TTL maydoni)
  const messages = s.messages.slice(-KEEP_TURNS).map((m) => ({ role: m.role, text: maskPII(m.text) }));
  const write = d.doc(`botChats/${tgId}`).set({ ...s, ws: s.ws ?? null, messages, expireAt: new Date(Date.now() + STATE_TTL_MS) });
  const done = await capped(write.then(() => true), DB_WAIT_MS, false);
  // Bazada avtomatik o'chirish (TTL) yoqilmagan bo'lishi mumkin: muddati o'tgan suhbatlarni vaqti-vaqti bilan o'zimiz o'chiramiz
  if (done && Math.random() < 0.1) sweepExpired().catch(() => {});
}
/** Muddati o'tgan (bir sutkadan eski) bot suhbatlarini o'chiradi */
export async function sweepExpired(limit = 50): Promise<number> {
  const d = await getDb();
  if (!d) return 0;
  const old = await d.collection('botChats').where('expireAt', '<', new Date()).limit(limit).get();
  if (old.empty) return 0;
  const batch = d.batch();
  old.docs.forEach((x) => batch.delete(x.ref));
  await batch.commit();
  return old.size;
}

export async function resetChat(tgId: number) {
  const d = await getDb();
  // hisoblagichlar (kunlik limit) qoladi
  if (d) await capped(d.doc(`botChats/${tgId}`).set({ messages: [], ws: null }, { merge: true }), DB_WAIT_MS, undefined);
}

// ---------- kunlik limit va umumiy chegara ----------

const quotaKey = (kind: QuotaKind, tgId: number) => `botq:${kind}:${tgId}:${toshkentDay()}`;
const local = new Map<string, number>();

/**
 * Urinishni hisobga oladi. true = ruxsat. Hisob atomar (umumiy hisoblagich): bir vaqtda kelgan xabarlar ham chegaradan oshmaydi.
 * Baza javob bermasa — shu server xotirasidagi hisob: nosozlik paytida chegara butunlay o'chib qolmasin.
 */
export async function takeTry(tgId: number, kind: QuotaKind, limit: number): Promise<boolean> {
  const key = quotaKey(kind, tgId);
  let n = await incrementWindow(key, 86_400).catch(() => null);
  if (n === null) {
    if (local.size > 5000) local.clear();
    local.set(key, (n = (local.get(key) ?? 0) + 1));
  }
  return n <= limit + SPARE[kind];
}

/** Javob yetkazildi: kunlik limitdan bittasi ishlatildi (suhbat holatida saqlanadi) */
export async function countDelivered(tgId: number, c: Session, kind: QuotaKind) {
  c.s[kind] = (c.s[kind] ?? 0) + 1;
  await save(tgId, c);
}

/**
 * Pullik chaqiruv oldidan kunlik umumiy chegara (sayt bilan bitta hisob, ratelimit.ts). false — tugagan: xizmat chaqirilmaydi.
 * Adminlar to'xtatilmaydi (saytdagidek): namoyish paytida bot «bugun javob bera olmayman» deb qolmasin.
 * `pro` — faol obunachi (yoki admin): u ham saytdagidek to'xtatilmaydi, lekin sanaladi — pul to'lagan odam umumiy chegara tugaganda
 * saytda javob olib, botda «bugungi chegara tugadi» ni ko'rmasin. Uning sarfi o'z kunlik limiti (BOT_LIMITS.pro) bilan cheklangan.
 */
export async function budget(tgId: number, name: BudgetName, amount = 1, pro = false): Promise<boolean> {
  if (pro) return withinBudgetAs(name, 'admin', amount);
  // Obunasiz foydalanuvchi umumiy chegaraning faqat o'z ulushini ishlatadi: soxta hisoblar obunachilarning javobini ham tugatib qo'ymasin
  return (await withinBudgetAs(name, 'free', amount)) || (await adminIds().catch(() => [] as number[])).includes(tgId);
}

/** Sinovlar uchun */
export const resetChatMemory = () => local.clear();

// ---------- matnlar ----------

interface Texts {
  app: string;
  again: string;
  freeOut: (voice: boolean, n: number) => string;
  proOut: (voice: boolean, n: number) => string;
  /** Kunlik limit hali bor, lekin bugungi urinishlar tugagan (javobsiz qolganlari ham sanaladi): obuna taklifi emas, halol gap */
  tries: (voice: boolean) => string;
  /** Uzun matnning faqat boshi o'qildi */
  cut: string;
  voiceLong: string;
  voiceUnclear: string;
  voiceOff: string;
  busy: string;
  late: string;
  unclear: string;
  docNote: string;
  docFailed: string;
}

// Limit, ovoz va nosozlik xabarlari — odam botda tanlagan tilda; javob ostidagi tugmalar — javob tilida
const T: Record<Lang, Texts> = {
  uz: {
    app: '🎙 Ilovada ochish',
    again: '🔄 Yangi savol',
    freeOut: (voice, n) => `Bugungi bepul ${voice ? 'ovozli xabarlar' : 'savollar'} tugadi. Ertaga yana ochiladi — yoki obuna bilan kuniga ${n} tagacha so'rashingiz mumkin.`,
    proOut: (voice, n) => `Bugungi ${voice ? 'ovozli xabarlar' : 'savollar'} limiti tugadi (kuniga ${n} ta). Ertaga yana ochiladi.`,
    tries: (voice) =>
      voice
        ? "Bugun javob chiqmagan ovozli urinishlar juda ko'p bo'ldi. Savolingizni yozib yuboring."
        : "Bugun javob chiqmagan urinishlar juda ko'p bo'ldi, shuning uchun bugungi yozma savollar to'xtatildi. Ertaga yana yozing — kalkulyatorlar va arizalar ilovada ishlayapti.",
    cut: "✂️ Matn uzun edi — faqat boshini o'qidim. Hujjatni tekshirish uchun uni rasm yoki PDF qilib yuboring.",
    voiceLong: `Ovozli xabar ${MAX_VOICE_SEC} soniyadan qisqa bo'lsin (fayl juda katta bo'lsa ham qabul qilinmaydi). Asosiy gapni qisqa qilib, ovozli xabar bilan ayting.`,
    voiceUnclear: "Ovozni tanib bo'lmadi. Yana bir bor, sokinroq joyda ayting yoki yozib yuboring.",
    voiceOff: 'Hozir ovozli xabarni tinglay olmayapman. Savolingizni yozib yuboring.',
    busy: "Bugun savollar juda ko'p bo'ldi — hozir javob bera olmayapman. Ertaga yana yozing. Kalkulyatorlar va arizalar ilovada ishlayapti.",
    late: 'Hozir javob bera olmayapman. Bir necha daqiqadan keyin qayta yozing. Kalkulyatorlar va arizalar ilovada ishlayapti.',
    unclear: 'Tushunmadim. Muammoingizni bir-ikki gap bilan aytib bering.',
    docNote: "Word'da ochib tekshiring, kerak bo'lsa tuzating va imzolang.",
    docFailed: "Ariza faylini yuborib bo'lmadi. Ilovani oching — ariza o'sha yerda tayyor turibdi.",
  },
  ru: {
    app: '🎙 Открыть в приложении',
    again: '🔄 Новый вопрос',
    freeOut: (voice, n) => `Бесплатные ${voice ? 'голосовые сообщения' : 'вопросы'} на сегодня закончились. Завтра откроются снова — или с подпиской можно задавать до ${n} в день.`,
    proOut: (voice, n) => `Лимит ${voice ? 'голосовых сообщений' : 'вопросов'} на сегодня исчерпан (${n} в день). Завтра откроется снова.`,
    tries: (voice) =>
      voice
        ? 'Сегодня было слишком много голосовых попыток без ответа. Напишите вопрос текстом.'
        : 'Сегодня было слишком много попыток без ответа, поэтому письменные вопросы на сегодня остановлены. Напишите завтра — калькуляторы и заявления в приложении работают.',
    cut: '✂️ Текст длинный — я прочитал только начало. Чтобы проверить документ, отправьте его фото или PDF.',
    voiceLong: `Голосовое сообщение должно быть короче ${MAX_VOICE_SEC} секунд (слишком большой файл тоже не принимается). Скажите главное коротко голосовым сообщением.`,
    voiceUnclear: 'Не удалось разобрать голос. Скажите ещё раз в более тихом месте или напишите текстом.',
    voiceOff: 'Сейчас не могу прослушать голосовое сообщение. Напишите вопрос текстом.',
    busy: 'Сегодня было слишком много вопросов — сейчас ответить не могу. Напишите завтра. Калькуляторы и заявления в приложении работают.',
    late: 'Сейчас не могу ответить. Напишите ещё раз через несколько минут. Калькуляторы и заявления в приложении работают.',
    unclear: 'Не понял. Опишите проблему в одном-двух предложениях.',
    docNote: 'Откройте в Word и проверьте; при необходимости исправьте и подпишите.',
    docFailed: 'Не удалось отправить файл заявления. Откройте приложение — заявление там уже готово.',
  },
  en: {
    app: '🎙 Open in the app',
    again: '🔄 New question',
    freeOut: (voice, n) => `Today's free ${voice ? 'voice messages' : 'questions'} are used up. They reset tomorrow — or with a subscription you can ask up to ${n} a day.`,
    proOut: (voice, n) => `Today's limit of ${voice ? 'voice messages' : 'questions'} is used up (${n} a day). It resets tomorrow.`,
    tries: (voice) =>
      voice
        ? 'There were too many voice attempts without an answer today. Please type your question.'
        : 'There were too many attempts without an answer today, so written questions are paused until tomorrow. The calculators and applications in the app are working.',
    cut: '✂️ The text was long, so I read only the beginning. To check a document, send it as a photo or PDF.',
    voiceLong: `The voice message must be shorter than ${MAX_VOICE_SEC} seconds (a very large file is not accepted either). Say the main point briefly in a voice message.`,
    voiceUnclear: 'I could not make out the voice message. Say it once more in a quieter place or type it.',
    voiceOff: 'I cannot listen to voice messages right now. Please type your question.',
    busy: 'There were too many questions today, so I cannot answer right now. Please write again tomorrow. The calculators and applications in the app are working.',
    late: 'I cannot answer right now. Please write again in a few minutes. The calculators and applications in the app are working.',
    unclear: 'I did not understand. Describe your problem in one or two sentences.',
    docNote: 'Open it in Word and check it; correct it if needed and sign.',
    docFailed: 'The document file could not be sent. Open the app — the document is ready there.',
  },
};

const NOTICE: Record<Lang, string> = { uz: DISCLAIMER, ru: 'Это справочная информация, а не юридическая консультация.', en: 'This is information, not legal advice.' };
const LAWYER_BUTTON: Record<Lang, string> = { uz: "🙋 Advokat so'rovi qoldirish", ru: '🙋 Оставить запрос адвокату', en: '🙋 Request a lawyer' };
const SUB_BUTTON: Record<Lang, string> = { uz: '⭐ Obuna', ru: '⭐ Подписка', en: '⭐ Subscribe' };

type Button = { text: string; url: string } | { text: string; callback_data: string };
const appKeyboard = (lang: Lang, extra: Button[] = []) => ({
  inline_keyboard: [...extra.map((b) => [b]), [{ text: T[lang].app, web_app: { url: MINI_APP_URL } }, { text: T[lang].again, callback_data: 'new' }]],
});
const limitKeyboard = (lang: Lang) => ({ inline_keyboard: [[{ text: SUB_BUTTON[lang], callback_data: 'sub' }], [{ text: T[lang].app, web_app: { url: MINI_APP_URL } }]] });

export const limitText = (kind: Kind, pro = false, lang: Lang = 'uz') => (pro ? T[lang].proOut : T[lang].freeOut)(kind === 'voice', BOT_LIMITS.pro[kind]);

/** Odamga shu yangilanishning yakuniy xabari (limit, ovoz xatosi, «javob bera olmayapman»): kechikish xabari endi kerak emas */
async function finish(chatId: number, run: Run, text: string, reply_markup?: unknown) {
  const r = await tg('sendMessage', { chat_id: chatId, text, ...(reply_markup ? { reply_markup } : {}) });
  // Telegram rad etgan bo'lsa (ok: false) odam hech narsa olmagan: kechikish xabari yuborilishi kerak
  run.answered = r.ok === true;
}

// ---------- javob ----------

/** Ovozli savolga "Amaki" ovozida javob. Vaqt kam qolgan yoki kunlik belgilar chegarasi tugagan bo'lsa — faqat matn (u allaqachon yuborilgan) */
async function voiceReply(chatId: number, tgId: number, reply: string, lang: Lang, ms: number, pro = false) {
  const text = reply.slice(0, 700);
  // Saytdagidek ikkala hisob: chaqiruvlar soni va belgilar soni
  if (ms < 3_000 || !(await budget(tgId, 'tts', 1, pro)) || !(await budget(tgId, 'ttsChars', text.length, pro))) return;
  const audio = await capped(synthesize(text, 'opus_48000_64', false, lang), ms, null);
  if (!audio) return;
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('voice', new Blob([await audio.arrayBuffer()], { type: 'audio/ogg' }), 'davo.ogg');
  await tg('sendVoice', form);
}

/** Qadam-baqadam qo'llanma: lex.uz bilan solishtirilib, alohida xabar qilib yuboriladi */
async function sendGuide(chatId: number, tgId: number, ask: Extract<Action, { type: 'show_guide' }>, lang: Lang, run: Run, pro = false) {
  // Qidiruv pullik va sekin: vaqt kam qolgan yoki umumiy kunlik chegara tugagan bo'lsa boshlanmaydi. Odam «tayyorlayapman» degan
  // gapdan keyin kutib qolmasin — to'liq qo'llanma o'rniga qisqa «tayyorlab bo'lmadi» xabarini oladi
  const go = timeLeft(run) > 20_000 && (await budget(tgId, 'guide', 1, pro));
  if (go) tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  const guide = go ? await capped(researchGuide(ask.question, lang, { retry: false }), timeLeft(run) - 5_000, null) : null;
  await tg('sendMessage', { chat_id: chatId, text: guide ? `${guideToText(ask.title, guide, lang)}\n\n${GUIDE_LABELS[lang].notice}` : GUIDE_LABELS[lang].failed, disable_web_page_preview: true });
  if (go) recordEvent(guide ? 'guide' : 'guide_fail').catch(() => {});
}

/**
 * Savolga javob. `funded: false` — javoblarning kunlik umumiy chegarasi tugagan: model chaqirilmaydi, pulsiz zaxira yo'l ishlaydi
 * (kalit so'z bo'yicha kalkulyator yoki ariza; mos kelmasa — «bugungi chegara tugadi» degan halol gap).
 */
async function respond(chatId: number, tgId: number, c: Session, userText: string, viaVoice: boolean, run: Run, funded = true, cut = false) {
  const { s, pro } = c;
  const kind: Kind = viaVoice ? 'voice' : 'text';
  // Oldin saqlangan qulflangan vosita (eski suhbat yoki obuna tugagan) kontekstdan olib tashlanadi
  if (!pro && s.ws?.kind === 'calculator' && s.ws.id === 'tatil') s.ws = undefined;
  // Savol suhbatga javob yetgandan keyin yoziladi: javobsiz qolgan savol kontekstni ham, kunlik limitni ham band qilmaydi
  const turns: ChatTurn[] = [...s.messages, { role: 'user', text: userText }];
  const asked = cleanTurns(turns);
  // Model shu yangilanish vaqtiga sig'masa — jim qolish o'rniga «hozir javob bera olmayapman». Til aniqlanmasa — odamning bot tili
  const out = await capped(funded ? answer(asked, s.ws, c.lang, pro) : Promise.resolve().then(() => answerOffline(asked, s.ws, c.lang, pro, 'daily')), timeLeft(run) - 6_000, null);
  // Vaqt o'tib bo'lgan (api/telegram.ts odamga «qayta yuboring» degan): kechikkan javob yuborilmaydi
  if (timeLeft(run) <= 0) return;
  // Javob yo'q (model ishlamadi yoki umumiy chegara tugagan): halol xabar, obuna taklifisiz; savol limitga ham, suhbatga ham yozilmaydi
  if (!out || out.unavailable) return finish(chatId, run, out?.reply || T[c.lang].late, appKeyboard(out?.lang ?? c.lang));

  const lang = out.lang;
  // Qulflangan vosita "ochiq vosita" bo'lib qolmaydi: aks holda keyingi har bir xabar yana obuna haqidagi javobga borardi
  const locked = lockedFor(out.actions, pro);
  const ws = applyActions(s.ws, locked ? out.actions.filter((a) => !(a.type === 'open_calculator' && a.id === 'tatil')) : out.actions);
  const reply = forChat(out.reply || T[lang].unclear);
  const links: Button[] = out.actions.filter((a) => a.type === 'open_service').map((a) => ({ text: `🏛 ${SERVICES[a.id]?.title ?? 'Rasmiy sayt'}`, url: SERVICES[a.id]?.url ?? APP_URL }));
  const lawyer = out.actions.find((a) => a.type === 'connect_lawyer');
  if (lawyer?.type === 'connect_lawyer') links.push({ text: LAWYER_BUTTON[lang], callback_data: `need${lawyerAreaOf(lawyer.area) ? `:${lawyerAreaOf(lawyer.area)}` : ''}` });
  if (locked) links.push({ text: SUB_BUTTON[lang], callback_data: 'sub' });
  const ask = out.actions.find((a) => a.type === 'show_guide');
  const doc = out.actions.some((a) => a.type === 'draft_document') ? readyDocument(ws) : null;
  // Uzun matnning faqat boshi o'qilgan bo'lsa (cleanTurns) — odamga aytiladi; ogohlantirish har doim oxirida
  const delivered = await tg('sendMessage', { chat_id: chatId, text: `${reply.slice(0, 3800)}${cut ? `\n\n${T[lang].cut}` : ''}\n\n${NOTICE[lang]}`, reply_markup: appKeyboard(lang, links), disable_web_page_preview: true });
  // Javob odamga yetmadi: savol hisobga olinmaydi, xato esa api/telegram.ts ga chiqadi («qayta yuboring»)
  if (!delivered.ok) throw new Error(`javob yuborilmadi: ${delivered.description ?? ''}`);
  // Javob yetdi: shu paytdan savol kunlik limitga va suhbatga yoziladi. Qo'llanma yoki fayl keyin chiqmasa ham
  // umumiy «javob bera olmadim, qayta yuboring» xabari kelmaydi (odam javobni olgan) — ularning o'z qisqa xabari bor
  run.answered = true;
  s.ws = ws;
  s.messages = [...turns, { role: 'assistant', text: reply }];
  await countDelivered(tgId, c, kind);
  recordEvent(viaVoice ? 'bot_voice' : 'bot_text').catch(() => {});

  // Ovoz — qo'shimcha: chiqmasa ham javob matn bilan berilgan. Qo'llanma kutilayotgan bo'lsa, unga vaqt qoldiriladi
  if (viaVoice) await voiceReply(chatId, tgId, reply, lang, Math.min(20_000, timeLeft(run) - (ask ? 28_000 : 8_000)), pro).catch((e) => console.error('bot voice reply', String(e).slice(0, 160)));
  if (ask?.type === 'show_guide') {
    await sendGuide(chatId, tgId, ask, lang, run, pro).catch(async (e) => {
      console.error('bot guide', String(e).slice(0, 160));
      await tg('sendMessage', { chat_id: chatId, text: GUIDE_LABELS[lang].failed }).catch(() => {});
    });
  }

  // Ariza to'liq to'lgan bo'lsa — fayl qilib yuboriladi
  if (doc) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', `${doc.title}\n\n${T[lang].docNote}`);
    form.append('document', new Blob(['\ufeff', renderDocHtml(doc.render(ws!.values as never))], { type: 'application/msword' }), docFileName(doc));
    const sent = await tg('sendDocument', form).catch((e) => (console.error('bot doc', String(e).slice(0, 160)), { ok: false }));
    if (sent.ok) recordEvent('doc_telegram', { detail: doc.id }).catch(() => {});
    else await tg('sendMessage', { chat_id: chatId, text: T[lang].docFailed, reply_markup: appKeyboard(lang) }).catch(() => {});
  }
}

export async function chatText(chatId: number, tgId: number, text: string, run: Run = newRun()) {
  const c = await openSession(tgId);
  if (quotaLeft(c.s, 'text', c.pro) <= 0) return finish(chatId, run, limitText('text', c.pro, c.lang), limitKeyboard(c.lang));
  // Javob yetkazilgan savollar limitga yetmagan, lekin urinishlar tugagan (model ishlamagan): «bepul savollar tugadi, obuna oling» — yolg'on bo'lardi
  if (!(await takeTry(tgId, 'text', BOT_LIMITS[c.pro ? 'pro' : 'free'].text))) return finish(chatId, run, T[c.lang].tries(false), appKeyboard(c.lang));
  // Javoblarning kunlik umumiy chegarasi (sayt bilan bitta hisob). Urinish undan oldin sanaladi: limiti tugagan hisob
  // qayta-qayta yozib, hammaga umumiy chegarani sarflay olmaydi
  const funded = await budget(tgId, 'agent', 1, c.pro);
  tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  await respond(chatId, tgId, c, text.slice(0, 1500), false, run, funded, text.length > TURN_MAX_LEN);
}

export async function chatVoice(chatId: number, tgId: number, voice: { file_id: string; duration?: number; mime_type?: string; file_size?: number }, run: Run = newRun()) {
  const c = await openSession(tgId);
  const t = T[c.lang];
  const overLimit = () => finish(chatId, run, limitText('voice', c.pro, c.lang), limitKeyboard(c.lang));
  if (quotaLeft(c.s, 'voice', c.pro) <= 0) return overLimit();
  // Uzunlik: aytilgan soniyadan tashqari fayl hajmi ham tekshiriladi (soniyani yuboruvchi o'zi yozadi)
  const maxBytes = voiceByteLimit(voice.mime_type);
  if ((voice.duration ?? 0) > MAX_VOICE_SEC || (voice.file_size ?? 0) > maxBytes) return finish(chatId, run, t.voiceLong);
  tg('sendChatAction', { chat_id: chatId, action: 'record_voice' }).catch(() => {});
  // Har bir urinish sanaladi (tanib bo'lmagani ham): aks holda shovqin yuborib tanish xizmatini cheksiz ishlatish mumkin edi
  // Ovozli savollar limiti hali bor, urinishlar tugagan (tanib bo'lmagan yoki javobsiz qolgan): obuna emas, yozib yuborish taklif qilinadi
  if (!(await takeTry(tgId, 'voice', BOT_LIMITS[c.pro ? 'pro' : 'free'].voice))) return finish(chatId, run, t.tries(true), appKeyboard(c.lang));
  const bytes = await tgDownload(voice.file_id, maxBytes);
  // Hajmi oldindan ma'lum bo'lmagan fayl yuklanmadi — chegaradan katta deb olinadi (pullik tanishga 1 MB dan katta yozuv bormaydi)
  if (!bytes && voice.file_size === undefined) return finish(chatId, run, t.voiceLong);
  // Kunlik umumiy chegaralar (sayt bilan bitta hisob): tanish va javob. Biri tugagan bo'lsa pullik tanish chaqirilmaydi
  if (bytes && !(await budget(tgId, 'stt', 1, c.pro))) return finish(chatId, run, t.voiceOff);
  if (bytes && !(await budget(tgId, 'agent', 1, c.pro))) return finish(chatId, run, t.busy, appKeyboard(c.lang));
  // Til ko'rsatmasi — foydalanuvchi botda tanlagan til (tanlamagan bo'lsa o'zbekcha); nutq boshqa tilda bo'lsa ham xizmat uni o'zi taniydi
  const heard: SttResult = bytes ? await capped<SttResult>(transcribe(bytes, voice.mime_type || 'audio/ogg', c.lang), Math.min(30_000, timeLeft(run) - 12_000), { error: 'timeout' }) : { error: 'download' };
  if ('error' in heard || !heard.text) {
    recordEvent('stt_fail', { detail: 'bot' }).catch(() => {});
    // Yozuv olinmadi yoki xizmat javob bermadi — «tinglay olmayapman»; ovozda gap eshitilmagan bo'lsa — «tanib bo'lmadi»
    return finish(chatId, run, 'error' in heard ? t.voiceOff : t.voiceUnclear);
  }
  await tg('sendMessage', { chat_id: chatId, text: `🎙 «${heard.text}»` });
  await respond(chatId, tgId, c, heard.text.slice(0, 1500), true, run);
}
