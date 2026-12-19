// Botga yuborilgan hujjat (rasm yoki PDF) tahlili. To'lov cheki kutilayotgan bo'lsa bu yerga kelmaydi (bot.ts).
import { ANALYSIS_LABELS, analysisToText, lockAnalysis, lockedCount } from '../domain/analysis.js';
import type { Lang } from '../domain/lang.js';
import { ANALYZE_MAX_BYTES, analyzeDocument, sniffMime } from './analyze.js';
import { getAccount, hasPro } from './billing.js';
import { withinBudget } from './ratelimit.js';
import { incrementWindow, recordEvent, toshkentDay } from './store.js';
import { tg, tgDownload } from './telegram.js';

/** Kunlik tahlillar soni: bepul va obunada */
export const DOC_LIMITS = { free: 2, pro: 15 };

const TEXT: Record<Lang, { reading: string; limit: (n: number) => string; big: string; sub: string }> = {
  uz: { reading: "Hujjatni o'qiyapman… 10–30 soniya.", limit: (n) => `Bugungi hujjat tahlillari tugadi (kuniga ${n} ta). Ertaga yana ochiladi.`, big: 'Fayl juda katta. 4 MB gacha rasm yoki PDF yuboring.', sub: '⭐ To‘liq tahlil — obuna' },
  ru: { reading: 'Читаю документ… 10–30 секунд.', limit: (n) => `Лимит анализов на сегодня исчерпан (${n} в день). Завтра откроется снова.`, big: 'Файл слишком большой. Отправьте фото или PDF до 4 МБ.', sub: '⭐ Полный анализ — подписка' },
  en: { reading: 'Reading the document… 10–30 seconds.', limit: (n) => `Today's document checks are used up (${n} a day). They reset tomorrow.`, big: 'The file is too large. Send a photo or PDF up to 4 MB.', sub: '⭐ Full analysis — subscribe' },
};

export async function chatDocument(chatId: number, tgId: number, fileId: string, lang: Lang) {
  const L = ANALYSIS_LABELS[lang];
  const send = (text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
  const pro = await hasPro(tgId, await getAccount(tgId).catch(() => undefined));
  const cap = DOC_LIMITS[pro ? 'pro' : 'free'];
  const used = await incrementWindow(`botq:doc:${tgId}:${toshkentDay()}`, 86_400).catch(() => null);
  if ((used !== null && used > cap) || !(await withinBudget('analyze'))) return void (await send(TEXT[lang].limit(cap), { reply_markup: { inline_keyboard: [[{ text: TEXT[lang].sub, callback_data: 'sub' }]] } }));

  const bytes = await tgDownload(fileId, ANALYZE_MAX_BYTES);
  if (!bytes) return void (await send(TEXT[lang].big));
  const mime = sniffMime(bytes);
  if (!mime) return void (await send(L.errors.type));
  await send(TEXT[lang].reading);
  tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});

  const result = await analyzeDocument({ bytes, mime }, lang);
  if (result === 'not_document') return void (await send(L.errors.not_document));
  recordEvent(result ? 'analyze' : 'analyze_fail', { detail: pro ? 'bot_pro' : 'bot_free' }).catch(() => {});
  if (!result) return void (await send(L.errors.failed));
  const shown = pro ? result : lockAnalysis(result);
  await send(analysisToText(shown, lang), lockedCount(shown) ? { reply_markup: { inline_keyboard: [[{ text: TEXT[lang].sub, callback_data: 'sub' }]] } } : {});
}
