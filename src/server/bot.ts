// Telegram bot mantiqi. Bot — kirish eshigi va to'lov kanali:
//   foydalanuvchi: /start, Obuna (karta + chek yuborish), Hisobim
//   admin: chek ostidagi Tasdiqlash / Rad etish tugmalari, /admin (navbat va hisobot)
import { SUB_DAYS, SUB_PRICE, adminIds, awaiting, billingSummary, claimAdmin, contentKey, createPayment, decidePayment, fileKey, formatDate, formatSum, getAccount, isPro, pendingPayments, setAwaiting, setPendingFile, type Payment, type PendingFile } from './billing.js';
import { BOT_LIMITS, chatText, chatVoice, resetChat } from './bot-chat.js';
import { chatDocument } from './bot-docs.js';
import { decideLawyer, requestLawyer, startLawyer, submitLawyer, type LawyerDoc } from './lawyers.js';
import { REF_NEEDED, REF_PRICE, addReferral, hasDiscount, markStarted, parseRef, priceFor, refLink } from './referral.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { countAccounts, getDb, markLawyerLead, recordEvent, setAccountRole, upsertAccount } from './store.js';
import { APP_URL, BUILD_TAG, MINI_APP_URL, tg, tgDownload } from './telegram.js';
import { asLang, type Lang } from '../domain/lang.js';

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

const mainKeyboard = { inline_keyboard: [[{ text: '🎙 Davoni ochish', web_app: { url: MINI_APP_URL } }], [{ text: '⭐ Obuna', callback_data: 'sub' }, { text: '👤 Hisobim', callback_data: 'me' }]] };

/** Foydalanuvchi tili: Telegram ilovasi tilidan (uz/ru/en), boshqasi bo'lsa o'zbekcha */
const langOf = (u: TgUser | undefined): Lang => asLang((u?.language_code || '').slice(0, 2)) ?? 'uz';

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
    invite: (link, n, half, full) => `🎁 <b>${REF_NEEDED} ta do'stni taklif qiling — PRO 50% arzon</b>\n\nDo'stlaringiz shu havola orqali botni ishga tushirsa, Davo PRO siz uchun ${half} (odatda ${full}).\n\nSizning havolangiz:\n${link}\n\nQo'shilganlar: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Chegirma tayyor. «⭐ Obuna» ni bosing.',
    used: '\n\nChegirmangiz ishlatilgan. Rahmat!',
    share: "↗️ Do'stlarga yuborish",
    shareText: "Huquqiy savolga javob beradigan yordamchi: hisoblaydi, ariza yozadi, hujjatni tekshiradi. Bepul sinab ko'ring.",
    joined: (n) => `✅ Do'stingiz qo'shildi: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 ${REF_NEEDED} ta do'stingiz qo'shildi! Davo PRO endi siz uchun ${half} (50% chegirma).`,
  },
  ru: {
    button: '🎁 Пригласить друзей — скидка 50%',
    invite: (link, n, half, full) => `🎁 <b>Пригласите ${REF_NEEDED} друзей — PRO на 50% дешевле</b>\n\nКогда друзья запустят бота по этой ссылке, Davo PRO для вас будет стоить ${half} (обычно ${full}).\n\nВаша ссылка:\n${link}\n\nПрисоединились: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Скидка готова. Нажмите «⭐ Подписка».',
    used: '\n\nСкидка уже использована. Спасибо!',
    share: '↗️ Отправить друзьям',
    shareText: 'Помощник по юридическим вопросам: считает, пишет заявления, проверяет документы. Попробуйте бесплатно.',
    joined: (n) => `✅ Ваш друг присоединился: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 Присоединились ${REF_NEEDED} друга! Davo PRO теперь для вас ${half} (скидка 50%).`,
  },
  en: {
    button: '🎁 Invite friends — 50% off',
    invite: (link, n, half, full) => `🎁 <b>Invite ${REF_NEEDED} friends — PRO at half price</b>\n\nWhen your friends start the bot with this link, Davo PRO costs you ${half} (normally ${full}).\n\nYour link:\n${link}\n\nJoined: <b>${n} / ${REF_NEEDED}</b>`,
    ready: '\n\n✅ Your discount is ready. Tap «⭐ Subscribe».',
    used: '\n\nYour discount has been used. Thank you!',
    share: '↗️ Send to friends',
    shareText: 'A legal help assistant: it calculates, drafts applications and checks documents. Try it for free.',
    joined: (n) => `✅ Your friend joined: ${n} / ${REF_NEEDED}.`,
    reached: (half) => `🎉 ${REF_NEEDED} friends joined! Davo PRO is now ${half} for you (50% off).`,
  },
};

