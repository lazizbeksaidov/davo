// Telegram bot mantiqi. Bot — kirish eshigi va to'lov kanali:
//   foydalanuvchi: /start, Obuna (karta + chek yuborish), Hisobim
//   advokat: /advokat (ro'yxatga qo'shilish), /kabinet; fuqaroning advokat so'rovi va uning tugmalari — ./bot-leads.ts
//   admin: chek ostidagi Tasdiqlash / Rad etish tugmalari, /admin (navbat va hisobot), /stat (jonli statistika)
import { SUB_DAYS, SUB_PRICE, adminIds, awaiting, billingSummary, claimAdmin, contentKey, createPayment, decidePayment, fileKey, formatDate, formatSum, getAccount, isPro, pendingPayments, setAwaiting, setPendingFile, type Payment, type PendingFile } from './billing.js';
import { adminReport, statsText } from './admin-stats.js';
import { BOT_LIMITS, chatText, chatVoice, resetChat } from './bot-chat.js';
import { chatDocument } from './bot-docs.js';
import { askLead, cabinetKeyboard, dropLeadDraft, onLeadCallback, onLeadText, showCabinet, type LeadFrom } from './bot-leads.js';
import { adminLawyers, decideLawyer, getLawyer, joinLawyer, lawyerStatus, startLawyer, type LawyerAction, type LawyerDoc } from './lawyers.js';
import { REF_NEEDED, REF_PRICE, addReferral, hasDiscount, markStarted, parseRef, priceFor, refLink } from './referral.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { countAccounts, getDb, incrementWindow, markLawyerLead, recordEvent, setAccountRole, toshkentDay, upsertAccount } from './store.js';
import { APP_URL, BUILD_TAG, MINI_APP_URL, tg, tgDownload } from './telegram.js';
import { asLang, type Lang } from '../domain/lang.js';
import { LANG_ASK, LANG_CB_RE, LANG_DONE, botLang, langRow, pickLang, primeLang } from './bot-lang.js';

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
  voice?: { file_id: string; duration?: number; mime_type?: string };
  audio?: { file_id: string; duration?: number; mime_type?: string };
}
export interface Update {
  update_id?: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: TgMessage };
}

const PAY_CARD = () => (process.env.PAY_CARD || '').trim();
const PAY_OWNER = () => (process.env.PAY_OWNER || '').trim();

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fullName = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || `ID ${u.id}`;
/** Admin xabarlarida ism bosiladigan havola bo'ladi: admin profilni ochib, odamga o'zi yoza oladi */
const mention = (tgId: number, name: string) => `<a href="tg://user?id=${tgId}">${esc(name)}</a>`;
/** Advokat so'rovining egasi (./bot-leads.ts kutadigan ko'rinishda) */
const leadFrom = (u: TgUser): LeadFrom => ({ tgId: u.id, name: fullName(u), username: u.username ?? null });

const mainKeyboard = { inline_keyboard: [[{ text: '🎙 Davoni ochish', web_app: { url: MINI_APP_URL } }], [{ text: '⭐ Obuna', callback_data: 'sub' }, { text: '👤 Hisobim', callback_data: 'me' }]] };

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

// ---------- advokatlar ro'yxati ----------

