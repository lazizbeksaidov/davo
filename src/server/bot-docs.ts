// Botga yuborilgan hujjat (rasm yoki PDF) tahlili. To'lov cheki kutilayotgan bo'lsa bu yerga kelmaydi (bot.ts).
import { ANALYSIS_LABELS, analysisToText, lockAnalysis, lockedCount } from '../domain/analysis.js';
import type { Lang } from '../domain/lang.js';
import { ANALYZE_MAX_BYTES, PDF_MAX_BYTES, PDF_MAX_PAGES, analyzeDocument, sniffMime, tooBig } from './analyze.js';
import { budget, capped, countDelivered, newRun, openSession, takeTry, timeLeft, type Run } from './bot-chat.js';
import { recordEvent } from './store.js';
import { tg, tgDownload } from './telegram.js';

/** Kunlik tahlillar soni: bepul va obunada */
export const DOC_LIMITS = { free: 2, pro: 15 };

/** PDF hajmi chegarasi megabaytda (analyze.ts): matnda shu son yoziladi */
const PDF_MB = PDF_MAX_BYTES / 1024 / 1024;

const TEXT: Record<Lang, { reading: string; limit: (n: number) => string; busy: string; big: string; pdfSize: string; pdfPages: string; sub: string }> = {
  uz: {
    reading: "Hujjatni o'qiyapman… 10–30 soniya.",
    limit: (n) => `Bugungi hujjat tahlillari tugadi (kuniga ${n} ta). Ertaga yana ochiladi.`,
    busy: "Bugun hujjat tahlillari juda ko'p bo'ldi — hozir tekshira olmayapman. Ertaga yana yuboring.",
    big: 'Fayl juda katta. 4 MB gacha rasm yoki PDF yuboring.',
    pdfSize: `PDF fayl juda katta. ${String(PDF_MB).replace('.', ',')} MB gacha PDF yoki sahifalarning rasmini yuboring.`,
    pdfPages: `PDF ${PDF_MAX_PAGES} sahifadan ko'p. Eng muhim sahifalarini rasm qilib yoki qisqaroq PDF qilib yuboring.`,
    sub: '⭐ To‘liq tahlil — obuna',
  },
  ru: {
    reading: 'Читаю документ… 10–30 секунд.',
    limit: (n) => `Лимит анализов на сегодня исчерпан (${n} в день). Завтра откроется снова.`,
    busy: 'Сегодня было слишком много проверок документов — сейчас проверить не могу. Отправьте документ завтра.',
    big: 'Файл слишком большой. Отправьте фото или PDF до 4 МБ.',
    pdfSize: `PDF слишком большой. Отправьте PDF до ${String(PDF_MB).replace('.', ',')} МБ или фото страниц.`,
    pdfPages: `В PDF больше ${PDF_MAX_PAGES} страниц. Отправьте фото самых важных страниц или PDF покороче.`,
    sub: '⭐ Полный анализ — подписка',
  },
  en: {
    reading: 'Reading the document… 10–30 seconds.',
    limit: (n) => `Today's document checks are used up (${n} a day). They reset tomorrow.`,
    busy: 'There were too many document checks today, so I cannot check this one now. Please send it again tomorrow.',
    big: 'The file is too large. Send a photo or PDF up to 4 MB.',
    pdfSize: `The PDF is too large. Send a PDF up to ${PDF_MB} MB or photos of the pages.`,
    pdfPages: `The PDF has more than ${PDF_MAX_PAGES} pages. Send photos of the most important pages or a shorter PDF.`,
    sub: '⭐ Full analysis — subscribe',
  },
};

export async function chatDocument(chatId: number, tgId: number, fileId: string, lang: Lang, run: Run = newRun()) {
  const L = ANALYSIS_LABELS[lang];
  const send = (text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
  /** Shu yangilanishning yakuniy xabari: kechikish xabari endi kerak emas */
  const finish = async (text: string, extra: Record<string, unknown> = {}) => {
    await send(text, extra);
    run.answered = true;
  };
  const subscribe = { reply_markup: { inline_keyboard: [[{ text: TEXT[lang].sub, callback_data: 'sub' }]] } };
  // Kunlik limit bo'yicha faqat natija bergan tahlillar sanaladi (suhbat holatida): xizmat ishlamagan yoki umumiy chegara tugagan
  // urinish odamning kunlik tahlillarini kamaytirmaydi
  const c = await openSession(tgId);
  const { pro } = c;
  const cap = DOC_LIMITS[pro ? 'pro' : 'free'];
  const overLimit = () => finish(TEXT[lang].limit(cap), subscribe);
  if ((c.s.doc ?? 0) >= cap) return overLimit();

  const bytes = await tgDownload(fileId, ANALYZE_MAX_BYTES);
  if (!bytes) return finish(TEXT[lang].big);
  const mime = sniffMime(bytes);
  if (!mime) return finish(L.errors.type);
  // PDF uchun chegara torroq (hajm va sahifalar soni, analyze.ts): sig'maydigan fayl tahlilga yuborilmaydi — sababi aniq aytiladi
  const big = tooBig(bytes, mime);
  if (big) return finish(big === 'pages' ? TEXT[lang].pdfPages : TEXT[lang].pdfSize);
  // Urinish pullik chaqiruv oldidan sanaladi (atomar): juda katta yoki boshqa turdagi fayl urinish ham emas
  // Natija bergan tahlillar limitga yetmagan, lekin urinishlar tugagan (xizmat ishlamagan): «limit tugadi, obuna oling» yolg'on bo'lardi
  if (!(await takeTry(tgId, 'doc', cap))) return finish(TEXT[lang].busy);
  // Umumiy kunlik chegara (sayt bilan bitta hisob) odamning o'z limiti emas: obuna taklif qilinmaydi
  if (!(await budget(tgId, 'analyze', 1, pro))) return finish(TEXT[lang].busy);
  await send(TEXT[lang].reading);
  tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});

  // Tahlil shu yangilanish vaqtiga sig'masa — jim qolish o'rniga «tahlil qilib bo'lmadi»
  const result = await capped(analyzeDocument({ bytes, mime }, lang), timeLeft(run) - 5_000, null);
  // Vaqt o'tib bo'lgan (api/telegram.ts odamga «qayta yuboring» degan): kechikkan natija yuborilmaydi
  if (timeLeft(run) <= 0) return;
  if (result !== 'not_document') recordEvent(result ? 'analyze' : 'analyze_fail', { detail: pro ? 'bot_pro' : 'bot_free' }).catch(() => {});
  // Xizmat javob bermadi: tahlil kunlik limitga yozilmaydi
  if (!result) return finish(L.errors.failed);
  if (result === 'not_document') await finish(L.errors.not_document);
  else {
    const shown = pro ? result : lockAnalysis(result);
    await finish(analysisToText(shown, lang), lockedCount(shown) ? subscribe : {});
  }
  // Model javob berdi («bu hujjat emas» ham — bajarilgan, pullik tahlil): shu paytdan tahlil kunlik limitga yoziladi
  await countDelivered(tgId, c, 'doc');
}
