// Botdagi advokat so'rovlari: fuqaro (bir marta) hududini tanlaydi, muammosini qisqa yozadi yoki ovozli xabar qilib aytadi → so'rov bir nechta
// mos advokatga boradi → birinchi bo'lib «Qabul qilaman»ni bosgan advokat mijoz kontaktini oladi. Bu fayl faqat suhbatni yuritadi: savol berish
// va tugmalarga javob. Kutilayotgan tavsif va hisobdagi hudud (baza) — ./bot-lead-draft.ts; hudud qadamining matnlari, tugmalari va
// tugma bosilgandagi qaror — ./bot-lead-region.ts. Advokatlarni tanlash, ularga va adminlarga xabar, kontakt almashish — ./lead-flow.ts da
// (ilova ham o'shani chaqiradi).
import type { Lang } from '../domain/lang.js';
import { LAW_AREAS, lawyerAreaOf } from '../domain/lawyers.js';
import { adminIds } from './billing.js';
import { budget, voiceByteLimit } from './bot-chat.js';
import { langRow } from './bot-lang.js';
import { cabinetKeyboard } from './bot-lawyers.js';
import { areaKey, changeState, live, peekState, readState, saveDraft, soon, takeDraft, takeStored, type LeadDraft, type Stored } from './bot-lead-draft.js';
import { REGION_CB, REGION_T, regionAskKeyboard, regionListKeyboard, regionName, regionStep, regionTap, type RegionTap } from './bot-lead-region.js';
import { LEAD_CB_RE, acceptLead, resendLead, submitLead } from './lead-flow.js';
import { LEAD_BATCH, LEAD_TAKE_DAILY, openLeadOf, type NewLead, type TakeResult } from './leads.js';
import { botTurns, summarizeCase } from './lead-summary.js';
import { maskPII } from './pii.js';
import { transcribe } from './speech.js';
import { incrementWindow, recordEvent, toshkentDay } from './store.js';
import { MINI_APP_URL, tg, tgDownload } from './telegram.js';

/** So'rov egasi. Ismi va kontakti advokatga faqat u so'rovni qabul qilgach ko'rsatiladi (lead-flow shunday yuboradi). */
export type LeadFrom = Pick<NewLead, 'tgId' | 'name' | 'username'>;

/** Ovozli tavsif shundan uzun bo'lsa matnga aylantirilmaydi (tavsif — 1–3 gap); botdagi ovozli savol chegarasi bilan bir xil */
const VOICE_MAX_SEC = 90;
/** Bir odamdan kuniga shuncha ovozli tavsif matnga aylantiriladi: tanish xizmati pullik — shovqin yuborib uni cheksiz ishlatib bo'lmasin */
const VOICE_DAILY = 5;

/** «Yozmasdan yuborish» tugmasi yo'nalishni o'zida olib yuradi: holat o'chgan yoki eskirgan bo'lsa ham ishlaydi */
const SKIP_RE = /^lead:skip(?::([a-z]{2,12}))?$/;
const CANCEL = 'lead:cancel';

interface Texts {
  title: string;
  ask: string;
  skip: string;
  cancel: string;
  cancelled: string;
  cancelNone: string;
  already: string;
  voiceFail: string;
  voiceLong: string;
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
}

