// Botdagi advokat so'rovlari: fuqaro muammosini qisqa yozadi → so'rov 3 tagacha mos advokatga boradi → birinchi bo'lib
// «Qabul qilaman»ni bosgan advokat mijoz kontaktini oladi. Bu fayl faqat suhbatni yuritadi: savol berish, tugmalarga javob,
// kabinet tugmasi. Advokatlarni tanlash, ularga va adminlarga xabar, kontakt almashish — ./lead-flow.ts da (ilova ham o'shani chaqiradi).
import type { Lang } from '../domain/lang.js';
import { LAW_AREAS, lawyerAreaOf } from '../domain/lawyers.js';
import { adminIds } from './billing.js';
import { CABINET_URL, LEAD_CB_RE, acceptLead, resendLead, submitLead } from './lead-flow.js';
import { lawyerStatus } from './lawyers.js';
import type { NewLead, TakeResult } from './leads.js';
import { maskPII } from './pii.js';
import { getDb, recordEvent } from './store.js';
import { MINI_APP_URL, tg } from './telegram.js';

/** So'rov egasi. Ismi va kontakti advokatga faqat u so'rovni qabul qilgach ko'rsatiladi (lead-flow shunday yuboradi). */
export type LeadFrom = Pick<NewLead, 'tgId' | 'name' | 'username'>;

/** Tavsif shuncha vaqt kutiladi; undan keyin yozilgan matn oddiy savol bo'lib Davoga boradi */
const DRAFT_TTL_MS = 30 * 60_000;
/** Hisob hujjatidagi `leadDraft` maydoni: fuqarodan tavsif kutilyapti */
interface LeadDraft {
  area: string | null;
  at: number;
}

/** «Yozmasdan yuborish» tugmasi yo'nalishni o'zida olib yuradi: holat o'chgan yoki eskirgan bo'lsa ham ishlaydi */
const SKIP_RE = /^lead:skip(?::([a-z]{2,12}))?$/;

interface Texts {
  title: string;
  ask: string;
  skip: string;
  sent: (n: number) => string;
  none: string;
  again: string;
  failed: string;
  retry: string;
  open: string;
  take: Record<TakeResult, string>;
  busy: string;
  adminOnly: string;
  more: (n: number) => string;
  moreNone: string;
  moreGone: string;
  cabinetButton: string;
  cabinet: string;
  cabinetPending: string;
  cabinetJoin: string;
}

