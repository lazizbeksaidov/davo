// Telegram bot mantiqi. Bot — kirish eshigi va to'lov kanali:
//   foydalanuvchi: /start, Obuna (karta + chek yuborish), Hisobim
//   advokat: /advokat (ro'yxatga qo'shilish), /kabinet — ./bot-lawyers.ts; fuqaroning advokat so'rovi va uning tugmalari — ./bot-leads.ts
//   admin: chek ostidagi Tasdiqlash / Rad etish tugmalari, /admin (navbat va hisobot), /stat (jonli statistika)
import { SUB_PRICE, adminIds, awaiting, billingSummary, claimAdmin, formatSum, getAccount, keepPendingFile, takePendingFile } from './billing.js';
import { adminReport, statsText } from './admin-stats.js';
import { chatText, chatVoice, resetChat, type Run } from './bot-chat.js';
import { chatDocument } from './bot-docs.js';
import { mainKeyboard, onDecision, onReceipt, parseDecision, showAccount, showQueue, showSubscription } from './bot-pay.js';
import { askLead, dropLeadDraft, onLeadCallback, onLeadText, onLeadVoice, reaskLead, type LeadFrom } from './bot-leads.js';
import { askLawyerArea, beginLawyer, onLawyerCallback, onLawyerContact, onLawyerText, showCabinet, showLawyerCard, showLawyers } from './bot-lawyers.js';
import { REF_NEEDED, REF_PRICE, addReferral, hasDiscount, markStarted, parseRef, refLink } from './referral.js';
import { countAccounts, dbHealthy, getDb, incrementWindow, recordEvent, setAccountRole, toshkentDay, upsertAccount } from './store.js';
import { APP_URL, BUILD_TAG, MINI_APP_URL, tg } from './telegram.js';
import type { Lang } from '../domain/lang.js';
import { LANG_ASK, LANG_CB_RE, LANG_DONE, botLang, langFor, langRow, pickLang, primeLang } from './bot-lang.js';

// To'lov yo'li (obuna, chek, admin qarori) — ./bot-pay.ts da; bu yerdan ham olinadi
export { accountText, adminCaption, decisionKeyboard, parseDecision, subscriptionText } from './bot-pay.js';
export type { Run } from './bot-chat.js';

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  /** Telegram ilovasi tili (uz, ru, en, ...) */
  language_code?: string;
}
interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  photo?: { file_id: string; file_unique_id: string; file_size?: number }[];
  document?: { file_id: string; file_unique_id: string; mime_type?: string; file_size?: number };
  voice?: { file_id: string; duration?: number; mime_type?: string; file_size?: number };
  audio?: { file_id: string; duration?: number; mime_type?: string; file_size?: number };
  contact?: { phone_number?: string; user_id?: number; first_name?: string }; // advokatning «raqamni yuborish» tugmasi (reyestr tekshiruvi)
  forward_origin?: unknown; // boshqa chatdan uzatilgan xabar belgilari: uzatilgan kontakt hozirgi raqamni isbotlamaydi
  forward_date?: number;
}
export interface Update {
  update_id?: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: TgMessage };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fullName = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || `ID ${u.id}`;
/** Admin xabarlarida ism bosiladigan havola bo'ladi: admin profilni ochib, odamga o'zi yoza oladi */
const mention = (tgId: number, name: string) => `<a href="tg://user?id=${tgId}">${esc(name)}</a>`;
/** Advokat so'rovining egasi yoki ro'yxatga qo'shilayotgan advokat (./bot-leads.ts va ./bot-lawyers.ts kutadigan ko'rinishda) */
const leadFrom = (u: TgUser): LeadFrom => ({ tgId: u.id, name: fullName(u), username: u.username ?? null });

/** Foydalanuvchi tili: o'zi tanlagani, tanlamagan bo'lsa o'zbekcha. Telegram ilovasining tili hisobga olinmaydi (./bot-lang.ts) */
const langOf = (u: TgUser | undefined): Lang => botLang(u?.id);

// ---------- salomlashuv (qisqa: o'qib o'tirmasdan bosib boshlasa bo'ladi) ----------

type Role = 'citizen' | 'lawyer' | 'business';
type ExampleId = 'wage' | 'aliment' | 'debt';