const T: Record<Lang, Texts> = {
  uz: {
    title: "🙋 <b>Advokat so'rovi</b>",
    ask: `Muammoingizni 1–3 gap bilan yozib yuboring yoki ovozli xabar qilib ayting. Matn ${LEAD_BATCH} tagacha mos advokatga boradi; ismingizni faqat so'rovni qabul qilgan advokat ko'radi. Davo bilan suhbatingiz bo'lsa, undan qisqa AI xulosa ham boradi.\n\n⚠️ Pasport yoki JShShIR raqamini yozmang. Telefon raqami, @username, havola va e-pochta manzili matndan yashiriladi — advokat bilan Davo ichida yozishasiz.`,
    skip: '➡️ Yozmasdan yuborish',
    cancel: '✖️ Bekor qilish',
    cancelled: "Bekor qilindi — so'rov advokatlarga yuborilmadi.",
    cancelNone: "Bekor qiladigan so'rov yo'q: u allaqachon yuborilgan yoki bu oyna eskirgan.",
    already: "Sizda ochiq so'rov bor ✅ Advokat uni qabul qilishi bilan bot sizga xabar beradi.",
    voiceFail: "Ovozli xabarni matnga aylantirib bo'lmadi. Muammoingizni yozib yuboring yoki pastdagi «Yozmasdan yuborish» tugmasini bosing.",
    voiceLong: `Ovozli xabar ${VOICE_MAX_SEC} soniyadan qisqa bo'lsin. Asosiy gapni qisqa qilib ayting yoki yozib yuboring.`,
    sent: (n) => `So'rovingiz ${n} ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — bot xabar beradi.`,
    none: "So'rovingiz qabul qilindi ✅ Hozircha u hech bir advokatga yetib bormadi. Advokat qabul qilsa, bot sizga xabar beradi.",
    again: "Sizda ochiq so'rov bor — yangisi yuborilmadi. Advokat uni qabul qilsa, bot sizga xabar beradi.",
    failed: "So'rovni hozir yuborib bo'lmadi. Birozdan keyin qayta urinib ko'ring.",
    retry: '🔁 Qayta urinish',
    open: '🎙 Davoni ochish',
    take: {
      ok: 'Qabul qilindi ✅ Mijoz bilan Davo ichida yozishing.',
      taken: "Bu so'rovni boshqa advokat qabul qilib bo'ldi.",
      not_yours: "Bu so'rov sizga yuborilmagan.",
      not_lawyer: "So'rovni faqat ro'yxatdagi advokat qabul qila oladi.",
      hidden: "Profilingiz hozir ro'yxatda ko'rinmaydi, shuning uchun so'rovni qabul qilib bo'lmaydi. Avval reyestr bo'yicha tasdiqlang: /advokat",
      gone: "So'rov topilmadi: u eskirgan yoki o'chirilgan.",
      limit: `Bugungi chegaraga yetdingiz: kuniga ${LEAD_TAKE_DAILY} ta so'rov qabul qilish mumkin. Ochiq qolganlarini ertaga qabul qilishingiz mumkin.`,
    },
    busy: "Hozir bajarib bo'lmadi. Birozdan keyin qayta bosing.",
    adminOnly: 'Bu tugma faqat admin uchun.',
    more: (n) => `Yana ${n} ta advokatga yuborildi`,
    moreNone: "Hozircha boshqa mos advokat yo'q",
    moreGone: "So'rov allaqachon qabul qilingan yoki topilmadi",
  },
  ru: {
    title: '🙋 <b>Запрос адвокату</b>',
    ask: `Опишите проблему в 1–3 предложениях — текстом или голосовым сообщением. Текст получат до ${LEAD_BATCH} подходящих адвокатов; ваше имя увидит только адвокат, который примет запрос. Если вы уже общались с Davo, уйдёт и краткое ИИ-резюме разговора.\n\n⚠️ Не пишите номер паспорта или ПИНФЛ. Телефон, @username, ссылки и e-mail в тексте скрываются — переписка с адвокатом идёт в Davo.`,
    skip: '➡️ Отправить без описания',
    cancel: '✖️ Отмена',
    cancelled: 'Отменено — запрос адвокатам не отправлен.',
    cancelNone: 'Отменять нечего: запрос уже отправлен или это окно устарело.',
    already: 'У вас уже есть открытый запрос ✅ Как только адвокат его примет, бот сообщит вам.',
    voiceFail: 'Не удалось превратить голосовое сообщение в текст. Напишите о проблеме текстом или нажмите «Отправить без описания» ниже.',
    voiceLong: `Голосовое сообщение должно быть короче ${VOICE_MAX_SEC} секунд. Скажите главное коротко или напишите текстом.`,
    sent: (n) => `Запрос отправлен ${n === 1 ? 'одному адвокату' : `${n} адвокатам`} ✅ С тем, кто первым его примет, вы переписываетесь в Davo — бот сообщит.`,
    none: 'Запрос принят ✅ Пока он не дошёл ни до одного адвоката. Если адвокат его примет, бот вам сообщит.',
    again: 'У вас уже есть открытый запрос — новый не отправлен. Если адвокат его примет, бот вам сообщит.',
    failed: 'Сейчас не удалось отправить запрос. Попробуйте чуть позже.',
    retry: '🔁 Повторить',
    open: '🎙 Открыть Davo',
    take: {
      ok: 'Принято ✅ Переписывайтесь с клиентом в Davo.',
      taken: 'Этот запрос уже принял другой адвокат.',
      not_yours: 'Этот запрос вам не отправлялся.',
      not_lawyer: 'Принимать запросы может только адвокат из каталога.',
      hidden: 'Ваш профиль сейчас не виден в каталоге, поэтому принять запрос нельзя. Сначала подтвердите профиль по реестру: /advokat',
      gone: 'Запрос не найден: он устарел или удалён.',
      limit: `Дневной лимит исчерпан: в день можно принять не больше ${LEAD_TAKE_DAILY} запросов. Те, что останутся открытыми, можно принять завтра.`,
    },
    busy: 'Сейчас не получилось. Нажмите ещё раз чуть позже.',
    adminOnly: 'Эта кнопка только для администратора.',
    more: (n) => `Отправлено ещё ${n === 1 ? 'одному адвокату' : `${n} адвокатам`}`,
    moreNone: 'Пока других подходящих адвокатов нет',
    moreGone: 'Запрос уже принят или не найден',
  },
  en: {
    title: '🙋 <b>Lawyer request</b>',
    ask: `Describe your problem in 1–3 sentences — type it or send a voice message. The text goes to up to ${LEAD_BATCH} matching lawyers; your name is shown only to the lawyer who accepts the request. If you have talked to Davo, a short AI summary goes with it.\n\n⚠️ Do not write your passport or PINFL number. Phone numbers, @usernames, links and e-mail addresses in the text are hidden — you chat with the lawyer inside Davo.`,
    skip: '➡️ Send without a description',
    cancel: '✖️ Cancel',
    cancelled: 'Cancelled — the request was not sent to lawyers.',
    cancelNone: 'Nothing to cancel: the request was already sent or this prompt has expired.',
    already: 'You already have an open request ✅ The bot will tell you as soon as a lawyer accepts it.',
    voiceFail: 'The voice message could not be turned into text. Please type your problem or tap “Send without a description” below.',
    voiceLong: `The voice message must be shorter than ${VOICE_MAX_SEC} seconds. Say the main point briefly or type it.`,
    sent: (n) => `Your request was sent to ${n} lawyer${n === 1 ? '' : 's'} ✅ You will chat with the first one to accept inside Davo — the bot will tell you.`,
    none: 'Request received ✅ It has not reached any lawyer yet. If a lawyer accepts it, the bot will tell you.',
    again: 'You already have an open request — the new one was not sent. If a lawyer accepts it, the bot will tell you.',
    failed: 'We could not send your request right now. Please try again a little later.',
    retry: '🔁 Try again',
    open: '🎙 Open Davo',
    take: {
      ok: 'Accepted ✅ Chat with the client inside Davo.',
      taken: 'Another lawyer has already accepted this request.',
      not_yours: 'This request was not sent to you.',
      not_lawyer: 'Only a listed lawyer can accept requests.',
      hidden: 'Your profile is not shown in the list right now, so the request cannot be accepted. Confirm it in the registry first: /advokat',
      gone: 'The request was not found: it is outdated or was removed.',
      limit: `You have reached today's limit of ${LEAD_TAKE_DAILY} accepted requests. Tomorrow you can accept the ones that are still open.`,
    },
    busy: 'That did not work right now. Tap again a little later.',
    adminOnly: 'This button is for admins only.',
    more: (n) => `Sent to ${n} more lawyer${n === 1 ? '' : 's'}`,
    moreNone: 'No other matching lawyers for now',
    moreGone: 'The request is already accepted or was not found',
  },
};

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
/** Xato bo'lsa ham odam javobsiz qolmasin: xato yoziladi, chaqiruvchi `undefined` oladi va tushunarli matn ko'rsatadi */
const attempt = <R>(what: string, run: () => Promise<R>): Promise<R | undefined> =>
  Promise.resolve()
    .then(run)
    .catch((e) => (console.error(`lead ${what}`, String(e).slice(0, 160)), undefined));