const LAWFLOW: Record<Lang, { needUsername: string; area: string; region: string; sent: string; again: string; listed: string; pending: string; wait: string; approved: (gift: boolean) => string; rejected: string; delisted: string }> = {
  uz: {
    needUsername: "Ro'yxatga qo'shilish uchun Telegram username kerak (mijozlar sizga shu orqali yozadi). Sozlamalar → Username, keyin /advokat ni qayta yuboring.",
    area: "Asosiy yo'nalishingizni tanlang. Ismingiz va Telegram username'ingiz ilovadagi «Advokat topish» bo'limida ko'rinadi.",
    region: 'Qaysi hududda ishlaysiz?',
    sent: "Arizangiz qabul qilindi ✅ Tekshirilgach ro'yxatda ko'rinasiz — shu yerga xabar beramiz.",
    again: "Qaytadan boshlang: /advokat",
    listed: "Siz allaqachon Davo advokatlar ro'yxatidasiz ✅",
    pending: "Arizangiz ko'rib chiqilmoqda. Natijasini shu yerga yozamiz.",
    wait: "Arizangiz tasdiqlanmagan. Bir sutkadan keyin qayta topshirishingiz mumkin: /advokat",
    approved: (gift) => "Siz Davo advokatlar ro'yxatiga qo'shildingiz ✅ Mijozlar sizga Telegram orqali yozadi. Mijozlarning so'rovlari shu botga va kabinetingizga keladi." + (gift ? "\n\n🎁 Sizga 1 oylik Davo PRO sovg'a qilindi." : ''),
    rejected: "Arizangiz hozircha tasdiqlanmadi. Bir sutkadan keyin qayta topshirishingiz mumkin. Savol bo'lsa: /murojaat",
    delisted: "Siz Davo advokatlar ro'yxatidan chiqarildingiz. Savol bo'lsa: /murojaat",
  },
  ru: {
    needUsername: 'Чтобы попасть в список, нужен username в Telegram (клиенты пишут вам через него). Настройки → Имя пользователя, затем отправьте /advokat ещё раз.',
    area: 'Выберите основное направление. Ваше имя и username будут видны в разделе «Найти адвоката».',
    region: 'В каком регионе вы работаете?',
    sent: 'Заявка принята ✅ После проверки вы появитесь в списке — сообщим здесь.',
    again: 'Начните заново: /advokat',
    listed: 'Вы уже в списке адвокатов Davo ✅',
    pending: 'Ваша заявка на рассмотрении. Результат сообщим здесь.',
    wait: 'Заявка не подтверждена. Подать повторно можно через сутки: /advokat',
    approved: (gift) => 'Вы добавлены в список адвокатов Davo ✅ Клиенты будут писать вам в Telegram. Запросы клиентов будут приходить в этот бот и в ваш кабинет.' + (gift ? '\n\n🎁 Вам подарен 1 месяц Davo PRO.' : ''),
    rejected: 'Заявка пока не подтверждена. Подать повторно можно через сутки. Вопросы: /murojaat',
    delisted: 'Вы исключены из списка адвокатов Davo. Вопросы: /murojaat',
  },
  en: {
    needUsername: 'You need a Telegram username to be listed (clients write to you through it). Settings → Username, then send /advokat again.',
    area: 'Choose your main area. Your name and username will be shown in the “Find a lawyer” section.',
    region: 'Which region do you work in?',
    sent: 'Application received ✅ After a check you will appear in the list — we will tell you here.',
    again: 'Start again: /advokat',
    listed: 'You are already in the Davo lawyers list ✅',
    pending: 'Your application is being reviewed. We will tell you the result here.',
    wait: 'Your application was not approved. You can apply again in 24 hours: /advokat',
    approved: (gift) => 'You are now in the Davo lawyers list ✅ Clients will write to you on Telegram. Client requests will arrive in this bot and in your cabinet.' + (gift ? '\n\n🎁 You have 1 month of Davo PRO as a gift.' : ''),
    rejected: 'Your application is not approved yet. You can apply again in 24 hours. Questions: /murojaat',
    delisted: 'You have been removed from the Davo lawyers list. Questions: /murojaat',
  },
};

const rows2 = <T,>(items: T[]) => items.reduce<T[][]>((acc, x, i) => (i % 2 ? acc[acc.length - 1].push(x) : acc.push([x]), acc), []);

export function lawyerAdminText(l: LawyerDoc, auto = false): string {
  // auto — advokat ro'yxatga o'zi qo'shildi (tasdiq kutilmaydi): admin faqat xabardor qilinadi va kerak bo'lsa chiqarib yuboradi
  const state = auto ? "\n\n✅ <b>Ro'yxatga o'zi qo'shildi</b> — tasdiq kutilmadi, 1 oylik PRO berildi. Shubhali bo'lsa, pastdagi tugma bilan chiqaring." : l.status === 'approved' ? '\n\n✅ <b>Tasdiqlandi</b>' : l.status === 'rejected' ? '\n\n❌ <b>Rad etildi</b>' : '';
  return `⚖️ <b>Advokat arizasi</b>\n${mention(l.tgId, l.name)} (@${esc(l.username)}) · ID ${l.tgId}\nYo'nalish: ${LAW_AREAS[l.area]?.uz ?? esc(l.area)}\nHudud: ${esc(l.region || '—')}${state}`;
}

/** Ariza ostidagi tugmalar holatga qarab: qaror, xatoni tuzatish yoki ro'yxatdan chiqarish. Tugma aynan shu arizaga bog'lanadi. */
export function lawyerKeyboard(l: LawyerDoc) {
  const key = (action: LawyerAction) => `law:${action}:${l.tgId}${l.submittedAt ? `:${l.submittedAt.toString(36)}` : ''}`;
  const rows =
    l.status === 'pending'
      ? [[{ text: '✅ Tasdiqlash', callback_data: key('ok') }, { text: '❌ Rad etish', callback_data: key('no') }]]
      : l.status === 'approved'
        ? [[{ text: "🚫 Ro'yxatdan chiqarish", callback_data: key('off') }]]
        : l.status === 'rejected'
          ? [[{ text: '↩️ Baribir tasdiqlash', callback_data: key('re') }]]
          : [];
  return { inline_keyboard: rows };
}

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
const DOC_HINT: Record<Lang, string> = { uz: 'Hujjatni rasm yoki PDF ko‘rinishida yuboring.', ru: 'Отправьте документ как фото или PDF.', en: 'Send the document as a photo or PDF.' };