const START: Record<Lang, { hello: string; open: string; sub: string; examples: Record<ExampleId, { label: string; ask: string }>; who: string; roles: Record<Role, string>; thanks: string }> = {
  uz: {
    hello: "<b>Assalomu alaykum! Men Davo — huquqiy yordamchi.</b>\n\nMuammoingizni yozing, ovozli xabar yoki hujjat rasmini yuboring. Hisoblayman, ariza tayyorlayman, hujjatni tekshiraman.\n\n<i>Bu ma'lumot uchun, yuridik maslahat emas.</i>",
    open: '🎙 Davoni ochish',
    sub: '⭐ Obuna',
    examples: {
      wage: { label: '💼 Oylik berilmayapti', ask: 'Ikki oydan beri oyligimni berishmayapti' },
      aliment: { label: '👨‍👩‍👧 Aliment', ask: "Aliment qancha bo'ladi?" },
      debt: { label: '💰 Qarz qaytmayapti', ask: 'Qarz berdim, qaytarmayapti. Nima qilay?' },
    },
    who: 'Siz kimsiz?',
    roles: { citizen: '👤 Fuqaro', lawyer: '⚖️ Advokat yoki yurist', business: '💼 Tadbirkor' },
    thanks: 'Rahmat. Endi muammoingizni yozing yoki ovozli xabar yuboring.',
  },
  ru: {
    hello: '<b>Здравствуйте! Я Davo — юридический помощник.</b>\n\nНапишите о проблеме, отправьте голосовое или фото документа. Посчитаю, подготовлю заявление, проверю документ.\n\n<i>Это справочная информация, а не юридическая консультация.</i>',
    open: '🎙 Открыть Davo',
    sub: '⭐ Подписка',
    examples: {
      wage: { label: '💼 Не платят зарплату', ask: 'Мне два месяца не платят зарплату' },
      aliment: { label: '👨‍👩‍👧 Алименты', ask: 'Сколько будут алименты?' },
      debt: { label: '💰 Не возвращают долг', ask: 'Я дал в долг, не возвращают. Что делать?' },
    },
    who: 'Кто вы?',
    roles: { citizen: '👤 Гражданин', lawyer: '⚖️ Адвокат или юрист', business: '💼 Предприниматель' },
    thanks: 'Спасибо. Теперь напишите о проблеме или отправьте голосовое сообщение.',
  },
  en: {
    hello: "<b>Hello! I'm Davo — a legal assistant.</b>\n\nType your problem, send a voice message or a photo of a document. I calculate, draft the application and check the document.\n\n<i>This is information, not legal advice.</i>",
    open: '🎙 Open Davo',
    sub: '⭐ Subscribe',
    examples: {
      wage: { label: '💼 Salary not paid', ask: 'My employer has not paid my salary for two months' },
      aliment: { label: '👨‍👩‍👧 Alimony', ask: 'How much alimony will I get?' },
      debt: { label: '💰 Debt not returned', ask: 'I lent money and they do not return it. What can I do?' },
    },
    who: 'Who are you?',
    roles: { citizen: '👤 Citizen', lawyer: '⚖️ Lawyer or advocate', business: '💼 Business owner' },
    thanks: 'Thank you. Now type your problem or send a voice message.',
  },
};

// ---------- do'stlarni taklif qilish ----------