// ---------- advokatlar ro'yxati ----------

const LAWFLOW: Record<Lang, { needUsername: string; area: string; region: string; sent: string; again: string; approved: string; rejected: string; need: string }> = {
  uz: {
    needUsername: "Ro'yxatga qo'shilish uchun Telegram username kerak (mijozlar sizga shu orqali yozadi). Sozlamalar → Username, keyin /advokat ni qayta yuboring.",
    area: "Asosiy yo'nalishingizni tanlang. Ismingiz va Telegram username'ingiz ilovadagi «Advokat topish» bo'limida ko'rinadi.",
    region: 'Qaysi hududda ishlaysiz?',
    sent: "Arizangiz qabul qilindi ✅ Tekshirilgach ro'yxatda ko'rinasiz — shu yerga xabar beramiz.",
    again: "Qaytadan boshlang: /advokat",
    approved: "Siz Davo advokatlar ro'yxatiga qo'shildingiz ✅ Mijozlar sizga Telegram orqali yozadi.\n\n🎁 Sizga 1 oylik Davo PRO sovg'a qilindi.",
    rejected: "Arizangiz hozircha tasdiqlanmadi. Savol bo'lsa, shu yerga yozing.",
    need: "So'rovingiz qabul qilindi ✅ Mos advokat topilganda shu yerga yozamiz. Ilovadagi «Advokat» bo'limida ro'yxatni ham ko'rishingiz mumkin.",
  },
  ru: {
    needUsername: 'Чтобы попасть в список, нужен username в Telegram (клиенты пишут вам через него). Настройки → Имя пользователя, затем отправьте /advokat ещё раз.',
    area: 'Выберите основное направление. Ваше имя и username будут видны в разделе «Найти адвоката».',
    region: 'В каком регионе вы работаете?',
    sent: 'Заявка принята ✅ После проверки вы появитесь в списке — сообщим здесь.',
    again: 'Начните заново: /advokat',
    approved: 'Вы добавлены в список адвокатов Davo ✅ Клиенты будут писать вам в Telegram.\n\n🎁 Вам подарен 1 месяц Davo PRO.',
    rejected: 'Заявка пока не подтверждена. Если есть вопросы, напишите сюда.',
    need: 'Запрос принят ✅ Когда найдём подходящего адвоката, напишем сюда. Список также есть в разделе «Адвокат» в приложении.',
  },
  en: {
    needUsername: 'You need a Telegram username to be listed (clients write to you through it). Settings → Username, then send /advokat again.',
    area: 'Choose your main area. Your name and username will be shown in the “Find a lawyer” section.',
    region: 'Which region do you work in?',
    sent: 'Application received ✅ After a check you will appear in the list — we will tell you here.',
    again: 'Start again: /advokat',
    approved: 'You are now in the Davo lawyers list ✅ Clients will write to you on Telegram.\n\n🎁 You have 1 month of Davo PRO as a gift.',
    rejected: 'Your application is not approved yet. Write here if you have questions.',
    need: 'Request received ✅ We will write here when we find a suitable lawyer. You can also see the list in the “Lawyer” section of the app.',
  },
};

const rows2 = <T,>(items: T[]) => items.reduce<T[][]>((acc, x, i) => (i % 2 ? acc[acc.length - 1].push(x) : acc.push([x]), acc), []);