/** Sarlavha: hudud savoli ham, tavsif oynasi ham shu bilan boshlanadi — odam qaysi so'rov haqida so'ralayotganini ko'radi */
const heading = (lang: Lang, area: string | null) => `${T[lang].title}${area ? ` · ${LAW_AREAS[area][lang]}` : ''}`;
/**
 * Tavsif oynasi matni; hudud ma'lum bo'lsa — sarlavha ostida bitta qator. `brief` — hudud savoliga hozirgina javob berildi: tepadagi xabarda
 * tanlov va izoh turibdi, shu yerda faqat hududning o'zi
 */
const promptText = (lang: Lang, area: string | null, region: string | null, brief = false) =>
  `${heading(lang, area)}${region ? `\n${REGION_T[lang][brief ? 'brief' : 'line'](regionName(region, lang))}` : ''}\n\n${T[lang].ask}`;
/**
 * So'rov oynasi tugmalari: tavsifsiz yuborish, bekor qilish va til (havola bilan kelgan odam botni o'zbekcha ko'radi va salomlashuvni ko'rmaydi).
 * `change` — hudud ma'lum: uni o'zgartirish tugmasi ham bor (fuqaro boshqa hududdan advokat so'rashi mumkin).
 */
const promptKeyboard = (lang: Lang, area: string | null, change = false) => ({
  inline_keyboard: [
    [{ text: T[lang].skip, callback_data: area ? `lead:skip:${area}` : 'lead:skip' }],
    ...(change ? [[{ text: REGION_T[lang].change, callback_data: REGION_CB.list }]] : []),
    [{ text: T[lang].cancel, callback_data: CANCEL }],
    langRow('need'),
  ],
});
const appKeyboard = (lang: Lang) => ({ inline_keyboard: [[{ text: T[lang].open, web_app: { url: MINI_APP_URL } }]] });