const REF: Record<Lang, { button: string; invite: (link: string, n: number, half: string, full: string) => string; ready: string; used: string; share: string; shareText: string; joined: (n: number) => string; reached: (half: string) => string }> = {
  uz: {
    button: "🎁 Do'stlarni taklif qilish — 50% chegirma",
    invite: (link, n, half, full) => `🎁 <b>${REF_NEEDED} ta do'stni taklif qiling — PRO 50% arzon</b>\n\nDavodan hali foydalanmagan do'stlaringiz shu havola orqali botni ishga tushirsa, Davo PRO siz uchun ${half} (odatda ${full}). Botni oldin ishga tushirgan yoki Davoga kirgan odam hisobga olinmaydi.\n\nSizning havolangiz:\n${link}\n\nQo'shilganlar: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Chegirma tayyor. «⭐ Obuna» ni bosing.',
    used: '\n\nChegirmangiz ishlatilgan. Rahmat!',
    share: "↗️ Do'stlarga yuborish",
    shareText: "Huquqiy savolga javob beradigan yordamchi: hisoblaydi, ariza yozadi, hujjatni tekshiradi. Bepul sinab ko'ring.",
    joined: (n) => `✅ Do'stingiz qo'shildi: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 ${REF_NEEDED} ta do'stingiz qo'shildi! Davo PRO endi siz uchun ${half} (50% chegirma).`,
  },
  ru: {
    button: '🎁 Пригласить друзей — скидка 50%',
    invite: (link, n, half, full) => `🎁 <b>Пригласите ${REF_NEEDED} друзей — PRO на 50% дешевле</b>\n\nКогда друзья, которые ещё не пользовались Davo, запустят бота по этой ссылке, Davo PRO для вас будет стоить ${half} (обычно ${full}). Те, кто уже запускал бота или входил в Davo, не засчитываются.\n\nВаша ссылка:\n${link}\n\nПрисоединились: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Скидка готова. Нажмите «⭐ Подписка».',
    used: '\n\nСкидка уже использована. Спасибо!',
    share: '↗️ Отправить друзьям',
    shareText: 'Помощник по юридическим вопросам: считает, пишет заявления, проверяет документы. Попробуйте бесплатно.',
    joined: (n) => `✅ Ваш друг присоединился: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 Присоединились ${REF_NEEDED} друга! Davo PRO теперь для вас ${half} (скидка 50%).`,
  },
  en: {
    button: '🎁 Invite friends — 50% off',
    invite: (link, n, half, full) => `🎁 <b>Invite ${REF_NEEDED} friends — PRO at half price</b>\n\nWhen friends who have not used Davo yet start the bot with this link, Davo PRO costs you ${half} (normally ${full}). People who already started the bot or signed in to Davo are not counted.\n\nYour link:\n${link}\n\nJoined: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Your discount is ready. Tap «⭐ Subscribe».',
    used: '\n\nYour discount has been used. Thank you!',
    share: '↗️ Send to friends',
    shareText: 'A legal help assistant: it calculates, drafts applications and checks documents. Try it for free.',
    joined: (n) => `✅ Your friend joined: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 ${REF_NEEDED} friends joined! Davo PRO is now ${half} for you (50% off).`,
  },
};

const SUPPORT: Record<Lang, { ask: string; sent: string; limit: string; fail: string }> = {
  uz: { ask: "Adminga murojaat yuborish uchun buyruqdan keyin matn yozing. Masalan:\n/murojaat To'lov qildim, obuna yoqilmadi", sent: 'Murojaatingiz adminga yuborildi ✅', limit: 'Bugungi murojaatlar soni tugadi. Ertaga yana yozishingiz mumkin.', fail: "Murojaatni hozir yuborib bo'lmadi. Birozdan keyin qayta urinib ko'ring." },
  ru: { ask: 'Чтобы написать администратору, добавьте текст после команды. Например:\n/murojaat Я оплатил, подписка не включилась', sent: 'Обращение отправлено администратору ✅', limit: 'На сегодня лимит обращений исчерпан. Напишите завтра.', fail: 'Сейчас не удалось отправить обращение. Попробуйте чуть позже.' },
  en: { ask: 'To write to the admin, add your text after the command. For example:\n/murojaat I paid but the subscription is not active', sent: 'Your message was sent to the admin ✅', limit: "You have reached today's limit of messages. Please write tomorrow.", fail: 'We could not send your message right now. Please try again a little later.' },
};

const LAWYER: Record<Lang, { offer: string; join: string; thanks: string }> = {
  uz: { offer: "Davo foydalanuvchilari murakkab ishlarda advokat so'raydi. Ilovadagi «Advokat» ro'yxatiga qo'shilishni xohlaysizmi? Bepul, ustiga 1 oylik Davo PRO sovg'a.", join: "✅ Ha, ro'yxatga qo'shing", thanks: "Rahmat! Advokatlar ro'yxatiga yozildingiz. Ishga tushganda shu yerga xabar beramiz." },
  ru: { offer: 'Пользователи Davo в сложных делах просят адвоката. Хотите попасть в список «Адвокат» в приложении? Бесплатно, плюс 1 месяц Davo PRO в подарок.', join: '✅ Да, добавьте меня', thanks: 'Спасибо! Вы в списке адвокатов. Когда запустим, напишем сюда.' },
  en: { offer: 'Davo users ask for a lawyer in complex cases. Would you like to be listed under “Lawyer” in the app? It is free, plus 1 month of Davo PRO as a gift.', join: '✅ Yes, add me', thanks: 'Thank you! You are on the lawyers list. We will message you here when it launches.' },
};
const FILE_ASK: Record<Lang, { q: string; pay: string; doc: string; again: string }> = {
  uz: { q: 'Bu nima?', pay: "💳 To'lov cheki", doc: '📄 Hujjat — tekshirib bering', again: 'Faylni qayta yuboring.' },
  ru: { q: 'Что это?', pay: '💳 Чек об оплате', doc: '📄 Документ — проверьте', again: 'Отправьте файл ещё раз.' },
  en: { q: 'What is this?', pay: '💳 Payment receipt', doc: '📄 A document to check', again: 'Please send the file again.' },
};
/** «Bu nima?» tugmalari: file:pay|doc[:<file_unique_id>] (belgisiz — eski tugma) */
const FILE_CB_RE = /^file:(pay|doc)(?::([\w-]{1,48}))?$/;
const DOC_HINT: Record<Lang, string> = { uz: 'Hujjatni rasm yoki PDF ko‘rinishida yuboring.', ru: 'Отправьте документ как фото или PDF.', en: 'Send the document as a photo or PDF.' };
/** Qisqa xizmat xabarlari: yangi suhbat, noma'lum buyruq, ruxsat, juda ko'p xabar, javob berilmadi */
const MISC: Record<Lang, { fresh: string; noCommand: string; hint: string; adminOnly: string; denied: string; slow: string; late: string }> = {
  uz: { fresh: 'Yangi suhbat boshlandi. Muammoingizni yozing yoki ovozli xabar yuboring.', noCommand: "Bunday buyruq yo'q. Savolingizni oddiy matn yoki ovozli xabar qilib yuboring.", hint: 'Savolingizni matn yoki ovozli xabar qilib yuboring.', adminOnly: 'Bu buyruq faqat admin uchun.', denied: "Ruxsat yo'q", slow: "Juda ko'p xabar yubordingiz. Bir daqiqadan keyin davom eting.", late: 'Hozir javob bera olmadim. Bir daqiqadan keyin qayta yuboring.' },
  ru: { fresh: 'Начали новый разговор. Напишите о проблеме или отправьте голосовое сообщение.', noCommand: 'Такой команды нет. Отправьте вопрос обычным текстом или голосовым сообщением.', hint: 'Отправьте вопрос текстом или голосовым сообщением.', adminOnly: 'Эта команда только для администратора.', denied: 'Нет доступа', slow: 'Слишком много сообщений подряд. Продолжите через минуту.', late: 'Сейчас не получилось ответить. Отправьте ещё раз через минуту.' },
  en: { fresh: 'A new conversation has started. Type your problem or send a voice message.', noCommand: 'There is no such command. Send your question as plain text or a voice message.', hint: 'Send your question as text or a voice message.', adminOnly: 'This command is for admins only.', denied: 'Not allowed', slow: 'Too many messages in a row. Please continue in a minute.', late: 'I could not answer just now. Please send it again in a minute.' },
};

/** Salom ostidagi tugmalar: ilova, uchta tayyor savol va obuna */
export function startKeyboard(lang: Lang) {
  const t = START[lang];
  // Uch qator, ortig'i yo'q: asosiy tugma (ilovani ochish) ko'zga tashlansin. Tayyor savollar va obuna ilova ichida va buyruqlarda bor.
  // Oxirgi qator — til: bot o'zbekcha boshlaydi, rus yoki ingliz tilini xohlagan odam bir bosishda almashtiradi
  return { inline_keyboard: [[{ text: t.open, web_app: { url: MINI_APP_URL } }], [{ text: REF[lang].button, callback_data: 'ref' }], langRow()] };
}
export const startText = (lang: Lang) => START[lang].hello;
const roleKeyboard = (lang: Lang) => ({ inline_keyboard: (Object.keys(START[lang].roles) as Role[]).map((r) => [{ text: START[lang].roles[r], callback_data: `role:${r}` }]) });

/** Kutishni cheklaydi: `ms` ichida tugamasa — xato. Baza sekin yoki kunlik chegarasi tugagan bo'lsa yozuv daqiqalab osilib qoladi */
function within<R>(p: Promise<R>, ms: number): Promise<R> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${ms} ms ichida tugamadi`)), ms)))]).finally(() => clearTimeout(timer));
}