const T: Record<Lang, Texts> = {
  uz: {
    title: "🙋 <b>Advokat so'rovi</b>",
    ask: "Muammoingizni 1–3 gap bilan yozib yuboring. Matn 3 tagacha mos advokatga boradi; ismingiz va Telegram kontaktingizni faqat so'rovni qabul qilgan advokat ko'radi.\n\n⚠️ Pasport yoki JShShIR raqamini yozmang.",
    skip: '➡️ Yozmasdan yuborish',
    sent: (n) => `So'rovingiz ${n} ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat sizga Telegram orqali yozadi.`,
    none: "So'rovingiz qabul qilindi ✅ Hozircha mos advokat yo'q — topilishi bilan xabar beramiz.",
    again: "So'rovingiz bizda bor ✅ Mos advokat topilganda xabar beramiz.",
    failed: "So'rovni hozir yuborib bo'lmadi. Birozdan keyin qayta urinib ko'ring.",
    retry: '🔁 Qayta urinish',
    open: '🎙 Davoni ochish',
    take: {
      ok: 'Qabul qilindi ✅ Mijoz kontakti sizga yuborildi.',
      taken: "Bu so'rovni boshqa advokat qabul qilib bo'ldi.",
      not_yours: "Bu so'rov sizga yuborilmagan.",
      not_lawyer: "So'rovni faqat ro'yxatdagi (tasdiqlangan) advokat qabul qila oladi.",
      gone: "So'rov topilmadi: u eskirgan yoki o'chirilgan.",
    },
    busy: "Hozir bajarib bo'lmadi. Birozdan keyin qayta bosing.",
    adminOnly: 'Bu tugma faqat admin uchun.',
    more: (n) => `Yana ${n} ta advokatga yuborildi`,
    moreNone: 'Mos advokat qolmadi',
    moreGone: "So'rov allaqachon qabul qilingan yoki topilmadi",
    cabinetButton: '🗂 Kabinet',
    cabinet: "Advokat kabinetingiz: sizga kelgan so'rovlar va qabul qilganlaringiz shu yerda.",
    cabinetPending: "Arizangiz ko'rib chiqilmoqda. Tasdiqlangach kabinet ochiladi — shu yerga xabar beramiz.",
    cabinetJoin: "Kabinet — Davo ro'yxatidagi advokatlar uchun. Ro'yxatga qo'shilish: /advokat",
  },
  ru: {
    title: '🙋 <b>Запрос адвокату</b>',
    ask: 'Опишите проблему в 1–3 предложениях. Текст получат до 3 подходящих адвокатов; ваше имя и контакт в Telegram увидит только адвокат, который примет запрос.\n\n⚠️ Не пишите номер паспорта или ПИНФЛ.',
    skip: '➡️ Отправить без описания',
    sent: (n) => `Запрос отправлен ${n === 1 ? 'одному адвокату' : `${n} адвокатам`} ✅ Первый, кто его примет, напишет вам в Telegram.`,
    none: 'Запрос принят ✅ Подходящего адвоката пока нет — сообщим, как только найдём.',
    again: 'Ваш запрос уже у нас ✅ Сообщим, когда найдём подходящего адвоката.',
    failed: 'Сейчас не удалось отправить запрос. Попробуйте чуть позже.',
    retry: '🔁 Повторить',
    open: '🎙 Открыть Davo',
    take: {
      ok: 'Принято ✅ Контакт клиента отправлен вам.',
      taken: 'Этот запрос уже принял другой адвокат.',
      not_yours: 'Этот запрос вам не отправлялся.',
      not_lawyer: 'Принимать запросы может только адвокат из списка (подтверждённый).',
      gone: 'Запрос не найден: он устарел или удалён.',
    },
    busy: 'Сейчас не получилось. Нажмите ещё раз чуть позже.',
    adminOnly: 'Эта кнопка только для администратора.',
    more: (n) => `Отправлено ещё ${n === 1 ? 'одному адвокату' : `${n} адвокатам`}`,
    moreNone: 'Подходящих адвокатов не осталось',
    moreGone: 'Запрос уже принят или не найден',
    cabinetButton: '🗂 Кабинет',
    cabinet: 'Ваш кабинет адвоката: здесь запросы, которые вам пришли, и те, что вы приняли.',
    cabinetPending: 'Ваша заявка на рассмотрении. После подтверждения откроется кабинет — сообщим здесь.',
    cabinetJoin: 'Кабинет — для адвокатов из списка Davo. Попасть в список: /advokat',
  },
  en: {
    title: '🙋 <b>Lawyer request</b>',
    ask: 'Describe your problem in 1–3 sentences. The text goes to up to 3 matching lawyers; your name and Telegram contact are shown only to the lawyer who accepts the request.\n\n⚠️ Do not write your passport or PINFL number.',
    skip: '➡️ Send without a description',
    sent: (n) => `Your request was sent to ${n} lawyer${n === 1 ? '' : 's'} ✅ The first one to accept will write to you on Telegram.`,
    none: 'Request received ✅ There is no suitable lawyer yet — we will tell you as soon as we find one.',
    again: 'We already have your request ✅ We will message you when we find a suitable lawyer.',
    failed: 'We could not send your request right now. Please try again a little later.',
    retry: '🔁 Try again',
    open: '🎙 Open Davo',
    take: {
      ok: "Accepted ✅ The client's contact was sent to you.",
      taken: 'Another lawyer has already accepted this request.',
      not_yours: 'This request was not sent to you.',
      not_lawyer: 'Only a listed (approved) lawyer can accept requests.',
      gone: 'The request was not found: it is outdated or was removed.',
    },
    busy: 'That did not work right now. Tap again a little later.',
    adminOnly: 'This button is for admins only.',
    more: (n) => `Sent to ${n} more lawyer${n === 1 ? '' : 's'}`,
    moreNone: 'No matching lawyers left',
    moreGone: 'The request is already accepted or was not found',
    cabinetButton: '🗂 Cabinet',
    cabinet: 'Your lawyer cabinet: the requests sent to you and the ones you accepted are here.',
    cabinetPending: 'Your application is being reviewed. The cabinet opens once it is approved — we will tell you here.',
    cabinetJoin: 'The cabinet is for lawyers on the Davo list. To join the list: /advokat',
  },
};

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const areaKey = (v: unknown): string | null => (typeof v === 'string' && Object.hasOwn(LAW_AREAS, v) ? v : null);
/** Xato bo'lsa ham odam javobsiz qolmasin: xato yoziladi, chaqiruvchi `undefined` oladi va tushunarli matn ko'rsatadi */
const attempt = <R>(what: string, run: () => Promise<R>): Promise<R | undefined> => run().catch((e) => (console.error(`lead ${what}`, String(e).slice(0, 160)), undefined));