/** Foydalanuvchi boshqa ishga o'tdi (yangi suhbat, tayyor savol, obuna, hisob, taklif): keyingi matni endi tavsif emas, oddiy savol */
export const dropLeadDraft = async (tgId: number) => void (await takeDraft(tgId));

// ---------- fuqaro: so'rov yuborish ----------

/**
 * So'rovni yuboradi va fuqaroga natijani aytadi. false — yuborib bo'lmadi (fuqaroga «Qayta urinish» tugmasi ko'rsatildi).
 * `region` — fuqaroning hududi (bo'lsa): so'rov avval shu hududdagi advokatlarga boradi.
 * `spoken` — tavsif ovozli xabardan olingan: fuqaroga advokatlarga ketgan matn ham ko'rsatiladi.
 */
async function sendLead(chatId: number, who: LeadFrom, lang: Lang, area: string | null, region: string | null, text: string, spoken = false): Promise<boolean> {
  const t = T[lang];
  // Pasport, JShShIR va karta raqamlari shu yerning o'zida yashiriladi: matn bundan keyin faqat shu ko'rinishda yuradi
  const own = maskPII(text.trim());
  // Fuqaro oldin Davo bilan gaplashgan bo'lsa — advokat uchun qisqa AI xulosasi (8 soniyagacha; bo'lmasa so'rov xulosasiz ketadi)
  const summary = await attempt('summary', async () => {
    const turns = await botTurns(who.tgId);
    return turns.length ? summarizeCase(turns, own, lang) : null;
  });
  const r = await attempt('submit', () => submitLead({ ...who, area, ...(region ? { region } : {}), text: own, lang, ...(summary ? { summary } : {}) }));
  if (!r) {
    await say(chatId, t.failed, { reply_markup: { inline_keyboard: [[{ text: t.retry, callback_data: area ? `need:${area}` : 'need' }]] } });
    return false;
  }
  if (r.fresh) await recordEvent('lawyer_request', { detail: area ?? 'boshqa' }).catch(() => {});
  // Ovoz noto'g'ri tanilgan bo'lsa, odam buni darhol ko'rsin: so'rovga yozilgan matnning o'zi ko'rsatiladi (advokatlar aynan shuni oladi)
  if (spoken && r.fresh && r.lead.text) await attempt('voice echo', () => tg('sendMessage', { chat_id: chatId, text: `🎙 «${r.lead.text}»` }));
  // fresh=false — shu sutkada so'rovi allaqachon bor: hech kimga qayta yuborilmadi
  await say(chatId, !r.fresh ? t.again : r.sent > 0 ? t.sent(r.sent) : t.none, { reply_markup: appKeyboard(lang) });
  return true;
}

