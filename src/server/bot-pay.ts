// Botdagi to'lov yo'li: obuna taklifi → chek → adminlarga yetkazish → admin qarori → to'lovchiga xabar; hisob matni ham shu yerda.
// Foydalanuvchiga boradigan matnlar u botda tanlagan tilda (./bot-lang.ts); adminlarga boradigan xabarlar o'zbekcha.
import type { Lang } from '../domain/lang.js';
import { sniffMime } from './analyze.js';
import { SUB_DAYS, SUB_PRICE, adminIds, contentKey, createPayment, decidePayment, fileKey, formatDate, formatSum, getAccount, isPro, openPayment, pendingPayments, setAwaiting, type Payment, type PendingFile } from './billing.js';
import { BOT_LIMITS } from './bot-chat.js';
import { langFor } from './bot-lang.js';
import { REF_NEEDED, hasDiscount, priceFor } from './referral.js';
import { recordEvent } from './store.js';
import { MINI_APP_URL, tg, tgDownload } from './telegram.js';

const PAY_CARD = () => (process.env.PAY_CARD || '').trim();
const PAY_OWNER = () => (process.env.PAY_OWNER || '').trim();

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const oops = (what: string, e: unknown) => console.error(`bot pay: ${what}`, String(e).slice(0, 160));

// ---------- matnlar (test qilinadi) ----------

interface Texts {
  open: string;
  sub: string;
  me: string;
  /** To'lov ulanmagan */
  offline: string;
  offer: (price: string) => string;
  discount: (full: string) => string;
  perks: string;
  soon: string;
  invite: string;
  pay: (price: string) => string;
  send: string;
  accountPro: (until: string) => string;
  accountFree: string;
  notReceipt: string;
  pending: string;
  /** Chek yuborilgan va tekshirilyapti: karta qayta ko'rsatilmaydi */
  checking: (id: string) => string;
  /** Hisob matnidagi qator: tekshirilayotgan chek */
  accountPending: (id: string) => string;
  duplicate: string;
  failed: string;
  accepted: (id: string) => string;
  /** Chek yozildi, lekin hech bir adminga yetmadi */
  saved: (id: string) => string;
  approved: (until: string) => string;
  rejected: (id: string) => string;
}