/** Salom ostidagi tugmalar: ilova, uchta tayyor savol va obuna */
export function startKeyboard(lang: Lang) {
  const t = START[lang];
  // Uch qator, ortig'i yo'q: asosiy tugma (ilovani ochish) ko'zga tashlansin. Tayyor savollar va obuna ilova ichida va buyruqlarda bor.
  // Oxirgi qator — til: bot o'zbekcha boshlaydi, rus yoki ingliz tilini xohlagan odam bir bosishda almashtiradi
  return { inline_keyboard: [[{ text: t.open, web_app: { url: MINI_APP_URL } }], [{ text: REF[lang].button, callback_data: 'ref' }], langRow()] };
}
export const startText = (lang: Lang) => START[lang].hello;
const roleKeyboard = (lang: Lang) => ({ inline_keyboard: (Object.keys(START[lang].roles) as Role[]).map((r) => [{ text: START[lang].roles[r], callback_data: `role:${r}` }]) });

/** Telegram bir yangilanishni qayta yuborsa (javob kechiksa), ikkinchi marta ishlanmaydi */
async function firstTime(updateId: number | undefined): Promise<boolean> {
  if (!updateId) return true;
  const d = await getDb();
  if (!d) return true;
  try {
    await d.doc(`botUpdates/${updateId}`).create({ at: Date.now(), expireAt: new Date(Date.now() + 3 * 86_400_000) });
    return true;
  } catch (e) {
    // 6 = ALREADY_EXISTS: shu yangilanish oldin ishlangan. Boshqa xato (baza ishlamayapti) — javob beraveramiz.
    if ((e as { code?: number }).code === 6) return false;
    console.error('bot dedupe', String(e).slice(0, 160));
    return true;
  }
}

// ---------- matnlar (test qilinadi) ----------

export function subscriptionText(card: string, owner: string, price = SUB_PRICE, discount = false, invite = !discount): string {
  if (!card)
    return "⭐ <b>Davo obunasi</b>\n\nTo'lov hozircha ulanmagan. So'rovingizni qayd etdik — ulanishi bilan shu yerda xabar beramiz.";
  return (
    `⭐ <b>Davo obunasi — ${formatSum(price)} / ${SUB_DAYS} kun</b>\n` +
    (discount ? `🎁 50% chegirma: ${REF_NEEDED} ta do'st taklif qilganingiz uchun (odatdagi narx ${formatSum(SUB_PRICE)}).\n\n` : '\n') +
    `• 15 daqiqa jonli ovozli suhbat\n• Hujjat tahlili to'liq: barcha xavflar, yetishmayotgan shartlar va nima qilish kerakligi\n• Ta'til kalkulyatori: ta'til puli, bo'shaganda kompensatsiya\n• Kuniga ${BOT_LIMITS.pro.text} tagacha yozma savol (bepul tarifda ${BOT_LIMITS.free.text} ta)\n• Qadam-baqadam qo'llanmalar, kalkulyatorlar va arizalar\n\n<i>Tez orada: «Oila» va «Advokat» tariflari.</i>\n\n` +
    (invite && !discount ? `🎁 ${REF_NEEDED} ta do'stni taklif qilsangiz — 50% chegirma: /taklif\n\n` : '') +
    `<b>To'lash:</b>\n1. Shu kartaga ${formatSum(price)} o'tkazing:\n<code>${esc(card)}</code>${owner ? `\n${esc(owner)}` : ''}\n` +
    "2. Chek rasmini (skrinshot) shu yerga yuboring.\n\nChekni tekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida."
  );
}

export function accountText(acc: { plan?: string; proUntil?: number } | undefined, now = Date.now()): string {
  return isPro(acc, now)
    ? `👤 <b>Hisobingiz</b>\n\nObuna: faol ✅\nAmal qilish muddati: ${formatDate(acc!.proUntil!)} gacha.`
    : "👤 <b>Hisobingiz</b>\n\nObuna: yo'q (bepul tarif).\n15 daqiqa jonli suhbat va ko'proq savol uchun obunani yoqing.";
}