/** Telegram bir yangilanishni qayta yuborsa (javob kechiksa), ikkinchi marta ishlanmaydi */
async function firstTime(updateId: number | undefined): Promise<boolean> {
  // Baza hozir javob bermayotgan bo'lsa belgi yozilmaydi: takror ishlash xavfi odamni javobsiz qoldirishdan kichikroq
  if (!updateId || !dbHealthy()) return true;
  const d = await getDb();
  if (!d) return true;
  try {
    await within(d.doc(`botUpdates/${updateId}`).create({ at: Date.now(), expireAt: new Date(Date.now() + 3 * 86_400_000) }), 1_500);
    return true;
  } catch (e) {
    // 6 = ALREADY_EXISTS: shu yangilanish oldin ishlangan. Boshqa xato (baza ishlamayapti yoki kechikdi) — javob beraveramiz.
    if ((e as { code?: number }).code === 6) return false;
    console.error('bot dedupe', String(e).slice(0, 160));
    return true;
  }
}

// ---------- yuborish ----------

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

// ---------- tezlik chegarasi ----------

// Bitta odamdan bir daqiqada shuncha yangilanish ishlanadi, ortig'i tashlab yuboriladi: bitta hisob bazaning kunlik chegarasini
// (har yangilanish — bir necha o'qish va yozuv) va pullik xizmatlarni band qilib qo'ymasin
const RATE_MAX = 20;
const RATE_MS = 60_000;
const rate = new Map<number, { n: number; reset: number; admin?: boolean; told?: boolean }>();

/** true — yangilanish tashlab yuboriladi. Hisob xotirada: tekshiruvning o'zi bazaga murojaat qilmaydi. Adminlarga chegara yo'q (to'lov va arizalarni ketma-ket ko'rib chiqadi). */
async function tooFast(u: Update, actor: TgUser, now = Date.now()): Promise<boolean> {
  let slot = rate.get(actor.id);
  if (!slot || slot.reset <= now) {
    if (rate.size > 5000) for (const [id, s] of rate) if (s.reset <= now) rate.delete(id);
    rate.set(actor.id, (slot = { n: 0, reset: now + RATE_MS }));
  }
  if (++slot.n <= RATE_MAX) return false;
  // Adminlik daqiqada bir marta tekshiriladi: tashlangan har bir xabar uchun baza o'qilmaydi
  slot.admin ??= (await adminIds().catch(() => [] as number[])).includes(actor.id);
  if (slot.admin) return false;
  const first = !slot.told;
  slot.told = true;
  // Tugma aylanib qolmasin; yozgan odamga esa daqiqada bir marta aytiladi
  if (u.callback_query) await tg('answerCallbackQuery', { callback_query_id: u.callback_query.id, text: MISC[langOf(actor)].slow }).catch(() => {});
  else if (first && u.message) await say(u.message.chat.id, MISC[langOf(actor)].slow).catch(() => {});
  return true;
}
/** Sinovlar uchun */
export const resetRate = () => rate.clear();

/**
 * Yangilanish ishlanmadi (xato yoki vaqt tugadi — api/telegram.ts): odam javobsiz qolmasin, bitta qisqa xabar oladi.
 * Til — oxirgi ma'lum bot tili. Hech qachon xato tashlamaydi.
 */
export async function sayLate(u: Update): Promise<void> {
  const cb = u.callback_query;
  const chat = cb ? (cb.message?.chat ?? { id: cb.from.id, type: 'private' }) : u.message?.chat;
  const actor = cb?.from ?? u.message?.from;
  if (!chat || chat.type !== 'private' || !actor || actor.is_bot) return;
  await Promise.all([
    cb ? tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {}) : null, // tugma aylanib qolmasin
    tg('sendMessage', { chat_id: chat.id, text: MISC[langOf(actor)].late }).catch((e) => console.error('bot late notice', String(e).slice(0, 160))),
  ]);
}

// ---------- taklif ----------