const T: Record<Lang, Texts> = {
  uz: {
    open: '🎙 Davoni ochish',
    sub: '⭐ Obuna',
    me: '👤 Hisobim',
    offline: "⭐ <b>Davo obunasi</b>\n\nTo'lov hozircha ulanmagan. So'rovingizni qayd etdik — ulanishi bilan shu yerda xabar beramiz.",
    offer: (price) => `⭐ <b>Davo obunasi — ${price} / ${SUB_DAYS} kun</b>`,
    discount: (full) => `🎁 50% chegirma: ${REF_NEEDED} ta do'st taklif qilganingiz uchun (odatdagi narx ${full}).`,
    perks: `• 15 daqiqa jonli ovozli suhbat\n• Hujjat tahlili to'liq: barcha xavflar, yetishmayotgan shartlar va nima qilish kerakligi\n• Ta'til kalkulyatori: ta'til puli, bo'shaganda kompensatsiya\n• Kuniga ${BOT_LIMITS.pro.text} tagacha yozma savol (bepul tarifda ${BOT_LIMITS.free.text} ta)\n• Qadam-baqadam qo'llanmalar, kalkulyatorlar va arizalar`,
    soon: '<i>Tez orada: «Oila» va «Advokat» tariflari.</i>',
    invite: `🎁 ${REF_NEEDED} ta do'stni taklif qilsangiz — 50% chegirma: /taklif`,
    pay: (price) => `<b>To'lash:</b>\n1. Shu kartaga ${price} o'tkazing:`,
    send: '2. Chek rasmini (skrinshot) shu yerga yuboring.\n\nChekni tekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida.',
    accountPro: (until) => `👤 <b>Hisobingiz</b>\n\nObuna: faol ✅\nAmal qilish muddati: ${until} gacha.`,
    accountFree: "👤 <b>Hisobingiz</b>\n\nObuna: yo'q (bepul tarif).\n15 daqiqa jonli suhbat va ko'proq savol uchun obunani yoqing.",
    notReceipt: "Chekni o'qib bo'lmadi: u rasm yoki PDF bo'lishi kerak (6 MB gacha). Chek rasmini (skrinshot) qayta yuboring.",
    pending: 'Oldingi chekingiz hali tekshirilyapti. Natijasini shu yerga yozamiz — yana yuborish shart emas.',
    checking: (id) => `Chekingiz (№${id}) tekshirilyapti ⏳ Natijasini shu yerga yozamiz — qayta to'lash yoki chekni yana yuborish shart emas.\nYana bir marta to'lagan bo'lsangiz, adminga yozing: /murojaat`,
    accountPending: (id) => `\n\nChek №${id} tekshirilyapti ⏳`,
    duplicate: "Bu chek oldin yuborilgan. Yangi to'lov qilgan bo'lsangiz, o'sha to'lovning chekini yuboring.",
    failed: 'Chekni hozir qabul qila olmadik. Birozdan keyin qayta yuboring.',
    accepted: (id) => `Chek qabul qilindi ✅ (№${id})\nTekshirib, obunani yoqamiz — odatda 10–30 daqiqa ichida. Natijasini shu yerga yozamiz.`,
    saved: (id) => `Chek saqlandi ✅ (№${id})\nHozir uni tekshiruvchiga yetkaza olmadik, shuning uchun keyinroq tekshiriladi. Natijasini shu yerga yozamiz — qayta yuborish shart emas.`,
    approved: (until) => `To'lovingiz tasdiqlandi ✅\nDavo obunasi ${until} gacha faol. Endi 15 daqiqa jonli suhbat va kengaytirilgan savollar ochiq.`,
    rejected: (id) => `To'lov topilmadi ❌ (chek №${id}).\nKartaga o'tkazma tushmagan ko'rinadi. To'lagan bo'lsangiz, to'g'ri chekni qayta yuboring.`,
  },
  ru: {
    open: '🎙 Открыть Davo',
    sub: '⭐ Подписка',
    me: '👤 Мой аккаунт',
    offline: '⭐ <b>Подписка Davo</b>\n\nОплата пока не подключена. Мы записали ваш запрос — как только подключим, сообщим здесь.',
    offer: (price) => `⭐ <b>Подписка Davo — ${price} / ${SUB_DAYS} дней</b>`,
    discount: (full) => `🎁 Скидка 50%: за то, что вы пригласили ${REF_NEEDED} друзей (обычная цена ${full}).`,
    perks: `• 15 минут живого голосового разговора\n• Полный анализ документа: все риски, недостающие условия и что делать\n• Калькулятор отпускных: отпускные и компенсация при увольнении\n• До ${BOT_LIMITS.pro.text} письменных вопросов в день (в бесплатном тарифе — ${BOT_LIMITS.free.text})\n• Пошаговые инструкции, калькуляторы и заявления`,
    soon: '<i>Скоро: тарифы «Семья» и «Адвокат».</i>',
    invite: `🎁 Пригласите ${REF_NEEDED} друзей — скидка 50%: /taklif`,
    pay: (price) => `<b>Как оплатить:</b>\n1. Переведите ${price} на эту карту:`,
    send: '2. Отправьте сюда фото (скриншот) чека.\n\nМы проверим чек и включим подписку — обычно за 10–30 минут.',
    accountPro: (until) => `👤 <b>Ваш аккаунт</b>\n\nПодписка: активна ✅\nДействует до ${until}.`,
    accountFree: '👤 <b>Ваш аккаунт</b>\n\nПодписка: нет (бесплатный тариф).\nПодключите подписку — это 15 минут живого разговора и больше вопросов.',
    notReceipt: 'Не удалось прочитать чек: это должно быть фото или PDF (до 6 МБ). Отправьте фото (скриншот) чека ещё раз.',
    pending: 'Ваш предыдущий чек ещё проверяется. Результат напишем сюда — отправлять ещё раз не нужно.',
    checking: (id) => `Ваш чек (№${id}) проверяется ⏳ Результат напишем сюда — платить ещё раз или снова отправлять чек не нужно.\nЕсли вы оплатили ещё раз, напишите администратору: /murojaat`,
    accountPending: (id) => `\n\nЧек №${id} проверяется ⏳`,
    duplicate: 'Этот чек уже отправляли. Если вы сделали новый платёж, отправьте чек именно этого платежа.',
    failed: 'Сейчас не удалось принять чек. Отправьте его чуть позже.',
    accepted: (id) => `Чек принят ✅ (№${id})\nПроверим и включим подписку — обычно за 10–30 минут. Результат напишем сюда.`,
    saved: (id) => `Чек сохранён ✅ (№${id})\nСейчас не удалось передать его на проверку, поэтому проверим позже. Результат напишем сюда — отправлять ещё раз не нужно.`,
    approved: (until) => `Оплата подтверждена ✅\nПодписка Davo активна до ${until}. Теперь доступны 15 минут живого разговора и расширенный лимит вопросов.`,
    rejected: (id) => `Платёж не найден ❌ (чек №${id}).\nПохоже, перевод на карту не поступил. Если вы оплатили, отправьте правильный чек ещё раз.`,
  },
  en: {
    open: '🎙 Open Davo',
    sub: '⭐ Subscribe',
    me: '👤 My account',
    offline: '⭐ <b>Davo subscription</b>\n\nPayment is not connected yet. We have noted your request and will tell you here as soon as it is.',
    offer: (price) => `⭐ <b>Davo subscription — ${price} / ${SUB_DAYS} days</b>`,
    discount: (full) => `🎁 50% off: because you invited ${REF_NEEDED} friends (the usual price is ${full}).`,
    perks: `• 15 minutes of live voice conversation\n• Full document check: all risks, missing terms and what to do\n• Vacation calculator: vacation pay and compensation on leaving\n• Up to ${BOT_LIMITS.pro.text} written questions a day (${BOT_LIMITS.free.text} on the free plan)\n• Step-by-step guides, calculators and applications`,
    soon: '<i>Coming soon: the “Family” and “Lawyer” plans.</i>',
    invite: `🎁 Invite ${REF_NEEDED} friends — 50% off: /taklif`,
    pay: (price) => `<b>How to pay:</b>\n1. Transfer ${price} to this card:`,
    send: '2. Send a photo (screenshot) of the receipt here.\n\nWe will check the receipt and turn the subscription on — usually within 10–30 minutes.',
    accountPro: (until) => `👤 <b>Your account</b>\n\nSubscription: active ✅\nValid until ${until}.`,
    accountFree: '👤 <b>Your account</b>\n\nSubscription: none (free plan).\nSubscribe for 15 minutes of live voice and more questions.',
    notReceipt: 'We could not read the receipt: it must be a photo or a PDF (up to 6 MB). Please send a photo (screenshot) of the receipt again.',
    pending: 'Your previous receipt is still being checked. We will write the result here — no need to send it again.',
    checking: (id) => `Your receipt (No. ${id}) is being checked ⏳ We will write the result here — no need to pay again or resend the receipt.\nIf you paid a second time, write to the admin: /murojaat`,
    accountPending: (id) => `\n\nReceipt No. ${id} is being checked ⏳`,
    duplicate: 'This receipt was already sent. If you made a new payment, send the receipt for that payment.',
    failed: 'We could not accept the receipt right now. Please send it again a little later.',
    accepted: (id) => `Receipt received ✅ (No. ${id})\nWe will check it and turn the subscription on — usually within 10–30 minutes. We will write the result here.`,
    saved: (id) => `Receipt saved ✅ (No. ${id})\nWe could not pass it on for checking right now, so it will be checked later. We will write the result here — no need to send it again.`,
    approved: (until) => `Your payment is confirmed ✅\nYour Davo subscription is active until ${until}. 15 minutes of live voice and the higher question limit are now open.`,
    rejected: (id) => `Payment not found ❌ (receipt No. ${id}).\nThe transfer does not seem to have reached the card. If you paid, please send the correct receipt again.`,
  },
};