export function adminCaption(p: Payment): string {
  const who = `${esc(p.name)}${p.username ? ` (@${esc(p.username)})` : ''} · ID ${p.tgId}`;
  const state = p.status === 'approved' ? '\n\n✅ <b>Tasdiqlandi</b>' : p.status === 'rejected' ? '\n\n❌ <b>Rad etildi</b>' : '';
  return `💳 <b>Obuna to'lovi</b>\n${who}\nSumma: ${formatSum(p.amount)}${p.discount ? " (50% chegirma — do'stlarni taklif qilgan)" : ''}\nChek №${p.id}${state}`;
}

export const decisionKeyboard = (id: string) => ({ inline_keyboard: [[{ text: '✅ Tasdiqlash', callback_data: `pay:ok:${id}` }, { text: '❌ Rad etish', callback_data: `pay:no:${id}` }]] });

export function parseDecision(data: string | undefined): { approve: boolean; id: string } | null {
  const m = /^pay:(ok|no):([0-9a-f]{12})$/.exec(data || '');
  return m ? { approve: m[1] === 'ok', id: m[2] } : null;
}

// ---------- yuborish ----------

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

async function sendReceiptToAdmins(p: Payment) {
  const admins = await adminIds();
  for (const admin of admins) {
    const base = { chat_id: admin, caption: adminCaption(p), parse_mode: 'HTML', reply_markup: decisionKeyboard(p.id) };
    await tg(p.isPhoto ? 'sendPhoto' : 'sendDocument', p.isPhoto ? { ...base, photo: p.fileId } : { ...base, document: p.fileId });
  }
  return admins.length;
}

// ---------- foydalanuvchi oqimi ----------

async function showSubscription(chatId: number, user: TgUser) {
  if (isPro(await getAccount(user.id))) return say(chatId, accountText(await getAccount(user.id)), { reply_markup: mainKeyboard });
  await setAwaiting(user.id, !!PAY_CARD());
  if (!PAY_CARD()) await recordEvent('sub_interest');
  const acc = await getAccount(user.id);
  return say(chatId, subscriptionText(PAY_CARD(), PAY_OWNER(), priceFor(acc), hasDiscount(acc), !acc?.refDiscountUsed));
}

async function onReceipt(chatId: number, user: TgUser, f: PendingFile) {
  const bytes = await tgDownload(f.fileId);
  const keys = [fileKey(f.uniqueId), ...(bytes ? [contentKey(bytes)] : [])];
  const acc = await getAccount(user.id);
  const r = await createPayment({ tgId: user.id, name: fullName(user), username: user.username ?? null, fileId: f.fileId, isPhoto: f.isPhoto, keys, amount: priceFor(acc), discount: hasDiscount(acc) });
  if (!r.ok) {
    return say(chatId, r.reason === 'pending' ? "Oldingi chekingiz hali tekshirilyapti. Natijasini shu yerga yozamiz — yana yuborish shart emas." : r.reason === 'duplicate' ? "Bu chek oldin yuborilgan. Yangi to'lov qilgan bo'lsangiz, o'sha to'lovning chekini yuboring." : "Chekni hozir qabul qila olmadik. Birozdan keyin qayta yuboring.");
  }
  const sent = await sendReceiptToAdmins(r.payment);
  if (!sent) console.error('bot: admin sozlanmagan, to\'lov kutmoqda', r.payment.id);
  return say(chatId, `Chek qabul qilindi ✅ (№${r.payment.id})\nTekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida. Natijasini shu yerga yozamiz.`);
}

// ---------- taklif va advokat oqimi ----------