/** Mini App'ni kabinet bo'limida ochadigan tugma: advokat tasdiqlanganda, /kabinet buyrug'ida va so'rov qabul qilingach. Manzil so'rov xabaridagi tugma bilan bitta (lead-flow) */
export const cabinetKeyboard = (lang: Lang) => ({ inline_keyboard: [[{ text: T[lang].cabinetButton, web_app: { url: CABINET_URL } }]] });

// ---------- kutilayotgan tavsif (accounts/<id>.leadDraft) ----------

/** Tavsif kutilayotganini hisob hujjatiga yozadi. false — eslab qolib bo'lmadi (baza ulanmagan yoki javob bermadi). */
async function saveDraft(tgId: number, draft: LeadDraft): Promise<boolean> {
  const saved = await attempt('draft save', async () => {
    const d = await getDb();
    if (!d) return false;
    await d.doc(`accounts/${tgId}`).set({ leadDraft: draft }, { merge: true });
    return true;
  });
  return saved ?? false;
}

/** Kutilayotgan tavsifni o'qiydi va o'chiradi (bir marta ishlatiladi). Yo'q yoki 30 daqiqadan eski bo'lsa — null. */
async function takeDraft(tgId: number, now = Date.now()): Promise<LeadDraft | null> {
  const raw = await attempt('draft read', async () => {
    const d = await getDb();
    if (!d) return null;
    const ref = d.doc(`accounts/${tgId}`);
    const cur = (await ref.get()).get('leadDraft') as Partial<LeadDraft> | null | undefined;
    // O'chirish xato bersa ham o'qilgan holat ishlatiladi: fuqaro yozgan tavsif yo'qolmasin
    if (cur) await attempt('draft clear', () => ref.set({ leadDraft: null }, { merge: true }));
    return cur;
  });
  return raw && typeof raw.at === 'number' && now - raw.at < DRAFT_TTL_MS ? { area: areaKey(raw.area), at: raw.at } : null;
}

/** Foydalanuvchi boshqa ishga o'tdi (yangi suhbat, tayyor savol): keyingi matni endi tavsif emas, oddiy savol */
export const dropLeadDraft = async (tgId: number) => void (await takeDraft(tgId));

// ---------- fuqaro: so'rov yuborish ----------

/** So'rovni yuboradi va fuqaroga natijani aytadi. false — yuborib bo'lmadi (fuqaroga «Qayta urinish» tugmasi ko'rsatildi). */
async function sendLead(chatId: number, who: LeadFrom, lang: Lang, area: string | null, text: string): Promise<boolean> {
  const t = T[lang];
  // Pasport, JShShIR va karta raqamlari shu yerning o'zida yashiriladi: matn bundan keyin faqat shu ko'rinishda yuradi
  const r = await attempt('submit', () => submitLead({ ...who, area, text: maskPII(text.trim()), lang }));
  if (!r) {
    await say(chatId, t.failed, { reply_markup: { inline_keyboard: [[{ text: t.retry, callback_data: area ? `need:${area}` : 'need' }]] } });
    return false;
  }
  if (r.fresh) await recordEvent('lawyer_request', { detail: area ?? 'boshqa' }).catch(() => {});
  // fresh=false — shu sutkada so'rovi allaqachon bor: hech kimga qayta yuborilmadi
  await say(chatId, !r.fresh ? t.again : r.sent > 0 ? t.sent(r.sent) : t.none, { reply_markup: { inline_keyboard: [[{ text: t.open, web_app: { url: MINI_APP_URL } }]] } });
  return true;
}

/**
 * Fuqaro advokat so'radi (ilovadagi havola yoki suhbatdagi tugma). So'rov darhol ketmaydi: avval muammoni 1–3 gap bilan yozish
 * so'raladi — advokat nima haqida ekanini bilib qabul qiladi. `problem` — muammo sohasi (yo'nalish shundan aniqlanadi).
 */