async function showInvite(chatId: number, user: TgUser, lang: Lang) {
  const acc = await getAccount(user.id);
  const link = refLink(user.id);
  const text = REF[lang].invite(link, Math.min(acc?.refCount || 0, REF_NEEDED), formatSum(REF_PRICE, lang), formatSum(SUB_PRICE, lang)) + (hasDiscount(acc) ? REF[lang].ready : acc?.refDiscountUsed ? REF[lang].used : '');
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(REF[lang].shareText)}`;
  return say(chatId, text, { reply_markup: { inline_keyboard: [[{ text: REF[lang].share, url: share }], ...(hasDiscount(acc) ? [[{ text: START[lang].sub, callback_data: 'sub' }]] : [])] } });
}

/** Yangi foydalanuvchi kimningdir havolasi bilan keldi: taklif qilganga xabar beriladi. true — hisoblash texnik xato bilan uzildi (qayta urinish mumkin). */
async function onReferral(inviterId: number, user: TgUser): Promise<boolean> {
  let failed = false;
  const r = await addReferral(inviterId, user.id).catch((e) => (console.error('referral', String(e).slice(0, 160)), (failed = true), null));
  if (!r) return failed;
  await recordEvent('referral').catch(() => {});
  // Xabar taklif qilgan odamning o'zi tanlagan tilda boradi (hisobdagi `lang` — eski, Telegram ilovasi tilidan olingan bo'lishi mumkin)
  const l = await langFor(inviterId);
  // Taklif qilgan odam botni to'xtatgan bo'lishi mumkin: xabar yetmasa ham hisob saqlanadi
  if (r.count < REF_NEEDED) await say(inviterId, REF[l].joined(r.count)).catch(() => {});
  else if (r.reached) await say(inviterId, REF[l].reached(formatSum(REF_PRICE, l)), { reply_markup: { inline_keyboard: [[{ text: START[l].sub, callback_data: 'sub' }]] } }).catch(() => {});
  return false;
}

const supportLocal = new Map<string, number>();

/** /murojaat <matn>: savol, shikoyat yoki ma'lumotni o'chirish so'rovi adminga boradi (oddiy xabarlarga AI javob beradi) */
async function onSupport(chatId: number, user: TgUser, body: string) {
  const lang = langOf(user);
  if (body.length < 5) return say(chatId, SUPPORT[lang].ask);
  const key = `botq:msg:${user.id}:${toshkentDay()}`;
  // Baza javob bermasa — shu server xotirasidagi hisob: nosozlik paytida adminlarning chati murojaat bilan to'lib ketmasin
  let n = await incrementWindow(key, 86_400).catch(() => null);
  if (n === null) {
    if (supportLocal.size > 5000) supportLocal.clear();
    supportLocal.set(key, (n = (supportLocal.get(key) ?? 0) + 1));
  }
  if (n > 3) return say(chatId, SUPPORT[lang].limit);
  let delivered = 0;
  for (const admin of await adminIds()) {
    const r = (await say(admin, `✉️ <b>Murojaat</b>\n${mention(user.id, fullName(user))}${user.username ? ` (@${esc(user.username)})` : ''} · ID ${user.id}\n\n${esc(body.slice(0, 1500))}`).catch(() => null)) as { ok?: boolean } | null;
    if (r?.ok) delivered++;
  }
  return say(chatId, delivered ? SUPPORT[lang].sent : SUPPORT[lang].fail);
}

// ---------- admin oqimi ----------

async function showAdmin(chatId: number) {
  const [s, lawyers, leads] = await Promise.all([billingSummary(), countAccounts('role', 'lawyer'), countAccounts('lawyerLead', true)]);
  const text =
    `🛠 <b>Davo admin</b>\n\nKutayotgan to'lovlar: <b>${s.pending}</b>\nFaol obunachilar: <b>${s.subscribers}</b>\n` +
    `Ro'yxatdan o'tganlar: <b>${s.registered}</b>\nAdvokat/yuristlar: <b>${lawyers}</b> · so'rov olishga rozi: <b>${leads}</b>\nTushum (14 kun): <b>${formatSum(s.revenue14d)}</b> · ${s.paid14d} ta to'lov`;
  return say(chatId, text, { reply_markup: { inline_keyboard: [[{ text: `💳 To'lovlar navbati (${s.pending})`, callback_data: 'adm:queue' }], [{ text: '⚖️ Advokatlar: arizalar va ro\'yxat', callback_data: 'adm:law' }], [{ text: '📊 Statistika', callback_data: 'adm:stats' }], [PANEL_BUTTON]] } });
}

/** Saytdagi to'liq panel: Mini App ichida ochiladi, admin Telegram orqali tanilgani uchun parol so'ralmaydi */
const PANEL_BUTTON = { text: "📈 To'liq panel", web_app: { url: `${APP_URL}/admin?v=${BUILD_TAG}` } };

/** Jonli statistika. `editId` berilsa, o'sha xabar yangilanadi («Yangilash» tugmasi yangi xabar yubormaydi). */
async function showStats(chatId: number, editId?: number) {
  let text: string;
  try {
    text = statsText(await adminReport());
  } catch (e) {
    console.error('bot stats', String(e).slice(0, 200));
    return say(chatId, "Statistikani o'qib bo'lmadi. Birozdan keyin qayta urinib ko'ring.");
  }
  const reply_markup = { inline_keyboard: [[{ text: '🔄 Yangilash', callback_data: 'adm:stats:r' }], [PANEL_BUTTON]] };
  if (editId) {
    const r = await tg('editMessageText', { chat_id: chatId, message_id: editId, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup });
    // Sonlar o'zgarmagan bo'lsa Telegram «o'zgarmadi» deydi — bu xato emas, yangi xabar kerak emas
    if (r.ok || /not modified/i.test(r.description || '')) return r;
  }
  return say(chatId, text, { reply_markup });
}