export const mainKeyboard = (lang: Lang = 'uz') => ({ inline_keyboard: [[{ text: T[lang].open, web_app: { url: MINI_APP_URL } }], [{ text: T[lang].sub, callback_data: 'sub' }, { text: T[lang].me, callback_data: 'me' }]] });

export function subscriptionText(card: string, owner: string, price = SUB_PRICE, discount = false, invite = !discount, lang: Lang = 'uz'): string {
  const t = T[lang];
  if (!card) return t.offline;
  return (
    `${t.offer(formatSum(price, lang))}\n` +
    (discount ? `${t.discount(formatSum(SUB_PRICE, lang))}\n\n` : '\n') +
    `${t.perks}\n\n${t.soon}\n\n` +
    (invite && !discount ? `${t.invite}\n\n` : '') +
    `${t.pay(formatSum(price, lang))}\n<code>${esc(card)}</code>${owner ? `\n${esc(owner)}` : ''}\n` +
    t.send
  );
}

/** `open` — tekshirilayotgan chek raqami (openPayment): bo'lsa, hisob matnida ham aytiladi */
export function accountText(acc: { plan?: string; proUntil?: number } | undefined, now = Date.now(), lang: Lang = 'uz', open: string | null = null): string {
  return (isPro(acc, now) ? T[lang].accountPro(formatDate(acc!.proUntil!)) : T[lang].accountFree) + (open ? T[lang].accountPending(open) : '');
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

// ---------- foydalanuvchi: obuna va chek ----------

/** Tekshirilayotgan chek raqami; o'qib bo'lmasa — null (hisob va obuna oynasi baribir ko'rsatiladi) */
const openOf = (acc: Parameters<typeof openPayment>[0]) => openPayment(acc).catch((e) => (oops("kutilayotgan to'lov", e), null));

/** /hisob va «Hisobim»: tarif va (bo'lsa) tekshirilayotgan chek */
export async function showAccount(chatId: number, tgId: number, lang: Lang) {
  const acc = await getAccount(tgId);
  return say(chatId, accountText(acc, Date.now(), lang, await openOf(acc)), { reply_markup: mainKeyboard(lang) });
}

export async function showSubscription(chatId: number, tgId: number, lang: Lang) {
  const acc = await getAccount(tgId);
  const open = await openOf(acc);
  if (isPro(acc)) return say(chatId, accountText(acc, Date.now(), lang, open), { reply_markup: mainKeyboard(lang) });
  // Chek yuborilgan va hali tekshirilyapti: karta qayta ko'rsatilmaydi — odam o'sha obuna uchun ikkinchi marta to'lab qo'ymasin
  if (open) return say(chatId, T[lang].checking(open), { reply_markup: mainKeyboard(lang) });
  await setAwaiting(tgId, !!PAY_CARD());
  if (!PAY_CARD()) await recordEvent('sub_interest').catch(() => {});
  return say(chatId, subscriptionText(PAY_CARD(), PAY_OWNER(), priceFor(acc), hasDiscount(acc), !acc?.refDiscountUsed, lang));
}

/** Chekni bitta chatga (admin) tugmalari bilan yuboradi */
const sendReceipt = (chatId: number, p: Payment) => {
  const base = { chat_id: chatId, caption: adminCaption(p), parse_mode: 'HTML', reply_markup: decisionKeyboard(p.id) };
  return tg(p.isPhoto ? 'sendPhoto' : 'sendDocument', p.isPhoto ? { ...base, photo: p.fileId } : { ...base, document: p.fileId });
};

/** Chekni adminlarga yuboradi va nechtasiga yetganini qaytaradi: bittasiga yetmasa (xato, bloklangan bot), qolganlariga baribir boradi */
async function sendReceiptToAdmins(p: Payment): Promise<number> {
  const admins = await adminIds().catch((e) => (oops("adminlar ro'yxati", e), [] as number[]));
  const sent = await Promise.all(
    admins.map(async (admin) => {
      const r = await sendReceipt(admin, p).catch((e) => ({ ok: false, description: String(e) }));
      if (!r.ok) oops(`chek adminga yetmadi (${admin})`, r.description);
      return r.ok === true;
    }),
  );
  return sent.filter(Boolean).length;
}

/**
 * Chek fayli rasm yoki PDF ekani baytlardan. iPhone chekni fayl qilib yuborsa HEIC/HEIF (ISO-BMFF: 4–7 baytda «ftyp» va rasm brendi)
 * bo'ladi — u ham qabul qilinadi (adminga hujjat sifatida boradi). Tahlil kirishi (sniffMime) o'zgarmaydi.
 */
export function receiptKind(b: Uint8Array): string | null {
  const known = sniffMime(b);
  if (known) return known;
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1', 'avif'].includes(ascii(8, 12))) return 'image/heic';
  return null;
}

export async function onReceipt(chatId: number, who: { tgId: number; name: string; username: string | null }, f: PendingFile, lang: Lang) {
  const t = T[lang];
  const bytes = await tgDownload(f.fileId);
  // Chek adminlarga bot nomidan boradi: rasm yoki PDF ekani fayl tarkibidan tekshiriladi (yuboruvchi aytgan fayl turiga ishonilmaydi)
  if (!bytes || !receiptKind(bytes)) return say(chatId, t.notReceipt);
  const acc = await getAccount(who.tgId);
  const r = await createPayment({ ...who, fileId: f.fileId, isPhoto: f.isPhoto, keys: [fileKey(f.uniqueId), contentKey(bytes)], amount: priceFor(acc), discount: hasDiscount(acc) });
  // Chek tekshirilyapti: raqami bilan aytiladi va ikkinchi to'lov bo'lsa adminga qanday yetkazish ko'rsatiladi
  const open = acc?.pendingPayment && /^[0-9a-f]{12}$/.test(acc.pendingPayment) ? acc.pendingPayment : null;
  if (!r.ok) return say(chatId, r.reason === 'pending' ? (open ? t.checking(open) : t.pending) : r.reason === 'duplicate' ? t.duplicate : t.failed);
  // To'lov yozildi. Adminlarga yetkazishdagi xato foydalanuvchini javobsiz qoldirmaydi: chek navbatda turadi (/admin → to'lovlar navbati)
  const delivered = await sendReceiptToAdmins(r.payment).catch((e) => (oops('chekni yuborish', e), 0));
  if (!delivered) oops("chek hech bir adminga yetmadi, to'lov navbatda kutmoqda", r.payment.id);
  return say(chatId, delivered ? t.accepted(r.payment.id) : t.saved(r.payment.id));
}

// ---------- admin: qaror ----------

/** To'lovchiga qaror uning o'zi tanlagan tilda aytiladi. false — xabar yetmadi */
async function tellPayer(p: Payment, proUntil: number | undefined): Promise<boolean> {
  try {
    const lang = await langFor(p.tgId);
    const r = p.status === 'approved' ? await say(p.tgId, T[lang].approved(formatDate(proUntil ?? Date.now())), { reply_markup: mainKeyboard(lang) }) : await say(p.tgId, T[lang].rejected(p.id));
    if (!r.ok) oops(`qaror to'lovchiga yetmadi (${p.tgId})`, r.description);
    return r.ok === true;
  } catch (e) {
    oops(`qaror to'lovchiga yetmadi (${p.tgId})`, e);
    return false;
  }
}

export async function onDecision(cb: { id: string; from: { id: number }; message?: { message_id: number; chat: { id: number } } }, d: { approve: boolean; id: string }) {
  const answer = (text: string, alert = false) => tg('answerCallbackQuery', { callback_query_id: cb.id, text, ...(alert ? { show_alert: true } : {}) });
  const r = await decidePayment(d.id, d.approve, cb.from.id);
  if (!r) return answer("To'lov topilmadi", true);
  const p = r.payment;
  // To'lovchi birinchi bo'lib xabar oladi: admin xabarini yangilash yoki tugmaga javob xato bersa ham obuna yoqilgani unga aytilgan bo'ladi
  const told = r.changed ? await tellPayer(p, r.proUntil) : true;
  if (cb.message) await tg('editMessageCaption', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, caption: adminCaption(p), parse_mode: 'HTML' }).catch((e) => oops('admin xabarini yangilash', e));
  if (!r.changed) return answer(p.status === 'approved' ? 'Oldin tasdiqlangan' : 'Oldin rad etilgan');
  // Xabar yetmagan bo'lsa admin buni biladi va odamga o'zi yozishi mumkin
  return answer(`${d.approve ? 'Tasdiqlandi' : 'Rad etildi'}${told ? '' : ' — foydalanuvchiga xabar yetmadi'}`, !told);
}

export async function showQueue(chatId: number) {
  const list = await pendingPayments(10);
  if (!list.length) return say(chatId, "Kutayotgan to'lov yo'q ✅");
  for (const p of list) await sendReceipt(chatId, p);
}