export async function askLead(chatId: number, who: LeadFrom, lang: Lang, problem?: string): Promise<void> {
  const area = lawyerAreaOf(problem) ?? null;
  // Holatni eslab qolib bo'lmasa keyingi xabarni tavsif deb taniy olmaymiz: so'rov yo'qolmasligi uchun tavsifsiz darhol yuboriladi
  if (!(await saveDraft(who.tgId, { area, at: Date.now() }))) return void (await sendLead(chatId, who, lang, area, ''));
  const t = T[lang];
  await say(chatId, `${t.title}${area ? ` · ${LAW_AREAS[area][lang]}` : ''}\n\n${t.ask}`, { reply_markup: { inline_keyboard: [[{ text: t.skip, callback_data: area ? `lead:skip:${area}` : 'lead:skip' }]] } });
}

/**
 * Fuqaroning matnli xabari. Tavsif kutilayotgan bo'lsa, shu matn — so'rov tavsifi: true qaytadi va xabar Davoga savol bo'lib ketmaydi.
 * Buyruq (/...) kutishni bekor qiladi va odatdagidek ishlanadi. Ovoz, rasm va hujjat bu yerga kelmaydi — holatga tegmaydi.
 */
export async function onLeadText(chatId: number, who: LeadFrom, lang: Lang, text: string): Promise<boolean> {
  const draft = await takeDraft(who.tgId);
  if (!draft || text.startsWith('/')) return false;
  await sendLead(chatId, who, lang, draft.area, text);
  return true;
}

// ---------- tugmalar ----------

interface LeadCallback {
  id: string;
  data?: string;
  message?: { message_id: number; chat: { id: number } };
}

/**
 * So'rov tugmalari: «Yozmasdan yuborish» (fuqaro), «Qabul qilaman» (advokat), «Yana 3 tasiga yuborish» (admin).
 * true — tugma shu yerda ishlandi. Telegram'ga javob ham shu yerda beriladi, chunki u natija matnini ko'rsatadi
 * (bosgan odamning tilida) — shuning uchun bot.ts dagi umumiy bo'sh javobdan oldin chaqiriladi.
 */
export async function onLeadCallback(cb: LeadCallback, who: LeadFrom, lang: Lang): Promise<boolean> {
  const skip = SKIP_RE.exec(cb.data || '');
  const button = LEAD_CB_RE.exec(cb.data || '');
  if (!skip && !button) return false;
  const t = T[lang];
  const answer = (text?: string, alert = false) => tg('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text, show_alert: alert } : {}) });
  const setButtons = async (rows: unknown[][]) => {
    if (cb.message) await tg('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: rows } }).catch(() => {});
  };

  if (skip) {
    await answer();
    await takeDraft(who.tgId);
    // Yuborilgach tugma olib tashlanadi; yuborib bo'lmagan bo'lsa qoladi — qayta bosish uchun
    if (await sendLead(cb.message?.chat.id ?? who.tgId, who, lang, areaKey(skip[1]), '')) await setButtons([]);
  } else if (button![1] === 'm') {
    // Bu tugma faqat adminlar xabarida bo'ladi; xabar boshqaga uzatilgan bo'lsa ham u hech narsa qila olmaydi
    const admin = (await adminIds().catch(() => [] as number[])).includes(who.tgId);
    const r = admin ? await attempt('resend', () => resendLead(button![2])) : undefined;
    // Natija oynada ko'rsatiladi (yopish kerak): admin yuborilganini aniq ko'radi va tugmani bexosdan qayta bosmaydi
    await answer(!admin ? t.adminOnly : r === undefined ? t.busy : !r ? t.moreGone : r.sent > 0 ? t.more(r.sent) : t.moreNone, true);
  } else {
    const r = await attempt('accept', () => acceptLead(button![2], who.tgId));
    await answer(r ? t.take[r.result] : t.busy, r?.result !== 'ok');
    // Qabul qilingan yoki yo'q so'rov ostida «Qabul qilaman» qolmaydi; qabul qilgan advokatda kabinet tugmasi qoladi
    if (r?.result === 'ok') await setButtons(cabinetKeyboard(lang).inline_keyboard);
    else if (r?.result === 'taken' || r?.result === 'gone') await setButtons([]);
  }
  return true;
}

// ---------- advokat kabineti ----------

/** /kabinet: tasdiqlangan advokatga kabinet tugmasi; arizasi ko'rilayotgan yoki advokat bo'lmagan odamga — nima qilish kerakligi */
export async function showCabinet(chatId: number, tgId: number, lang: Lang) {
  const st = await lawyerStatus(tgId).catch(() => undefined);
  if (st === 'approved') return say(chatId, T[lang].cabinet, { reply_markup: cabinetKeyboard(lang) });
  return say(chatId, st === 'pending' ? T[lang].cabinetPending : T[lang].cabinetJoin);
}