export function lawyerAdminText(l: LawyerDoc): string {
  const state = l.status === 'approved' ? '\n\n✅ <b>Tasdiqlandi</b>' : l.status === 'rejected' ? '\n\n❌ <b>Rad etildi</b>' : '';
  return `⚖️ <b>Advokat arizasi</b>\n${esc(l.name)} (@${esc(l.username)}) · ID ${l.tgId}\nYo'nalish: ${LAW_AREAS[l.area]?.uz ?? esc(l.area)}\nHudud: ${esc(l.region || '—')}${state}`;
}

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
  const ex = (id: ExampleId) => ({ text: t.examples[id].label, callback_data: `ex:${id}` });
  return { inline_keyboard: [[{ text: t.open, web_app: { url: MINI_APP_URL } }], [ex('wage'), ex('aliment')], [ex('debt'), { text: t.sub, callback_data: 'sub' }], [{ text: REF[lang].button, callback_data: 'ref' }]] };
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

export function subscriptionText(card: string, owner: string, price = SUB_PRICE, discount = false): string {
  if (!card)
    return "⭐ <b>Davo obunasi</b>\n\nTo'lov hozircha ulanmagan. So'rovingizni qayd etdik — ulanishi bilan shu yerda xabar beramiz.";
  return (
    `⭐ <b>Davo obunasi — ${formatSum(price)} / ${SUB_DAYS} kun</b>\n` +
    (discount ? `🎁 50% chegirma: ${REF_NEEDED} ta do'st taklif qilganingiz uchun (odatdagi narx ${formatSum(SUB_PRICE)}).\n\n` : '\n') +
    `• 30 daqiqa jonli ovozli suhbat\n• Hujjat tahlili to'liq: barcha xavflar, yetishmayotgan shartlar va nima qilish kerakligi\n• Ta'til kalkulyatori: ta'til puli, bo'shaganda kompensatsiya\n• Kuniga ${BOT_LIMITS.pro.text} tagacha yozma savol (bepul tarifda ${BOT_LIMITS.free.text} ta)\n• Qadam-baqadam qo'llanmalar, kalkulyatorlar va arizalar\n\n<i>Tez orada: «Oila» va «Advokat» tariflari.</i>\n\n` +
    (discount ? '' : `🎁 ${REF_NEEDED} ta do'stni taklif qilsangiz — 50% chegirma: /taklif\n\n`) +
    `<b>To'lash:</b>\n1. Shu kartaga ${formatSum(price)} o'tkazing:\n<code>${esc(card)}</code>${owner ? `\n${esc(owner)}` : ''}\n` +
    "2. Chek rasmini (skrinshot) shu yerga yuboring.\n\nChekni tekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida."
  );
}

