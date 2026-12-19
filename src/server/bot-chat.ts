// Botning o'zida savol-javob: foydalanuvchi yozadi yoki ovozli xabar yuboradi — Davo xuddi saytdagidek javob beradi.
// Hisob kod bilan, tayyor ariza fayl bo'lib keladi, ovozli savolga "Amaki" ovozida javob qaytadi.
import { LAWYER_SAY, type Action } from '../agent/tools.js';
import { DOCUMENTS, docFileName, renderDocHtml } from '../domain/documents.js';
import { DISCLAIMER } from '../domain/legal.js';
import { SERVICES } from '../domain/services.js';
import { lawyerAreaOf } from '../domain/lawyers.js';
import { answer, cleanTurns, lockedFor, type OpenTool } from './answer.js';
import { getAccount, hasPro } from './billing.js';
import type { ChatTurn } from './llm.js';
import { synthesize, transcribe } from './speech.js';
import { getDb, recordEvent, toshkentDay, incrementWindow } from './store.js';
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

interface ChatState {
  messages: ChatTurn[];
  ws?: OpenTool;
  updated: number;
  day: string;
  text: number;
  voice: number;
}

const fresh = (): ChatState => ({ messages: [], updated: Date.now(), day: toshkentDay(), text: 0, voice: 0 });

// ---------- sof funksiyalar (test qilinadi) ----------