/**
 * So'rov oynasi: tavsif kutilayotgani eslab qolinadi va fuqarodan muammoni yozish yoki aytish so'raladi. `area` — advokat yo'nalishi.
 * Hisobida hudud bo'lmagan fuqarodan avval hudud so'raladi (bir marta: tanlangani hisobda qoladi). Tavsif shu paytdan kutiladi — hududni
 * bosmasdan muammosini yozgan yoki aytgan odamning so'rovi hududsiz ketadi, u savolda to'xtab qolmaydi.
 * `again` — oyna qayta yuborilyapti (til almashdi): bu holatda so'rov hech qachon shu yerning o'zida yuborib yuborilmaydi;
 * `prev` — til almashguncha turgan holat: o'sha qadam (hudud savoli yoki tavsif) yangi tilda qaytadi.
 */
async function ask(chatId: number, who: LeadFrom, lang: Lang, area: string | null, again = false, prev: LeadDraft | null = null): Promise<void> {
  const t = T[lang];
  // Ochiq so'rov va hisobdagi hudud birga o'qiladi: hudud qadami javobni kechiktirmaydi
  // Ochiq so'rov tekshiruvi ham qisqa kutiladi: baza osilib qolsa tekshirib bo'lmagandek davom etiladi
  const [open, state] = await Promise.all([attempt('open check', () => soon(openLeadOf(who.tgId))), readState(who.tgId)]);
  // Ochiq so'rovi bor odamdan tavsif so'ralmaydi: yangi so'rov baribir yaratilmas, yozgani esa hech kimga bormay yo'qolar edi.
  // Tekshirib bo'lmasa so'rayveramiz — so'rov yaratilayotganda bu qoida yana tekshiriladi.
  if (open) {
    if (!state || state.draft) await takeDraft(who.tgId); // eski oynadan qolgan kutish ham bekor: keyingi matn oddiy savol
    return void (await say(chatId, t.already, { reply_markup: appKeyboard(lang) }));
  }
  // Hudud — faqat hisobdagisi, shu o'qishdan (ilovada olib tashlangan hudud eski oynadan qaytmaydi). Hisobni o'qib bo'lmasa oyna hududsiz
  // keladi; so'rov baribir yuborilayotgan paytda o'qilgan hisobdagi hudud bilan ketadi
  const region = state?.region ?? null;
  // Hudud faqat hisob o'qilgan va unda hudud yo'qligi aniq bo'lganda so'raladi. Hisobni o'qib bo'lmasa so'ralmaydi: javobni eslab qolib
  // bo'lmasa, savol har so'rovda qaytadan chiqaverardi. Til almashganda — oldin turgan qadam: o'tkazib yuborilgan savol qaytmaydi
  const pick = !!state && !region && (!prev || prev.pick === true);
  const draft: LeadDraft = { area, at: Date.now(), ...(pick ? { pick: true as const } : {}) };
  // Holatni eslab qolib bo'lmasa keyingi xabarni tavsif deb taniy olmaymiz: baza ulanmagan bo'lsa so'rov yo'qolmasligi uchun tavsifsiz darhol
  // yuboriladi. Baza bor, lekin javob bermayapti (kvota tugagan) — so'rovni yaratish ham osilib qolardi: halol «hozir yuborib bo'lmadi»
  const saved = await saveDraft(who.tgId, draft);
  if (saved === null && !again) return void (await say(chatId, t.failed, { reply_markup: { inline_keyboard: [[{ text: t.retry, callback_data: area ? `need:${area}` : 'need' }]] } }));
  if (!saved && !again) return void (await sendLead(chatId, who, lang, area, region, ''));
  if (pick) return void (await say(chatId, `${heading(lang, area)}\n\n${REGION_T[lang].ask}`, { reply_markup: regionAskKeyboard(lang) }));
  await say(chatId, promptText(lang, area, region), { reply_markup: promptKeyboard(lang, area, !!region) });
}

/**
 * Fuqaro advokat so'radi (ilovadagi havola yoki suhbatdagi tugma). So'rov darhol ketmaydi: avval muammoni 1–3 gap bilan yozish
 * so'raladi — advokat nima haqida ekanini bilib qabul qiladi. `problem` — muammo sohasi (yo'nalish shundan aniqlanadi).
 */
export const askLead = (chatId: number, who: LeadFrom, lang: Lang, problem?: string): Promise<void> => ask(chatId, who, lang, lawyerAreaOf(problem) ?? null);

