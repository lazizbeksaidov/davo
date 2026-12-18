// Telegram bot mantiqi. Bot — kirish eshigi va to'lov kanali:
//   foydalanuvchi: /start, Obuna (karta + chek yuborish), Hisobim
//   admin: chek ostidagi Tasdiqlash / Rad etish tugmalari, /admin (navbat va hisobot)
import { SUB_DAYS, SUB_PRICE, adminIds, awaiting, billingSummary, claimAdmin, contentKey, createPayment, decidePayment, fileKey, formatDate, formatSum, getAccount, isPro, pendingPayments, setAwaiting, setPendingFile, type Payment, type PendingFile } from './billing.js';
import { BOT_LIMITS, chatText, chatVoice, resetChat } from './bot-chat.js';
import { chatDocument } from './bot-docs.js';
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

const LAWYER: Record<Lang, { offer: string; join: string; thanks: string }> = {
  uz: { offer: "Davo foydalanuvchilari murakkab ishlarda advokat so'raydi. Shunday so'rovlarni qabul qilishni xohlaysizmi? Ro'yxat ochilganda birinchi bo'lib xabar beramiz.", join: "✅ Ha, ro'yxatga qo'shing", thanks: "Rahmat! Advokatlar ro'yxatiga yozildingiz. Ishga tushganda shu yerga xabar beramiz." },
  ru: { offer: 'Пользователи Davo в сложных делах просят адвоката. Хотите получать такие обращения? Сообщим первым, когда откроем список.', join: '✅ Да, добавьте меня', thanks: 'Спасибо! Вы в списке адвокатов. Когда запустим, напишем сюда.' },
  en: { offer: 'Davo users ask for a lawyer in complex cases. Would you like to receive such requests? We will tell you first when the list opens.', join: '✅ Yes, add me', thanks: 'Thank you! You are on the lawyers list. We will message you here when it launches.' },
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
  return { inline_keyboard: [[{ text: t.open, web_app: { url: MINI_APP_URL } }], [ex('wage'), ex('aliment')], [ex('debt'), { text: t.sub, callback_data: 'sub' }]] };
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

export function subscriptionText(card: string, owner: string): string {
  if (!card)
    return "⭐ <b>Davo obunasi</b>\n\nTo'lov hozircha ulanmagan. So'rovingizni qayd etdik — ulanishi bilan shu yerda xabar beramiz.";
  return (
    `⭐ <b>Davo obunasi — ${formatSum(SUB_PRICE)} / ${SUB_DAYS} kun</b>\n\n` +
    `• 30 daqiqa jonli ovozli suhbat\n• Hujjat tahlili to'liq: barcha xavflar, yetishmayotgan shartlar va nima qilish kerakligi\n• Kuniga ${BOT_LIMITS.pro.text} tagacha yozma savol (bepul tarifda ${BOT_LIMITS.free.text} ta)\n• Qadam-baqadam qo'llanmalar, kalkulyatorlar va arizalar\n\n<i>Tez orada: «Oila» va «Advokat» tariflari.</i>\n\n` +
    `<b>To'lash:</b>\n1. Shu kartaga ${formatSum(SUB_PRICE)} o'tkazing:\n<code>${esc(card)}</code>${owner ? `\n${esc(owner)}` : ''}\n` +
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
  return `💳 <b>Obuna to'lovi</b>\n${who}\nSumma: ${formatSum(p.amount)}\nChek №${p.id}${state}`;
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
  return say(chatId, subscriptionText(PAY_CARD(), PAY_OWNER()));
}

async function onReceipt(chatId: number, user: TgUser, f: PendingFile) {
  const bytes = await tgDownload(f.fileId);
  const keys = [fileKey(f.uniqueId), ...(bytes ? [contentKey(bytes)] : [])];
  const r = await createPayment({ tgId: user.id, name: fullName(user), username: user.username ?? null, fileId: f.fileId, isPhoto: f.isPhoto, keys });
  if (!r.ok) {
    return say(chatId, r.reason === 'pending' ? "Oldingi chekingiz hali tekshirilyapti. Natijasini shu yerga yozamiz — yana yuborish shart emas." : r.reason === 'duplicate' ? "Bu chek oldin yuborilgan. Yangi to'lov qilgan bo'lsangiz, o'sha to'lovning chekini yuboring." : "Chekni hozir qabul qila olmadik. Birozdan keyin qayta yuboring.");
  }
  const sent = await sendReceiptToAdmins(r.payment);
  if (!sent) console.error('bot: admin sozlanmagan, to\'lov kutmoqda', r.payment.id);
  return say(chatId, `Chek qabul qilindi ✅ (№${r.payment.id})\nTekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida. Natijasini shu yerga yozamiz.`);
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
    const isAdmin = (decision || cb.data?.startsWith('adm:')) ? (await adminIds()).includes(cb.from.id) : false;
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
      await markLawyerLead(cb.from.id);
      await recordEvent('lawyer_lead');
      return void (await say(chatId, LAWYER[lang].thanks));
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
    if (param.startsWith('adm_')) {
      const ok = await claimAdmin(param.slice(4), user.id);
      return void (await say(msg.chat.id, ok ? "Siz endi Davo adminisiz ✅\nTo'lov cheklari shu yerga keladi. Boshqaruv: /admin" : "Havola eskirgan yoki noto'g'ri."));
    }
    if (param === 'sub') return void (await showSubscription(msg.chat.id, user));
    const lang = langOf(user);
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