async function showInvite(chatId: number, user: TgUser, lang: Lang) {
  const acc = await getAccount(user.id);
  const link = refLink(user.id);
  const text = REF[lang].invite(link, Math.min(acc?.refCount || 0, REF_NEEDED), formatSum(REF_PRICE), formatSum(SUB_PRICE)) + (hasDiscount(acc) ? REF[lang].ready : acc?.refDiscountUsed ? REF[lang].used : '');
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(REF[lang].shareText)}`;
  return say(chatId, text, { reply_markup: { inline_keyboard: [[{ text: REF[lang].share, url: share }], ...(hasDiscount(acc) ? [[{ text: START[lang].sub, callback_data: 'sub' }]] : [])] } });
}

/** Yangi foydalanuvchi kimningdir havolasi bilan keldi: taklif qilganga xabar beriladi. true — hisoblash texnik xato bilan uzildi (qayta urinish mumkin). */
async function onReferral(inviterId: number, user: TgUser): Promise<boolean> {
  let failed = false;
  const r = await addReferral(inviterId, user.id).catch((e) => (console.error('referral', String(e).slice(0, 160)), (failed = true), null));
  if (!r) return failed;
  await recordEvent('referral').catch(() => {});
  const l = asLang(r.lang) ?? 'uz';
  // Taklif qilgan odam botni to'xtatgan bo'lishi mumkin: xabar yetmasa ham hisob saqlanadi
  if (r.count < REF_NEEDED) await say(inviterId, REF[l].joined(r.count)).catch(() => {});
  else if (r.reached) await say(inviterId, REF[l].reached(formatSum(REF_PRICE)), { reply_markup: { inline_keyboard: [[{ text: START[l].sub, callback_data: 'sub' }]] } }).catch(() => {});
  return false;
}

async function beginLawyer(chatId: number, user: TgUser, lang: Lang) {
  await setAccountRole(user.id, 'lawyer');
  await markLawyerLead(user.id);
  // Ro'yxatdagi yoki arizasi ko'rilayotgan advokatga yo'nalish qayta so'ralmaydi
  const st = await lawyerStatus(user.id).catch(() => undefined);
  if (st === 'approved') return say(chatId, LAWFLOW[lang].listed, { reply_markup: cabinetKeyboard(lang) });
  if (st === 'pending') return say(chatId, LAWFLOW[lang].pending);
  if (!user.username) return say(chatId, LAWFLOW[lang].needUsername);
  return say(chatId, LAWFLOW[lang].area, { reply_markup: { inline_keyboard: rows2(Object.entries(LAW_AREAS).map(([k, v]) => ({ text: v[lang], callback_data: `la:${k}` }))) } });
}

/** /murojaat <matn>: savol, shikoyat yoki ma'lumotni o'chirish so'rovi adminga boradi (oddiy xabarlarga AI javob beradi) */
async function onSupport(chatId: number, user: TgUser, body: string) {
  const lang = langOf(user);
  if (body.length < 5) return say(chatId, SUPPORT[lang].ask);
  const n = await incrementWindow(`botq:msg:${user.id}:${toshkentDay()}`, 86_400).catch(() => null);
  if (n !== null && n > 3) return say(chatId, SUPPORT[lang].limit);
  let delivered = 0;
  for (const admin of await adminIds()) {
    const r = (await say(admin, `✉️ <b>Murojaat</b>\n${mention(user.id, fullName(user))}${user.username ? ` (@${esc(user.username)})` : ''} · ID ${user.id}\n\n${esc(body.slice(0, 1500))}`).catch(() => null)) as { ok?: boolean } | null;
    if (r?.ok) delivered++;
  }
  return say(chatId, delivered ? SUPPORT[lang].sent : SUPPORT[lang].fail);
}

// ---------- admin oqimi ----------

async function onDecision(cb: NonNullable<Update['callback_query']>, d: { approve: boolean; id: string }) {
  const r = await decidePayment(d.id, d.approve, cb.from.id);
  if (!r) return tg('answerCallbackQuery', { callback_query_id: cb.id, text: "To'lov topilmadi", show_alert: true });
  const p = r.payment;
  if (cb.message) await tg('editMessageCaption', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, caption: adminCaption(p), parse_mode: 'HTML' });
  if (!r.changed) return tg('answerCallbackQuery', { callback_query_id: cb.id, text: p.status === 'approved' ? 'Oldin tasdiqlangan' : 'Oldin rad etilgan' });
  await tg('answerCallbackQuery', { callback_query_id: cb.id, text: d.approve ? 'Tasdiqlandi' : 'Rad etildi' });
  if (d.approve)
    return say(p.tgId, `To'lovingiz tasdiqlandi ✅\nDavo obunasi ${formatDate(r.proUntil!)} gacha faol. Endi 15 daqiqa jonli suhbat va kengaytirilgan savollar ochiq.`, { reply_markup: mainKeyboard });
  return say(p.tgId, `To'lov topilmadi ❌ (chek №${p.id}).\nKartaga o'tkazma tushmagan ko'rinadi. To'lagan bo'lsangiz, to'g'ri chekni qayta yuboring.`);
}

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

/** Kutayotgan arizalar va oxirgi tasdiqlangan advokatlar — har biri o'z tugmalari bilan (admin xabari yo'qolgan bo'lsa ham qaror qilish mumkin) */
async function showLawyers(chatId: number) {
  const list = await adminLawyers(10);
  if (!list.length) return say(chatId, "Advokat arizalari ham, ro'yxatdagi advokatlar ham yo'q.");
  for (const l of list) await say(chatId, lawyerAdminText(l), { reply_markup: lawyerKeyboard(l) });
}

async function showQueue(chatId: number) {
  const list = await pendingPayments(10);
  if (!list.length) return say(chatId, "Kutayotgan to'lov yo'q ✅");
  for (const p of list) {
    const base = { chat_id: chatId, caption: adminCaption(p), parse_mode: 'HTML', reply_markup: decisionKeyboard(p.id) };
    await tg(p.isPhoto ? 'sendPhoto' : 'sendDocument', p.isPhoto ? { ...base, photo: p.fileId } : { ...base, document: p.fileId });
  }
}