/**
 * Til almashtirildi. Tavsif kutilayotgan bo'lsa (yoki til so'rov oynasining o'zidagi tugma bilan almashtirilgan — `fromPrompt`), so'rov oynasi
 * yangi tilda qayta yuboriladi va kutish davom etadi. true — javob shu yerda berildi; false — so'rovga aloqasi yo'q.
 */
export async function reaskLead(chatId: number, who: LeadFrom, lang: Lang, fromPrompt: boolean): Promise<boolean> {
  const before = (await peekState(who.tgId))?.draft ?? null;
  if (!fromPrompt && !live(before)) return false;
  // Muddati o'tgan holatning ham yo'nalishi va qadami ishlatiladi: odam aynan o'sha oynadagi til tugmasini bosgan
  await ask(chatId, who, lang, before?.area ?? null, true, before);
  return true;
}

/**
 * Fuqaroning matnli xabari. Tavsif kutilayotgan bo'lsa, shu matn — so'rov tavsifi: true qaytadi va xabar Davoga savol bo'lib ketmaydi.
 * Buyruq (/...) kutishni bekor qiladi va odatdagidek ishlanadi (til buyrug'i bu yerga kelmaydi — bot.ts). Rasm va hujjat holatga tegmaydi.
 */
export async function onLeadText(chatId: number, who: LeadFrom, lang: Lang, text: string): Promise<boolean> {
  const draft = await takeDraft(who.tgId);
  if (!draft || text.startsWith('/')) return false;
  await sendLead(chatId, who, lang, draft.area, draft.region, text);
  return true;
}

/**
 * Fuqaroning ovozli xabari. Tavsif kutilayotgan bo'lsa, ovoz matnga aylantiriladi va shu matn so'rov tavsifi bo'lib ketadi: Davo — ovozli
 * yordamchi, «muammoingizni yozing» degan savolga ko'pchilik ovoz bilan javob beradi. true — xabar shu yerda ishlandi;
 * false — tavsif kutilmayapti: ovoz odatdagidek Davoga savol bo'lib boradi.
 */