/** Eski holatni tozalaydi: sutka o'tgan bo'lsa suhbat unutiladi, yangi kunda hisoblagichlar nolga tushadi */
export function normalize(s: ChatState | undefined, now = Date.now()): ChatState {
  if (!s) return fresh();
  const today = toshkentDay(now);
  const expired = now - (s.updated || 0) > STATE_TTL_MS;
  return { messages: expired ? [] : s.messages || [], ws: expired ? undefined : s.ws, updated: now, day: today, text: s.day === today ? s.text || 0 : 0, voice: s.day === today ? s.voice || 0 : 0 };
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

async function load(tgId: number): Promise<ChatState> {
  const d = await getDb();
  return normalize(d ? ((await d.doc(`botChats/${tgId}`).get()).data() as ChatState | undefined) : undefined);
}
async function save(tgId: number, s: ChatState) {
  const d = await getDb();
  if (!d) return;
  // Pasport, JShShIR va karta raqamlari saqlanmaydi; yozuv bir sutkadan keyin o'chadi (expireAt — Firestore TTL maydoni)
  const messages = s.messages.slice(-KEEP_TURNS).map((m) => ({ role: m.role, text: maskPII(m.text) }));
  await d.doc(`botChats/${tgId}`).set({ ...s, ws: s.ws ?? null, messages, expireAt: new Date(Date.now() + STATE_TTL_MS) });
  // Bazada avtomatik o'chirish (TTL) yoqilmagan bo'lishi mumkin: muddati o'tgan suhbatlarni vaqti-vaqti bilan o'zimiz o'chiramiz
  if (Math.random() < 0.1) sweepExpired().catch(() => {});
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
  if (d) await d.doc(`botChats/${tgId}`).set({ messages: [], ws: null }, { merge: true }); // hisoblagichlar (kunlik limit) qoladi
}

// ---------- javob ----------

const NOTICE: Record<Lang, string> = { uz: DISCLAIMER, ru: 'Это справочная информация, а не юридическая консультация.', en: 'This is information, not legal advice.' };

type Button = { text: string; url: string } | { text: string; callback_data: string };
const appKeyboard = (extra: Button[] = []) => ({
  inline_keyboard: [...extra.map((b) => [b]), [{ text: '🎙 Ilovada ochish', web_app: { url: MINI_APP_URL } }, { text: '🔄 Yangi savol', callback_data: 'new' }]],
});
const LAWYER_BUTTON: Record<Lang, string> = { uz: "🙋 Advokat so'rovi qoldirish", ru: '🙋 Оставить запрос адвокату', en: '🙋 Request a lawyer' };
const SUB_BUTTON: Record<Lang, string> = { uz: '⭐ Obuna', ru: '⭐ Подписка', en: '⭐ Subscribe' };

async function respond(chatId: number, tgId: number, s: ChatState, userText: string, viaVoice: boolean, pro = false) {
  s.messages.push({ role: 'user', text: userText });
  // Oldin saqlangan qulflangan vosita (eski suhbat yoki obuna tugagan) kontekstdan olib tashlanadi
  if (!pro && s.ws?.kind === 'calculator' && s.ws.id === 'tatil') s.ws = undefined;
  const out = await answer(cleanTurns(s.messages), s.ws, undefined, pro);
  const lang = out.lang;
  // Qulflangan vosita "ochiq vosita" bo'lib qolmaydi: aks holda keyingi har bir xabar yana obuna haqidagi javobga borardi
  const locked = lockedFor(out.actions, pro);
  s.ws = applyActions(s.ws, locked ? out.actions.filter((a) => !(a.type === 'open_calculator' && a.id === 'tatil')) : out.actions);
  const reply = forChat(out.reply || "Tushunmadim. Muammoingizni bir-ikki gap bilan aytib bering.");
  s.messages.push({ role: 'assistant', text: reply });
  await save(tgId, s);
  recordEvent(viaVoice ? 'bot_voice' : 'bot_text').catch(() => {});

  const links: Button[] = out.actions.filter((a) => a.type === 'open_service').map((a) => ({ text: `🏛 ${SERVICES[a.id]?.title ?? 'Rasmiy sayt'}`, url: SERVICES[a.id]?.url ?? APP_URL }));
  const lawyer = out.actions.find((a) => a.type === 'connect_lawyer');
  if (lawyer?.type === 'connect_lawyer') links.push({ text: LAWYER_BUTTON[lang], callback_data: `need${lawyerAreaOf(lawyer.area) ? `:${lawyerAreaOf(lawyer.area)}` : ''}` });
  if (locked) links.push({ text: SUB_BUTTON[lang], callback_data: 'sub' });
  await tg('sendMessage', { chat_id: chatId, text: `${reply.slice(0, 3800)}\n\n${NOTICE[lang]}`, reply_markup: appKeyboard(links), disable_web_page_preview: true });

  if (viaVoice) {
    const audio = await synthesize(reply.slice(0, 700), 'opus_48000_64', false, lang);
    if (audio) {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('voice', new Blob([await audio.arrayBuffer()], { type: 'audio/ogg' }), 'davo.ogg');
      await tg('sendVoice', form);
    }
  }

  // Qadam-baqadam qo'llanma: lex.uz bilan solishtirilib, alohida xabar qilib yuboriladi
  const ask = out.actions.find((a) => a.type === 'show_guide');
  if (ask?.type === 'show_guide') {
    tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
    const guide = await researchGuide(ask.question, lang, { retry: false }); // bitta webhook chaqiruvi 60 soniyaga sig'ishi kerak
    await tg('sendMessage', { chat_id: chatId, text: guide ? `${guideToText(ask.title, guide, lang)}\n\n${GUIDE_LABELS[lang].notice}` : GUIDE_LABELS[lang].failed, disable_web_page_preview: true });
    recordEvent(guide ? 'guide' : 'guide_fail').catch(() => {});
  }

  // Ariza to'liq to'lgan bo'lsa — fayl qilib yuboriladi
  const doc = out.actions.some((a) => a.type === 'draft_document') ? readyDocument(s.ws) : null;
  if (doc) {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', `${doc.title}\n\nWord'da ochib tekshiring, kerak bo'lsa tuzating va imzolang.`);
    form.append('document', new Blob(['\ufeff', renderDocHtml(doc.render(s.ws!.values as never))], { type: 'application/msword' }), docFileName(doc));
    await tg('sendDocument', form);
    recordEvent('doc_telegram', { detail: doc.id }).catch(() => {});
  }
}

/** Kunlik limitdan bittasini atomar oladi. true = ruxsat. Baza ishlamasa — suhbat holatidagi hisobga tayanamiz. */
async function takeQuota(tgId: number, kind: 'text' | 'voice', pro: boolean): Promise<boolean> {
  const n = await incrementWindow(`botq:${kind}:${tgId}:${toshkentDay()}`, 86_400).catch(() => null);
  return n === null || n <= BOT_LIMITS[pro ? 'pro' : 'free'][kind];
}

const limitText = (kind: 'text' | 'voice', pro = false) =>
  pro
    ? `Bugungi ${kind === 'voice' ? 'ovozli xabarlar' : 'savollar'} limiti tugadi (kuniga ${BOT_LIMITS.pro[kind]} ta). Ertaga yana ochiladi.`
    : `Bugungi bepul ${kind === 'voice' ? 'ovozli xabarlar' : 'savollar'} tugadi. Ertaga yana ochiladi — yoki obuna bilan kuniga ${BOT_LIMITS.pro[kind]} tagacha so'rashingiz mumkin.`;
const limitKeyboard = { inline_keyboard: [[{ text: '⭐ Obuna', callback_data: 'sub' }], [{ text: '🎙 Ilovada ochish', web_app: { url: MINI_APP_URL } }]] };

export async function chatText(chatId: number, tgId: number, text: string) {
  const [s, acc] = await Promise.all([load(tgId), getAccount(tgId)]);
  const pro = await hasPro(tgId, acc);
  if (quotaLeft(s, 'text', pro) <= 0 || !(await takeQuota(tgId, 'text', pro))) return void (await tg('sendMessage', { chat_id: chatId, text: limitText('text', pro), reply_markup: limitKeyboard }));
  s.text++;
  tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  await respond(chatId, tgId, s, text.slice(0, 1500), false, pro);
}

export async function chatVoice(chatId: number, tgId: number, voice: { file_id: string; duration?: number; mime_type?: string }) {
  const [s, acc] = await Promise.all([load(tgId), getAccount(tgId)]);
  const pro = await hasPro(tgId, acc);
  if (quotaLeft(s, 'voice', pro) <= 0) return void (await tg('sendMessage', { chat_id: chatId, text: limitText('voice', pro), reply_markup: limitKeyboard }));
  if ((voice.duration ?? 0) > MAX_VOICE_SEC) return void (await tg('sendMessage', { chat_id: chatId, text: `Ovozli xabar ${MAX_VOICE_SEC} soniyadan qisqa bo'lsin. Asosiy gapni qisqa qilib ayting.` }));
  tg('sendChatAction', { chat_id: chatId, action: 'record_voice' }).catch(() => {});
  // Tanib bo'lmagan ovoz ham hisobga kiradi: aks holda shovqin yuborib tanish xizmatini cheksiz ishlatish mumkin edi
  if (!(await takeQuota(tgId, 'voice', pro))) return void (await tg('sendMessage', { chat_id: chatId, text: limitText('voice', pro), reply_markup: limitKeyboard }));
  const bytes = await tgDownload(voice.file_id);
  // Til ko'rsatmasi — foydalanuvchi botda tanlagan til (tanlamagan bo'lsa o'zbekcha); nutq boshqa tilda bo'lsa ham xizmat uni o'zi taniydi
  const heard = bytes ? await transcribe(bytes, voice.mime_type || 'audio/ogg', botLang(tgId)) : { error: 'download' };
  if ('error' in heard || !heard.text) {
    recordEvent('stt_fail', { detail: 'bot' }).catch(() => {});
    return void (await tg('sendMessage', { chat_id: chatId, text: "Ovozni tanib bo'lmadi. Yana bir bor, sokinroq joyda ayting yoki yozib yuboring." }));
  }
  s.voice++;
  await tg('sendMessage', { chat_id: chatId, text: `🎙 «${heard.text}»` });
  await respond(chatId, tgId, s, heard.text.slice(0, 1500), true, pro);
}