// ---------- kirish nuqtasi ----------

export async function handleUpdate(u: Update): Promise<void> {
  if (!(await firstTime(u.update_id))) return;
  // Til: foydalanuvchi tanlagani yangilanish boshida bir marta o'qiladi, shundan keyingi hamma javoblar shu tilda
  const actor = u.callback_query?.from ?? u.message?.from;
  if (actor) await primeLang(actor.id);
  const cb = u.callback_query;
  if (cb) {
    const chatId = cb.message?.chat.id ?? cb.from.id;
    // Advokat so'rovi tugmalari javobni o'zi beradi (natija matni bilan) — umumiy bo'sh javobdan oldin
    if (await onLeadCallback(cb, leadFrom(cb.from), langOf(cb.from))) return;
    const decision = parseDecision(cb.data);
    const isAdmin = (decision || cb.data?.startsWith('adm:') || cb.data?.startsWith('law:')) ? (await adminIds()).includes(cb.from.id) : false;
    if (decision) return void (isAdmin ? await onDecision(cb, decision) : await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Ruxsat yo\'q', show_alert: true }));
    await tg('answerCallbackQuery', { callback_query_id: cb.id });
    if (cb.data === 'new') {
      await resetChat(cb.from.id);
      await dropLeadDraft(cb.from.id);
      return void (await say(chatId, 'Yangi suhbat boshlandi. Muammoingizni yozing yoki ovozli xabar yuboring.'));
    }
    const lang = langOf(cb.from);
    const newLang = LANG_CB_RE.exec(cb.data || '');
    if (newLang) {
      const l = newLang[1] as Lang;
      await pickLang(cb.from.id, l);
      // Salomlashuv tanlangan tilda qayta yuboriladi: odam keyingi xabarlar qaysi tilda bo'lishini darhol ko'radi
      return void (await say(chatId, `${LANG_DONE[l]}\n\n${startText(l)}`, { reply_markup: startKeyboard(l) }));
    }
    const example = /^ex:(wage|aliment|debt)$/.exec(cb.data || '');
    if (example) {
      // Tayyor savol: foydalanuvchi o'zi yozgandek ko'rsatiladi va Davo javob beradi
      const ask = START[lang].examples[example[1] as ExampleId].ask;
      await dropLeadDraft(cb.from.id);
      await say(chatId, `«${esc(ask)}»`);
      return void (await chatText(chatId, cb.from.id, ask));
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
      return void (await beginLawyer(chatId, cb.from, lang));
    }
    if (cb.data === 'ref') return void (await showInvite(chatId, cb.from, lang));
    const need = /^need(?::([a-z-]{2,12}))?$/.exec(cb.data || '');
    if (need) return void (await askLead(chatId, leadFrom(cb.from), lang, need[1]));
    const area = /^la:([a-z]+)$/.exec(cb.data || '');
    if (area) {
      if (!cb.from.username) return void (await say(chatId, LAWFLOW[lang].needUsername));
      const st = await startLawyer(cb.from.id, fullName(cb.from), cb.from.username, area[1]);
      if (st !== 'ok') return void (await say(chatId, st === 'approved' ? LAWFLOW[lang].listed : st === 'pending' ? LAWFLOW[lang].pending : st === 'wait' ? LAWFLOW[lang].wait : LAWFLOW[lang].again));
      return void (await say(chatId, LAWFLOW[lang].region, { reply_markup: { inline_keyboard: rows2(LAW_REGIONS.map((r, i) => ({ text: r, callback_data: `lr:${i}` }))) } }));
    }
    const region = /^lr:(\d{1,2})$/.exec(cb.data || '');
    if (region) {
      const r = await joinLawyer(cb.from.id, Number(region[1]));
      if (!r) return void (await say(chatId, LAWFLOW[lang].again));
      const l = r.doc;
      // Adminlarga faqat holat shu bosishda o'zgarganda xabar boradi (tugmani qayta bosish — yo'q)
      if (r.notify) for (const admin of await adminIds()) await say(admin, lawyerAdminText(l, r.auto), { reply_markup: lawyerKeyboard(l) }).catch(() => {});
      // Birinchi marta topshirgan advokat darhol ro'yxatda: tasdiq kutilmaydi, kabinet shu xabardagi tugma bilan ochiladi
      if (r.notify && r.auto) return void (await say(chatId, LAWFLOW[lang].approved(r.gifted), { reply_markup: cabinetKeyboard(lang) }));
      return void (await say(chatId, l.status === 'approved' ? LAWFLOW[lang].listed : l.status === 'rejected' ? LAWFLOW[lang].wait : r.notify ? LAWFLOW[lang].sent : LAWFLOW[lang].pending));
    }
    const law = /^law:(ok|no|off|re):(\d{3,15})(?::([0-9a-z]{1,11}))?$/.exec(cb.data || '');
    if (law) {
      if (!isAdmin) return;
      const r = await decideLawyer(Number(law[2]), law[1] as LawyerAction, law[3] ? parseInt(law[3], 36) : undefined);
      if (!r) return void (await say(chatId, 'Ariza topilmadi.'));
      if (r.stale) return void (await say(chatId, 'Bu eski ariza: advokat uni qayta yuborgan. Yangi xabardagi tugmani bosing yoki /admin → Advokatlar.'));
      const l = r.doc;
      if (l.status === 'draft') return void (await say(chatId, "Advokat arizani qayta to'ldiryapti. Yuborgach, yangi xabar keladi."));
      if (cb.message) await tg('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text: lawyerAdminText(l), parse_mode: 'HTML', reply_markup: lawyerKeyboard(l) }).catch(() => {});
      // Advokatga faqat holat haqiqatan o'zgarganda yoziladi (tugma ikki marta bosilsa — bitta xabar)
      if (!r.changed) return;
      const ll = asLang((await getAccount(l.tgId))?.lang) ?? 'uz';
      // Tasdiqlangan advokat kabinetni shu xabardagi tugma bilan ochadi
      if (law[1] === 'ok' || law[1] === 're') await say(l.tgId, LAWFLOW[ll].approved(r.gifted), { reply_markup: cabinetKeyboard(ll) }).catch(() => {});
      else await say(l.tgId, law[1] === 'no' ? LAWFLOW[ll].rejected : LAWFLOW[ll].delisted).catch(() => {});
      return;
    }
    if (cb.data === 'file:pay' || cb.data === 'file:doc') {
      const f = (await getAccount(cb.from.id))?.pendingFile;
      if (!f) return void (await say(chatId, FILE_ASK[lang].again));
      await setPendingFile(cb.from.id, null);
      if (cb.message) await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return void (cb.data === 'file:pay' ? await onReceipt(chatId, cb.from, f) : await chatDocument(chatId, cb.from.id, f.fileId, lang));
    }
    if (cb.data === 'sub') return void (await showSubscription(chatId, cb.from));
    if (cb.data === 'me') return void (await say(chatId, accountText(await getAccount(cb.from.id)), { reply_markup: mainKeyboard }));
    if (cb.data === 'adm:queue' && isAdmin) return void (await showQueue(chatId));
    if (cb.data === 'adm:law' && isAdmin) return void (await showLawyers(chatId));
    if ((cb.data === 'adm:stats' || cb.data === 'adm:stats:r') && isAdmin) return void (await showStats(chatId, cb.data === 'adm:stats:r' ? cb.message?.message_id : undefined));
    return;
  }

  const msg = u.message;
  if (!msg || msg.chat.type !== 'private' || !msg.from || msg.from.is_bot) return;
  const user = msg.from;
  const text = (msg.text || '').trim();

  // Advokat so'rovining tavsifi kutilayotgan bo'lsa, shu matn — tavsif (buyruq esa kutishni bekor qiladi)
  if (text && (await onLeadText(msg.chat.id, leadFrom(user), langOf(user), text))) return;
  if (text.startsWith('/start')) {
    await upsertAccount(user, 'bot');
    await recordEvent('bot_start').catch(() => {});
    const param = text.split(/\s+/)[1] || '';
    // Taklif havolasi: faqat Davoga hozirgina kelgan odam hisoblanadi (hisobi shu daqiqalarda ochilgan) — qoida addReferral ichida,
    // shuning uchun birinchi urinish uzilib qolsa, havolani qayta bosish ham hisoblanadi
    const inviter = parseRef(param);
    const refFailed = inviter ? await onReferral(inviter, user) : false;
    await markStarted(user.id, langOf(user), !refFailed).catch(() => {});
    if (param.startsWith('adm_')) {
      const ok = await claimAdmin(param.slice(4), user.id);
      return void (await say(msg.chat.id, ok ? "Siz endi Davo adminisiz ✅\nTo'lov cheklari shu yerga keladi. Boshqaruv: /admin" : "Havola eskirgan yoki noto'g'ri."));
    }
    if (param === 'sub') return void (await showSubscription(msg.chat.id, user));
    const lang = langOf(user);
    if (param === 'lawyer') return void (await beginLawyer(msg.chat.id, user, lang));
    const need = /^need(?:_([a-z-]{2,12}))?$/.exec(param);
    if (need) return void (await askLead(msg.chat.id, leadFrom(user), lang, need[1]));
    if (param === 'invite') return void (await showInvite(msg.chat.id, user, lang));
    const hello = { caption: startText(lang), parse_mode: 'HTML', reply_markup: startKeyboard(lang) };
    const withPhoto = (await tg('sendPhoto', { chat_id: msg.chat.id, photo: `${APP_URL}/img/bot-welcome.jpg?v=${BUILD_TAG}`, ...hello })) as { ok: boolean };
    if (!withPhoto.ok) await say(msg.chat.id, hello.caption, { reply_markup: hello.reply_markup });
    // Kimligi hali noma'lum bo'lsa — bitta bosishda so'raymiz (advokat va fuqarolarni ajratish uchun)
    const known = (await getAccount(user.id))?.role;
    if (!known) await say(msg.chat.id, `<b>${START[lang].who}</b>`, { reply_markup: roleKeyboard(lang) });
    return;
  }
  if (text === '/yangi') {
    await resetChat(user.id);
    return void (await say(msg.chat.id, 'Yangi suhbat boshlandi. Muammoingizni yozing yoki ovozli xabar yuboring.', { reply_markup: mainKeyboard }));
  }
  if (text === '/obuna') return void (await showSubscription(msg.chat.id, user));
  if (/^\/(til|lang|language|yazyk)(@\w+)?$/i.test(text)) return void (await say(msg.chat.id, LANG_ASK, { reply_markup: { inline_keyboard: [langRow()] } }));
  if (text === '/taklif') return void (await showInvite(msg.chat.id, user, langOf(user)));
  const lawyerCard = /^\/advokat\s+(\d{3,15})$/.exec(text);
  if (lawyerCard && (await adminIds()).includes(user.id)) {
    const l = await getLawyer(Number(lawyerCard[1]));
    return void (await say(msg.chat.id, l ? lawyerAdminText(l) : 'Bunday advokat topilmadi.', l ? { reply_markup: lawyerKeyboard(l) } : {}));
  }
  if (text === '/advokat' || lawyerCard) return void (await beginLawyer(msg.chat.id, user, langOf(user)));
  if (/^\/(kabinet|cabinet)(@\w+)?$/.test(text)) return void (await showCabinet(msg.chat.id, user.id, langOf(user)));
  if (text === '/hisob') return void (await say(msg.chat.id, accountText(await getAccount(user.id)), { reply_markup: mainKeyboard }));
  const support = /^\/murojaat(?:@\w+)?(?:\s+([\s\S]+))?$/.exec(text);
  if (support) return void (await onSupport(msg.chat.id, user, (support[1] || '').trim()));
  if (text === '/admin' || text === '/stat' || text === '/statistika') {
    if (!(await adminIds()).includes(user.id)) return void (await say(msg.chat.id, 'Bu buyruq faqat admin uchun.'));
    return void (await (text === '/admin' ? showAdmin(msg.chat.id) : showStats(msg.chat.id)));
  }
  if (msg.photo?.length || msg.document) {
    const lang = langOf(user);
    if (msg.document && !/^(image\/|application\/pdf)/.test(msg.document.mime_type || '')) return void (await say(msg.chat.id, DOC_HINT[lang]));
    const photo = msg.photo?.[msg.photo.length - 1];
    const file = photo ?? msg.document!;
    const acc = await getAccount(user.id);
    // Obuna bosilmagan: bu tahlil uchun hujjat
    if (!awaiting(acc?.awaitingReceipt ?? undefined)) return void (await chatDocument(msg.chat.id, user.id, file.file_id, lang));
    // To'lov kutilyapti: fayl chek ham, hujjat ham bo'lishi mumkin — adashmaslik uchun so'raymiz
    await setPendingFile(user.id, { fileId: file.file_id, uniqueId: file.file_unique_id, isPhoto: !!photo });
    return void (await say(msg.chat.id, FILE_ASK[lang].q, { reply_markup: { inline_keyboard: [[{ text: FILE_ASK[lang].pay, callback_data: 'file:pay' }], [{ text: FILE_ASK[lang].doc, callback_data: 'file:doc' }]] } }));
  }
  const voice = msg.voice ?? msg.audio;
  if (voice) return void (await chatVoice(msg.chat.id, user.id, voice));
  if (text.startsWith('/')) return void (await say(msg.chat.id, "Bunday buyruq yo'q. Savolingizni oddiy matn yoki ovozli xabar qilib yuboring.", { reply_markup: mainKeyboard }));
  if (text) return void (await chatText(msg.chat.id, user.id, text));
  await say(msg.chat.id, 'Savolingizni matn yoki ovozli xabar qilib yuboring.', { reply_markup: mainKeyboard });
}