export async function onLeadVoice(chatId: number, who: LeadFrom, lang: Lang, voice: { file_id: string; duration?: number; mime_type?: string; file_size?: number }): Promise<boolean> {
  const seen = await peekState(who.tgId);
  const draft = live(seen?.draft ?? null);
  if (!draft) return false;
  const t = T[lang];
  // Matnga aylantirib bo'lmadi: kutish bekor bo'lmaydi, muddati yangilanadi — odam yozib yuboradi yoki tugmani bosadi.
  // Holat shu orada o'chgan bo'lsa (bekor qilingan yoki so'rov boshqa xabar bilan ketgan), qayta yoqilmaydi.
  const keep = async (text: string, cur: Stored | null): Promise<boolean> => {
    if (!cur?.draft) return false;
    await saveDraft(who.tgId, { ...cur.draft, at: Date.now() }); // javobsiz turgan hudud savoli ham joyida qoladi
    await say(chatId, text, { reply_markup: promptKeyboard(lang, cur.draft.area, !!cur.region) });
    return true;
  };
  // Soniyani yuboruvchi o'zi aytadi: hajm ham tekshiriladi (botdagi ovozli savol bilan bir xil chegara)
  const maxBytes = voiceByteLimit(voice.mime_type);
  if ((voice.duration ?? 0) > VOICE_MAX_SEC || (voice.file_size ?? 0) > maxBytes) return keep(t.voiceLong, seen);
  const used = await incrementWindow(`botq:leadvoice:${who.tgId}:${toshkentDay()}`, 86_400).catch(() => null);
  if (used !== null && used > VOICE_DAILY) return keep(t.voiceFail, seen);
  // Nutqni tanishning kunlik umumiy chegarasi (sayt va bot bilan bitta hisob): tugagan bo'lsa pullik tanish chaqirilmaydi
  if (!(await budget(who.tgId, 'stt'))) return keep(t.voiceFail, seen);
  tg('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
  // Yuklab olish va tanish — botdagi ovozli savol bilan bir xil yo'l (./bot-chat.ts); tanish tili — odam botda tanlagan til
  const heard = await attempt('voice', async () => {
    const bytes = await tgDownload(voice.file_id, maxBytes);
    return bytes ? transcribe(bytes, voice.mime_type || 'audio/ogg', lang) : { error: 'download' };
  });
  const text = heard && 'text' in heard ? heard.text.trim() : '';
  if (!text) {
    recordEvent('stt_fail', { detail: 'bot' }).catch(() => {});
    return keep(t.voiceFail, await peekState(who.tgId));
  }
  // Tanish bir necha soniya oladi: shu orada so'rov bekor qilingan yoki boshqa xabar bilan ketgan bo'lsa, ovoz tavsif bo'lmaydi.
  // Hudud shu oxirgi o'qishdan olinadi (hisobdagisi): tanish paytida almashtirilgan bo'lsa, so'rov yangi hudud bilan ketadi
  const taken = await takeDraft(who.tgId, Infinity);
  if (!taken) return false;
  await sendLead(chatId, who, lang, draft.area, taken.region, text, true);
  return true;
}

// ---------- tugmalar ----------

interface LeadCallback {
  id: string;
  data?: string;
  message?: { message_id: number; chat: { id: number } };
}

type Answer = (text?: string, alert?: boolean) => Promise<unknown>;
type SetButtons = (rows: unknown[][]) => Promise<void>;

/**
 * Hudud tugmalari. Qaror (bot-lead-region.ts, regionStep) va yozuv bitta tranzaksiyada: tanlov faqat tavsif kutilayotgan paytda va faqat
 * o'z joyida qabul qilinadi. Eski xabardagi tugma, takroriy bosish va ro'yxatda yo'q hudud hech narsani o'zgartirmaydi, so'rov ham
 * yaratmaydi — odam o'z tilida qisqa javob oladi. Javob va xabarlar faqat yozuv tasdiqlangandan keyin: ekranda ko'rinadigan hudud —
 * so'rov aynan u bilan ketadigan hudud.
 */
async function onRegionTap(tap: RegionTap, cb: LeadCallback, who: LeadFrom, lang: Lang, answer: Answer, setButtons: SetButtons): Promise<void> {
  const r = REGION_T[lang];
  if (tap.kind === 'bad') return void (await answer(r.bad, true));
  const chatId = cb.message?.chat.id ?? who.tgId;
  const msgId = cb.message?.message_id;
  const done = await changeState(who.tgId, (s) => regionStep(tap, s, msgId));
  // O'qib yoki saqlab bo'lmadi: hech narsa ko'rsatilmaydi, tugmalar joyida qoladi — odam birozdan keyin qayta bosadi
  if (!done) return void (await answer(T[lang].busy));
  const step = done.out;
  if (step.kind === 'stale') {
    // Tavsif kutilmayapti (so'rov yuborilgan, bekor qilingan yoki muddati o'tgan) yoki tugma boshqa — eski xabarda. Eski oynadagi
    // «Hududni o'zgartirish» bosilganda uning qolgan tugmalariga tegilmaydi: «Yozmasdan yuborish» hali ham ishlaydi
    const name = step.region && regionName(step.region, lang);
    await answer(!name ? r.gone : step.live ? r.chosen(name) : r.old(name), !step.live);
    if (tap.kind !== 'list') await setButtons([]);
    return;
  }
  await answer();
  if (step.kind === 'list') {
    if (step.close !== undefined) {
      const restore = { chat_id: chatId, message_id: step.close, reply_markup: promptKeyboard(lang, step.area, true) };
      await tg('editMessageReplyMarkup', restore).catch(() => {});
    }
    return setButtons(regionListKeyboard(lang).inline_keyboard);
  }
  // Ro'yxat «Hududni o'zgartirish» tugmasi bor oynada ochilgan edi: o'sha tugmalar qaytadi
  if (step.kind === 'back') return setButtons(promptKeyboard(lang, step.area, true).inline_keyboard);
  if (step.kind === 'skip') {
    await setButtons([]);
    return void (await say(chatId, promptText(lang, step.area, step.region), { reply_markup: promptKeyboard(lang, step.area, !!step.region) }));
  }
  const { area, region } = step;
  // Ro'yxat tavsif oynasining o'zida ochilgan edi: oyna yangi hudud bilan joyiga qaytadi (ro'yxat shu xabarniki bo'lib qoladi — regionStep)
  if (step.here) {
    const prompt = { text: promptText(lang, area, region), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: promptKeyboard(lang, area, true) };
    return void (await tg('editMessageText', { chat_id: chatId, message_id: msgId, ...prompt }).catch(() => {}));
  }
  // Savol xabarida tugmalar o'rnida tanlov qoladi, tavsif oynasi esa yangi xabar bo'lib keladi — hudud unda qisqa qator bilan
  const picked = { text: `${heading(lang, area)}\n\n${r.picked(regionName(region, lang))}`, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } };
  if (msgId !== undefined) await tg('editMessageText', { chat_id: chatId, message_id: msgId, ...picked }).catch(() => {});
  await say(chatId, promptText(lang, area, region, true), { reply_markup: promptKeyboard(lang, area, true) });
}