export function accountText(acc: { plan?: string; proUntil?: number } | undefined, now = Date.now()): string {
  return isPro(acc, now)
    ? `👤 <b>Hisobingiz</b>\n\nObuna: faol ✅\nAmal qilish muddati: ${formatDate(acc!.proUntil!)} gacha.`
    : "👤 <b>Hisobingiz</b>\n\nObuna: yo'q (bepul tarif).\n30 daqiqa jonli suhbat va ko'proq savol uchun obunani yoqing.";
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
  return say(chatId, subscriptionText(PAY_CARD(), PAY_OWNER(), priceFor(acc), hasDiscount(acc)));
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

/** Yangi foydalanuvchi kimningdir havolasi bilan keldi: taklif qilganga xabar beriladi */
async function onReferral(inviterId: number, user: TgUser) {
  const r = await addReferral(inviterId, user.id).catch((e) => (console.error('referral', String(e).slice(0, 160)), null));
  if (!r) return;
  await recordEvent('referral').catch(() => {});
  const l = asLang(r.lang) ?? 'uz';
  // Taklif qilgan odam botni to'xtatgan bo'lishi mumkin: xabar yetmasa ham hisob saqlanadi
  if (r.count < REF_NEEDED) await say(inviterId, REF[l].joined(r.count)).catch(() => {});
  else if (r.reached) await say(inviterId, REF[l].reached(formatSum(REF_PRICE)), { reply_markup: { inline_keyboard: [[{ text: START[l].sub, callback_data: 'sub' }]] } }).catch(() => {});
}

async function beginLawyer(chatId: number, user: TgUser, lang: Lang) {
  await setAccountRole(user.id, 'lawyer');
  await markLawyerLead(user.id);
  if (!user.username) return say(chatId, LAWFLOW[lang].needUsername);
  return say(chatId, LAWFLOW[lang].area, { reply_markup: { inline_keyboard: rows2(Object.entries(LAW_AREAS).map(([k, v]) => ({ text: v[lang], callback_data: `la:${k}` }))) } });
}

async function onLawyerNeed(chatId: number, user: TgUser, lang: Lang) {
  await requestLawyer(user.id, fullName(user), user.username ?? null);
  await recordEvent('lawyer_request', { detail: 'boshqa' }).catch(() => {});
  for (const admin of await adminIds()) await say(admin, `🙋 <b>Advokat so'rovi</b>\n${esc(fullName(user))}${user.username ? ` (@${esc(user.username)})` : ''} · ID ${user.id}`).catch(() => {});
  return say(chatId, LAWFLOW[lang].need, { reply_markup: mainKeyboard });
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
    return say(p.tgId, `To'lovingiz tasdiqlandi ✅\nDavo obunasi ${formatDate(r.proUntil!)} gacha faol. Endi 30 daqiqa jonli suhbat va kengaytirilgan savollar ochiq.`, { reply_markup: mainKeyboard });
  return say(p.tgId, `To'lov topilmadi ❌ (chek №${p.id}).\nKartaga o'tkazma tushmagan ko'rinadi. To'lagan bo'lsangiz, to'g'ri chekni qayta yuboring.`);
}

async function showAdmin(chatId: number) {
  const [s, lawyers, leads] = await Promise.all([billingSummary(), countAccounts('role', 'lawyer'), countAccounts('lawyerLead', true)]);
  const text =
    `🛠 <b>Davo admin</b>\n\nKutayotgan to'lovlar: <b>${s.pending}</b>\nFaol obunachilar: <b>${s.subscribers}</b>\n` +
    `Ro'yxatdan o'tganlar: <b>${s.registered}</b>\nAdvokat/yuristlar: <b>${lawyers}</b> · so'rov olishga rozi: <b>${leads}</b>\nTushum (14 kun): <b>${formatSum(s.revenue14d)}</b> · ${s.paid14d} ta to'lov`;
  return say(chatId, text, { reply_markup: { inline_keyboard: [[{ text: `💳 To'lovlar navbati (${s.pending})`, callback_data: 'adm:queue' }], [{ text: '📊 Statistika', url: `${APP_URL}/admin` }]] } });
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
  const cb = u.callback_query;
  if (cb) {
    const chatId = cb.message?.chat.id ?? cb.from.id;
    const decision = parseDecision(cb.data);
    const isAdmin = (decision || cb.data?.startsWith('adm:') || cb.data?.startsWith('law:')) ? (await adminIds()).includes(cb.from.id) : false;
    if (decision) return void (isAdmin ? await onDecision(cb, decision) : await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Ruxsat yo\'q', show_alert: true }));
    await tg('answerCallbackQuery', { callback_query_id: cb.id });
    if (cb.data === 'new') {
      await resetChat(cb.from.id);
      return void (await say(chatId, 'Yangi suhbat boshlandi. Muammoingizni yozing yoki ovozli xabar yuboring.'));
    }
    const lang = langOf(cb.from);
    const example = /^ex:(wage|aliment|debt)$/.exec(cb.data || '');
    if (example) {
      // Tayyor savol: foydalanuvchi o'zi yozgandek ko'rsatiladi va Davo javob beradi
      const ask = START[lang].examples[example[1] as ExampleId].ask;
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
    if (cb.data === 'need') return void (await onLawyerNeed(chatId, cb.from, lang));
    const area = /^la:([a-z]+)$/.exec(cb.data || '');
    if (area) {
      if (!cb.from.username) return void (await say(chatId, LAWFLOW[lang].needUsername));
      if (!(await startLawyer(cb.from.id, fullName(cb.from), cb.from.username, area[1]))) return void (await say(chatId, LAWFLOW[lang].again));
      return void (await say(chatId, LAWFLOW[lang].region, { reply_markup: { inline_keyboard: rows2(LAW_REGIONS.map((r, i) => ({ text: r, callback_data: `lr:${i}` }))) } }));
    }
    const region = /^lr:(\d{1,2})$/.exec(cb.data || '');
    if (region) {
      const l = await submitLawyer(cb.from.id, Number(region[1]));
      if (!l) return void (await say(chatId, LAWFLOW[lang].again));
      if (l.status === 'pending') for (const admin of await adminIds()) await say(admin, lawyerAdminText(l), { reply_markup: { inline_keyboard: [[{ text: '✅ Tasdiqlash', callback_data: `law:ok:${l.tgId}` }, { text: '❌ Rad etish', callback_data: `law:no:${l.tgId}` }]] } }).catch(() => {});
      return void (await say(chatId, l.status === 'approved' ? LAWFLOW[lang].approved : LAWFLOW[lang].sent));
    }
    const law = /^law:(ok|no):(\d{3,15})$/.exec(cb.data || '');
    if (law) {
      if (!isAdmin) return;
      const l = await decideLawyer(Number(law[2]), law[1] === 'ok');
      if (!l) return void (await say(chatId, 'Ariza topilmadi.'));
      if (cb.message) await tg('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text: lawyerAdminText(l), parse_mode: 'HTML' }).catch(() => {});
      const ll = asLang((await getAccount(l.tgId))?.lang) ?? 'uz';
      if (l.status === 'approved' || l.status === 'rejected') await say(l.tgId, l.status === 'approved' ? LAWFLOW[ll].approved : LAWFLOW[ll].rejected).catch(() => {});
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
    return;
  }

  const msg = u.message;
  if (!msg || msg.chat.type !== 'private' || !msg.from || msg.from.is_bot) return;
  const user = msg.from;
  const text = (msg.text || '').trim();

  if (text.startsWith('/start')) {
    await upsertAccount(user, 'bot');
    await recordEvent('bot_start');
    const param = text.split(/\s+/)[1] || '';
    // Taklif havolasi: faqat botni birinchi marta ishga tushirgan odam hisoblanadi
    const inviter = parseRef(param);
    if (inviter) await onReferral(inviter, user);
    await markStarted(user.id, langOf(user)).catch(() => {});
    if (param.startsWith('adm_')) {
      const ok = await claimAdmin(param.slice(4), user.id);
      return void (await say(msg.chat.id, ok ? "Siz endi Davo adminisiz ✅\nTo'lov cheklari shu yerga keladi. Boshqaruv: /admin" : "Havola eskirgan yoki noto'g'ri."));
    }
    if (param === 'sub') return void (await showSubscription(msg.chat.id, user));
    const lang = langOf(user);
    if (param === 'lawyer') return void (await beginLawyer(msg.chat.id, user, lang));
    if (param === 'need') return void (await onLawyerNeed(msg.chat.id, user, lang));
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
  if (text === '/taklif') return void (await showInvite(msg.chat.id, user, langOf(user)));
  if (text === '/advokat') return void (await beginLawyer(msg.chat.id, user, langOf(user)));
  if (text === '/hisob') return void (await say(msg.chat.id, accountText(await getAccount(user.id)), { reply_markup: mainKeyboard }));
  if (text === '/admin') {
    if ((await adminIds()).includes(user.id)) return void (await showAdmin(msg.chat.id));
    return void (await say(msg.chat.id, 'Bu buyruq faqat admin uchun.'));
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