// ---------- kirish nuqtasi ----------

/** `run` — shu yangilanishga ajratilgan vaqt va «javob berildi» belgisi (api/telegram.ts kechikish xabarini shunga qarab yuboradi) */
export async function handleUpdate(u: Update, run: Run = { until: Date.now() + 50_000 }): Promise<void> {
  const cb = u.callback_query;
  const msg = u.message;
  // Bot faqat shaxsiy yozishmada ishlaydi: boshqa yangilanish (guruh xabari, kanal posti) uchun bazaga hech narsa yozilmaydi
  if (!cb && (!msg || msg.chat.type !== 'private' || !msg.from || msg.from.is_bot)) return;
  const actor = cb ? cb.from : msg!.from!;
  if (await tooFast(u, actor)) return;
  if (!(await firstTime(u.update_id))) return;
  // Til: foydalanuvchi tanlagani yangilanish boshida bir marta o'qiladi, shundan keyingi hamma javoblar shu tilda
  await primeLang(actor.id);
  if (cb) {
    const chatId = cb.message?.chat.id ?? cb.from.id;
    const who = leadFrom(cb.from);
    // Advokat so'rovi tugmalari javobni o'zi beradi (natija matni bilan) — umumiy bo'sh javobdan oldin
    if (await onLeadCallback(cb, who, langOf(cb.from))) return;
    const decision = parseDecision(cb.data);
    const isAdmin = (decision || cb.data?.startsWith('adm:') || cb.data?.startsWith('law:')) ? (await adminIds()).includes(cb.from.id) : false;
    if (decision) return void (isAdmin ? await onDecision(cb, decision) : await tg('answerCallbackQuery', { callback_query_id: cb.id, text: MISC[langOf(cb.from)].denied, show_alert: true }));
    await tg('answerCallbackQuery', { callback_query_id: cb.id });
    // Odam boshqa ishga o'tdi (yangi suhbat, tayyor savol, obuna, hisob, taklif, fayl): kutilayotgan tavsif bekor — keyingi matni
    // advokatlarga emas, Davoga boradi. Til tugmasi bu ro'yxatda yo'q: til almashsa so'rov oynasi yangi tilda qayta yuboriladi.
    // Rol, advokat bo'lib qo'shilish, yo'nalish va hudud tugmalari ham boshqa ish: keyingi xabar so'rov tavsifi bo'lib ketmasin
    if (/^(new|sub|me|ref|ex:(wage|aliment|debt)|file:(pay|doc)(:[\w-]+)?|role:\w+|lawyer:join|la:\w+|lr:\d+)$/.test(cb.data || '')) await dropLeadDraft(cb.from.id);
    const lang = langOf(cb.from);
    if (cb.data === 'new') {
      await resetChat(cb.from.id);
      return void (await say(chatId, MISC[lang].fresh));
    }
    const newLang = LANG_CB_RE.exec(cb.data || '');
    if (newLang) {
      const l = newLang[1] as Lang;
      await pickLang(cb.from.id, l);
      // Til qaysi oynada almashtirilgan bo'lsa, o'sha oyna yangi tilda qayta yuboriladi: advokat oqimining birinchi xabari yoki
      // advokat so'rovi (tavsif kutilayotgan bo'lsa — til qayerda almashtirilganidan qat'i nazar)
      if (newLang[2] === 'lawyer') return void (await askLawyerArea(chatId, who, l));
      if (await reaskLead(chatId, who, l, newLang[2] === 'need')) return;
      // Aks holda salomlashuv tanlangan tilda qayta yuboriladi: odam keyingi xabarlar qaysi tilda bo'lishini darhol ko'radi
      return void (await say(chatId, `${LANG_DONE[l]}\n\n${startText(l)}`, { reply_markup: startKeyboard(l) }));
    }
    const example = /^ex:(wage|aliment|debt)$/.exec(cb.data || '');
    if (example) {
      // Tayyor savol: foydalanuvchi o'zi yozgandek ko'rsatiladi va Davo javob beradi
      const ask = START[lang].examples[example[1] as ExampleId].ask;
      await say(chatId, `«${esc(ask)}»`);
      return void (await chatText(chatId, cb.from.id, ask, run));
    }
    const role = /^role:(citizen|lawyer|business)$/.exec(cb.data || '');
    if (role) {
      await setAccountRole(cb.from.id, role[1]);
      await recordEvent('onboard', { detail: role[1] });
      const text = `✅ ${START[lang].roles[role[1] as Role]}\n\n${START[lang].thanks}`;
      const edited = cb.message ? ((await tg('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text })) as { ok: boolean }) : { ok: false };
      if (!edited.ok) await say(chatId, text);
      // Advokat va yuristlarga: mijoz so'rovlarini qabul qilish ro'yxatiga yozilish taklifi
      if (role[1] === 'lawyer') await say(chatId, LAWYER[lang].offer, { reply_markup: { inline_keyboard: [[{ text: LAWYER[lang].join, callback_data: 'lawyer:join' }]] } });
      return;
    }
    if (cb.data === 'lawyer:join') {
      await recordEvent('lawyer_lead');
      return void (await beginLawyer(chatId, who, lang));
    }
    if (cb.data === 'ref') return void (await showInvite(chatId, cb.from, lang));
    const need = /^need(?::([a-z-]{2,12}))?$/.exec(cb.data || '');
    if (need) return void (await askLead(chatId, who, lang, need[1]));
    // Advokat oqimi: yo'nalish, hudud va adminning ariza ostidagi qarori
    if (await onLawyerCallback(cb, chatId, who, lang, isAdmin)) return;
    const file = FILE_CB_RE.exec(cb.data || '');
    if (file) {
      // Fayl tugmaning o'zida: har «Bu nima?» savoli o'z fayliga tegishli (eski tugmada belgi yo'q — oxirgi fayl). Fayl atomar olinadi:
      // ikki marta tez bosilsa ikkinchisi jim o'tadi (bir chek — bitta javob)
      const f = await within(takePendingFile(cb.from.id, file[2]), 4_000).catch((e) => (console.error('bot file', String(e).slice(0, 160)), null));
      if (f === 'taken') return;
      if (!f) return void (await say(chatId, FILE_ASK[lang].again));
      if (cb.message) await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return void (file[1] === 'pay' ? await onReceipt(chatId, who, f, lang) : await chatDocument(chatId, cb.from.id, f.fileId, lang, run));
    }
    if (cb.data === 'sub') return void (await showSubscription(chatId, cb.from.id, lang));
    if (cb.data === 'me') return void (await showAccount(chatId, cb.from.id, lang));
    if (cb.data === 'adm:queue' && isAdmin) return void (await showQueue(chatId));
    if (cb.data === 'adm:law' && isAdmin) return void (await showLawyers(chatId));
    if ((cb.data === 'adm:stats' || cb.data === 'adm:stats:r') && isAdmin) return void (await showStats(chatId, cb.data === 'adm:stats:r' ? cb.message?.message_id : undefined));
    return;
  }

  if (!msg?.from) return;
  const user = msg.from;
  const who = leadFrom(user);
  const lang = langOf(user);
  // «/obuna@mydavo_bot» (guruhdan yoki havoladan ko'chirilgan buyruq) — «/obuna» bilan bir xil
  const text = (msg.text || '').trim().replace(/^(\/[A-Za-z_]+)@\w+/, '$1');
  const langCommand = /^\/(til|lang|language|yazyk)(@\w+)?$/i.test(text);

  // Kontaktda matn yo'q: advokat o'z raqamini yuborgan bo'lsa, reyestr tekshiruvi shu yerda. Advokat boshqa ishga o'tdi: ochiq qolgan
  // so'rov oynasi yopiladi — aks holda keyin yozgan F.I.Sh.i advokatlarga «mijoz so'rovi» bo'lib ketardi
  const contact = msg.contact && { ...msg.contact, forwarded: msg.forward_origin !== undefined || msg.forward_date !== undefined };
  if (contact && (await onLawyerContact(msg.chat.id, who, lang, contact, user.id, run))) return void (await dropLeadDraft(user.id));
  // Advokat so'rovining tavsifi kutilayotgan bo'lsa, shu matn — tavsif. Buyruq kutishni bekor qiladi; til buyrug'i bundan mustasno:
  // til tanlangach so'rov oynasi yangi tilda qayta yuboriladi
  if (text && !langCommand && (await onLeadText(msg.chat.id, who, lang, text))) return;
  // Advokat reyestrdagi to'liq ismini kutilayotgan bo'lsa, matn yordamchiga emas, tekshiruvga ketadi
  if (text && !text.startsWith('/') && (await onLawyerText(msg.chat.id, who, lang, text, run))) return;
  if (text.startsWith('/start')) {
    // Baza javob bermasa ham salomlashuv yuboriladi: hisobni yozish cheklangan vaqt kutiladi. Yozilmagan bo'lsa taklif hisoblanmaydi
    // va «boshlagan» belgisi qo'yilmaydi — odam /start ni qayta bosganda hammasi qaytadan urinib ko'riladi
    const registered = await within(upsertAccount(user, 'bot'), 6_000).then((r) => r.stored, (e) => (console.error('bot start', String(e).slice(0, 160)), false));
    if (registered) await within(recordEvent('bot_start'), 3_000).catch(() => {});
    const param = text.split(/\s+/)[1] || '';
    // Taklif havolasi: faqat Davoga hozirgina kelgan odam hisoblanadi (hisobi shu daqiqalarda ochilgan) — qoida addReferral ichida,
    // shuning uchun birinchi urinish uzilib qolsa, havolani qayta bosish ham hisoblanadi
    const inviter = registered ? parseRef(param) : null;
    const refFailed = inviter ? await onReferral(inviter, user) : false;
    if (registered) await within(markStarted(user.id, lang, !refFailed), 3_000).catch(() => {});
    if (param.startsWith('adm_')) {
      const ok = await claimAdmin(param.slice(4), user.id);
      return void (await say(msg.chat.id, ok ? "Siz endi Davo adminisiz ✅\nTo'lov cheklari shu yerga keladi. Boshqaruv: /admin" : "Havola eskirgan yoki noto'g'ri."));
    }
    if (param === 'sub') return void (await showSubscription(msg.chat.id, user.id, lang));
    if (param === 'lawyer') return void (await beginLawyer(msg.chat.id, who, lang));
    const need = /^need(?:_([a-z-]{2,12}))?$/.exec(param);
    if (need) return void (await askLead(msg.chat.id, who, lang, need[1]));
    if (param === 'invite') return void (await showInvite(msg.chat.id, user, lang));
    const hello = { caption: startText(lang), parse_mode: 'HTML', reply_markup: startKeyboard(lang) };
    const withPhoto = (await tg('sendPhoto', { chat_id: msg.chat.id, photo: `${APP_URL}/img/bot-welcome.jpg?v=${BUILD_TAG}`, ...hello })) as { ok: boolean };
    if (!withPhoto.ok) await say(msg.chat.id, hello.caption, { reply_markup: hello.reply_markup });
    run.answered = true; // salom yetdi: bundan keyingi xato «javob bera olmadim» xabarini chiqarmaydi
    // Kimligi hali noma'lum bo'lsa — bitta bosishda so'raymiz (advokat va fuqarolarni ajratish uchun)
    // Baza javob bermasa 2 soniyadan ortiq kutilmaydi: savol yana ko'rsatiladi (bu zararsiz)
    const known = (await within(getAccount(user.id), 2_000).catch(() => undefined))?.role;
    if (!known) await say(msg.chat.id, `<b>${START[lang].who}</b>`, { reply_markup: roleKeyboard(lang) });
    return;
  }
  if (text === '/yangi') {
    await resetChat(user.id);
    return void (await say(msg.chat.id, MISC[lang].fresh, { reply_markup: mainKeyboard(lang) }));
  }
  if (text === '/obuna') return void (await showSubscription(msg.chat.id, user.id, lang));
  if (langCommand) return void (await say(msg.chat.id, LANG_ASK, { reply_markup: { inline_keyboard: [langRow()] } }));
  if (text === '/taklif') return void (await showInvite(msg.chat.id, user, lang));
  const lawyerCard = /^\/advokat\s+(\d{3,15})$/.exec(text);
  if (lawyerCard && (await adminIds()).includes(user.id)) return void (await showLawyerCard(msg.chat.id, Number(lawyerCard[1])));
  if (text === '/advokat' || lawyerCard) return void (await beginLawyer(msg.chat.id, who, lang));
  if (/^\/(kabinet|cabinet)(@\w+)?$/.test(text)) return void (await showCabinet(msg.chat.id, user.id, lang));
  if (text === '/hisob') return void (await showAccount(msg.chat.id, user.id, lang));
  const support = /^\/murojaat(?:@\w+)?(?:\s+([\s\S]+))?$/.exec(text);
  if (support) return void (await onSupport(msg.chat.id, user, (support[1] || '').trim()));
  if (text === '/admin' || text === '/stat' || text === '/statistika') {
    if (!(await adminIds()).includes(user.id)) return void (await say(msg.chat.id, MISC[lang].adminOnly));
    return void (await (text === '/admin' ? showAdmin(msg.chat.id) : showStats(msg.chat.id)));
  }
  if (msg.photo?.length || msg.document) {
    if (msg.document && !/^(image\/|application\/pdf)/.test(msg.document.mime_type || '')) return void (await say(msg.chat.id, DOC_HINT[lang]));
    const photo = msg.photo?.[msg.photo.length - 1];
    const file = photo ?? msg.document!;
    // Tahlilga baza kerak emas: hisob o'qilmasa (baza javob bermayapti) fayl hujjat deb tahlil qilinadi, 2 soniyadan ortiq kutilmaydi
    const acc = await within(getAccount(user.id), 2_000).catch(() => undefined);
    // Obuna bosilmagan va tekshirilayotgan chek yo'q: bu tahlil uchun hujjat. Chek tekshirilayotgan bo'lsa ham so'raladi — qayta yuborilgan
    // chek shartnoma deb tahlil qilinmasin (💳 tanlansa «chekingiz tekshirilyapti» deyiladi)
    if (!awaiting(acc?.awaitingReceipt ?? undefined) && !acc?.pendingPayment) return void (await chatDocument(msg.chat.id, user.id, file.file_id, lang, run));
    // To'lov kutilyapti: fayl chek ham, hujjat ham bo'lishi mumkin — adashmaslik uchun so'raymiz. Fayl belgisi tugmaning o'zida
    await within(keepPendingFile(user.id, { fileId: file.file_id, uniqueId: file.file_unique_id, isPhoto: !!photo }), 3_000).catch((e) => console.error('bot file save', String(e).slice(0, 160)));
    const tag = /^[\w-]{1,48}$/.test(file.file_unique_id) ? `:${file.file_unique_id}` : '';
    return void (await say(msg.chat.id, FILE_ASK[lang].q, { reply_markup: { inline_keyboard: [[{ text: FILE_ASK[lang].pay, callback_data: `file:pay${tag}` }], [{ text: FILE_ASK[lang].doc, callback_data: `file:doc${tag}` }]] } }));
  }
  const voice = msg.voice ?? msg.audio;
  // Advokat so'rovining tavsifi kutilayotgan bo'lsa, ovozli xabar — o'sha tavsif (matnga aylantiriladi); aks holda Davoga savol
  if (voice) return void ((await onLeadVoice(msg.chat.id, who, lang, voice)) || (await chatVoice(msg.chat.id, user.id, voice, run)));
  if (text.startsWith('/')) return void (await say(msg.chat.id, MISC[lang].noCommand, { reply_markup: mainKeyboard(lang) }));
  if (text) return void (await chatText(msg.chat.id, user.id, text, run));
  await say(msg.chat.id, MISC[lang].hint, { reply_markup: mainKeyboard(lang) });
}