/**
 * So'rov tugmalari: hudud tugmalari, «Yozmasdan yuborish» va «Bekor qilish» (fuqaro), «Qabul qilaman» (advokat), «Yana yuborish» (admin).
 * true — tugma shu yerda ishlandi. Telegram'ga javob ham shu yerda beriladi, chunki u natija matnini ko'rsatadi
 * (bosgan odamning tilida) — shuning uchun bot.ts dagi umumiy bo'sh javobdan oldin chaqiriladi.
 */
export async function onLeadCallback(cb: LeadCallback, who: LeadFrom, lang: Lang): Promise<boolean> {
  const skip = SKIP_RE.exec(cb.data || '');
  const cancel = cb.data === CANCEL;
  const button = LEAD_CB_RE.exec(cb.data || '');
  const tap = regionTap(cb.data);
  if (!skip && !cancel && !button && !tap) return false;
  const t = T[lang];
  const chatId = cb.message?.chat.id ?? who.tgId;
  const answer = (text?: string, alert = false) => tg('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text, show_alert: alert } : {}) });
  const setButtons = async (rows: unknown[][]) => {
    if (cb.message) await tg('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: rows } }).catch(() => {});
  };

  if (tap) {
    await onRegionTap(tap, cb, who, lang, answer, setButtons);
  } else if (skip) {
    await answer();
    // Yuborilgach tugma olib tashlanadi; yuborib bo'lmagan bo'lsa qoladi — qayta bosish uchun.
    // Hudud — hisobdagisi, kutishni o'chirgan o'qishning o'zidan: oyna qanchalik eski bo'lmasin, fuqaroning hozirgi tanlovi ishlatiladi
    if (await sendLead(chatId, who, lang, areaKey(skip[1]), (await takeStored(who.tgId))?.region ?? null, '')) await setButtons([]);
  } else if (cancel) {
    // «Bekor qilindi» faqat haqiqatan kutilayotgan so'rovga aytiladi: allaqachon yuborilgan so'rovni bu tugma qaytarib ololmaydi
    const pending = await takeDraft(who.tgId);
    await answer(pending ? undefined : t.cancelNone, !pending);
    await setButtons([]);
    if (pending) await say(chatId, t.cancelled);
  } else if (button![1] === 'm') {
    // Bu tugma faqat adminlar xabarida bo'ladi; xabar boshqaga uzatilgan bo'lsa ham u hech narsa qila olmaydi
    const admin = (await adminIds().catch(() => [] as number[])).includes(who.tgId);
    const r = admin ? await attempt('resend', () => resendLead(button![2])) : undefined;
    // Natija oynada ko'rsatiladi (yopish kerak): admin yuborilganini aniq ko'radi va tugmani bexosdan qayta bosmaydi.
    // Hech kimga ketmagan bo'lsa sababi ikki xil: mos advokat qolmagan yoki so'rov hozirgina boshqa bosish bilan tarqatilgan — matn ikkalasida ham to'g'ri
    await answer(!admin ? t.adminOnly : r === undefined ? t.busy : !r ? t.moreGone : r.sent > 0 ? t.more(r.sent) : t.moreNone, true);
  } else {
    const r = await attempt('accept', () => acceptLead(button![2], who.tgId));
    await answer(r ? t.take[r.result] : t.busy, r?.result !== 'ok');
    // Qabul qilingan yoki yo'q so'rov ostida «Qabul qilaman» qolmaydi; qabul qilgan advokatda kabinet tugmasi qoladi.
    // Kunlik chegaraga yetgan advokatda tugma qoladi: so'rov ochiq tursa, ertaga qabul qiladi
    if (r?.result === 'ok') await setButtons(cabinetKeyboard(lang).inline_keyboard);
    else if (r?.result === 'taken' || r?.result === 'gone') await setButtons([]);
  }
  return true;
}
