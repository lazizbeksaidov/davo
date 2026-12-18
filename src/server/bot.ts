// Telegram bot mantiqi. Bot — kirish eshigi va to'lov kanali:
//   foydalanuvchi: /start, Obuna (karta + chek yuborish), Hisobim
//   admin: chek ostidagi Tasdiqlash / Rad etish tugmalari, /admin (navbat va hisobot)
import { SUB_DAYS, SUB_PRICE, adminIds, awaiting, billingSummary, claimAdmin, contentKey, createPayment, decidePayment, fileKey, formatDate, formatSum, getAccount, isPro, pendingPayments, setAwaiting, type Payment } from './billing.js';
import { BOT_LIMITS, chatText, chatVoice, resetChat } from './bot-chat.js';
import { getDb, recordEvent, upsertAccount } from './store.js';
import { APP_URL, BUILD_TAG, MINI_APP_URL, tg, tgDownload } from './telegram.js';
import { DISCLAIMER } from '../domain/legal.js';

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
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

const WELCOME =
  "<b>Assalomu alaykum! Men Davo — huquqiy muammoda yordam beradigan ovozli yordamchiman.</b>\n\n" +
  "Muammoingizni shu yerga <b>yozing</b> yoki <b>ovozli xabar</b> yuboring — o'zbekcha, o'z so'zingiz bilan. Masalan:\n" +
  "• «Ajrashdim, oyligim 5 million, 2 ta bolam bor»\n• «Ikki oydan beri oyligimni berishmayapti»\n• «Qo'shnim 10 million qarzini qaytarmayapti»\n\n" +
  "Hisoblab beraman, ariza tayyorlayman va qayerga murojaat qilishni ko'rsataman.\n\n" +
  `<i>${DISCLAIMER} Yozganlaringiz javob berish uchun AI xizmatiga yuboriladi; suhbat bir sutkadan keyin unutiladi.</i>`;

/** Telegram bir yangilanishni qayta yuborsa (javob kechiksa), ikkinchi marta ishlanmaydi */
async function firstTime(updateId: number | undefined): Promise<boolean> {
  if (!updateId) return true;
  const d = await getDb();
  if (!d) return true;
  try {
    await d.doc(`botUpdates/${updateId}`).create({ at: Date.now() });
    return true;
  } catch {
    return false;
  }
}

// ---------- matnlar (test qilinadi) ----------

export function subscriptionText(card: string, owner: string): string {
  if (!card)
    return "⭐ <b>Davo obunasi</b>\n\nTo'lov hozircha ulanmagan. So'rovingizni qayd etdik — ulanishi bilan shu yerda xabar beramiz.";
  return (
    `⭐ <b>Davo obunasi — ${formatSum(SUB_PRICE)} / ${SUB_DAYS} kun</b>\n\n` +
    `• 30 daqiqa jonli ovozli suhbat\n• Kuniga ${BOT_LIMITS.pro.text} tagacha yozma savol (bepul tarifda ${BOT_LIMITS.free.text} ta)\n• Qadam-baqadam qo'llanmalar, kalkulyatorlar va arizalar\n\n` +
    `<b>To'lash:</b>\n1. Shu kartaga ${formatSum(SUB_PRICE)} o'tkazing:\n<code>${esc(card)}</code>${owner ? `\n${esc(owner)}` : ''}\n` +
    "2. Chek rasmini (skrinshot) shu yerga yuboring.\n\nChekni tekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida."
  );
}

export function accountText(acc: { plan?: string; proUntil?: number } | undefined, now = Date.now()): string {
  return isPro(acc, now)
    ? `👤 <b>Hisobingiz</b>\n\nObuna: faol ✅\nAmal qilish muddati: ${formatDate(acc!.proUntil!)} gacha.`
    : "👤 <b>Hisobingiz</b>\n\nObuna: yo'q (bepul tarif).\nJonli ovozli suhbat va cheklovsiz savollar uchun obunani yoqing.";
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

async function onReceipt(msg: TgMessage, user: TgUser) {
  const acc = await getAccount(user.id);
  if (!awaiting(acc?.awaitingReceipt ?? undefined)) return say(msg.chat.id, "Chek yuborish uchun avval «⭐ Obuna» tugmasini bosing.", { reply_markup: mainKeyboard });
  const photo = msg.photo?.[msg.photo.length - 1];
  const file = photo ?? msg.document!;
  if (msg.document && !/^(image\/|application\/pdf)/.test(msg.document.mime_type || '')) return say(msg.chat.id, 'Chekni rasm yoki PDF ko\'rinishida yuboring.');
  const bytes = await tgDownload(file.file_id);
  const keys = [fileKey(file.file_unique_id), ...(bytes ? [contentKey(bytes)] : [])];
  const r = await createPayment({ tgId: user.id, name: fullName(user), username: user.username ?? null, fileId: file.file_id, isPhoto: !!photo, keys });
  if (!r.ok) {
    return say(msg.chat.id, r.reason === 'duplicate' ? "Bu chek oldin yuborilgan. Yangi to'lov qilgan bo'lsangiz, o'sha to'lovning chekini yuboring." : "Chekni hozir qabul qila olmadik. Birozdan keyin qayta yuboring.");
  }
  const sent = await sendReceiptToAdmins(r.payment);
  if (!sent) console.error('bot: admin sozlanmagan, to\'lov kutmoqda', r.payment.id);
  return say(msg.chat.id, `Chek qabul qilindi ✅ (№${r.payment.id})\nTekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida. Natijasini shu yerga yozamiz.`);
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
  const s = await billingSummary();
  const text =
    `🛠 <b>Davo admin</b>\n\nKutayotgan to'lovlar: <b>${s.pending}</b>\nFaol obunachilar: <b>${s.subscribers}</b>\n` +
    `Ro'yxatdan o'tganlar: <b>${s.registered}</b>\nTushum (14 kun): <b>${formatSum(s.revenue14d)}</b> · ${s.paid14d} ta to'lov`;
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
    const withPhoto = (await tg('sendPhoto', { chat_id: msg.chat.id, photo: `${APP_URL}/img/bot-welcome.jpg?v=${BUILD_TAG}`, caption: WELCOME, parse_mode: 'HTML', reply_markup: mainKeyboard })) as { ok: boolean };
    if (!withPhoto.ok) await say(msg.chat.id, WELCOME, { reply_markup: mainKeyboard });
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
  if (msg.photo?.length || msg.document) return void (await onReceipt(msg, user));
  const voice = msg.voice ?? msg.audio;
  if (voice) return void (await chatVoice(msg.chat.id, user.id, voice));
  if (text.startsWith('/')) return void (await say(msg.chat.id, "Bunday buyruq yo'q. Savolingizni oddiy matn yoki ovozli xabar qilib yuboring.", { reply_markup: mainKeyboard }));
  if (text) return void (await chatText(msg.chat.id, user.id, text));
  await say(msg.chat.id, 'Savolingizni matn yoki ovozli xabar qilib yuboring.', { reply_markup: mainKeyboard });
}
