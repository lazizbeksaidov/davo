// Botdagi advokat oqimi: ro'yxatga qo'shilish (yo'nalish → hudud → darhol ro'yxatda), /kabinet, adminning arizalar ro'yxati va qarorlari.
// Bu fayl faqat suhbatni yuritadi. Qoidalar va baza — ./lawyers.ts; yangi advokatni kutib turgan so'rovlarni unga yuborish — ./lead-flow.ts.
import type { Lang } from '../domain/lang.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { adminIds } from './billing.js';
import { langFor, langRow } from './bot-lang.js';
import { CABINET_URL, offerWaiting } from './lead-flow.js';
import { adminLawyers, decideLawyer, finishPendingJoin, getLawyer, joinLawyer, lawyerStatus, plainName, startLawyer, type JoinResult, type LawyerAction, type LawyerDoc } from './lawyers.js';
import { markLawyerLead, setAccountRole } from './store.js';
import { tg } from './telegram.js';

/** Advokat oqimidagi odam: ismi va username'i ro'yxatda ko'rinadi */
interface Who {
  tgId: number;
  name: string;
  username: string | null;
}

interface Texts {
  needUsername: string;
  area: string;
  region: string;
  sent: string;
  again: string;
  listed: string;
  pending: string;
  wait: string;
  approved: (gift: boolean) => string;
  waiting: (n: number) => string;
  rejected: string;
  delisted: (giftEnded: boolean) => string;
  cabinetButton: string;
  cabinet: string;
  cabinetPending: string;
  cabinetJoin: string;
}

const T: Record<Lang, Texts> = {
  uz: {
    needUsername: "Ro'yxatga qo'shilish uchun Telegram username kerak (mijozlar sizga shu orqali yozadi). Sozlamalar → Username, keyin /advokat ni qayta yuboring.",
    area: "Asosiy yo'nalishingizni tanlang. Ismingiz va Telegram username'ingiz ilovadagi «Advokat topish» bo'limida ko'rinadi.",
    region: 'Qaysi hududda ishlaysiz?',
    sent: "Arizangiz qabul qilindi ✅ Tekshirilgach ro'yxatda ko'rinasiz — shu yerga xabar beramiz.",
    again: 'Qaytadan boshlang: /advokat',
    listed: "Siz allaqachon Davo advokatlar ro'yxatidasiz ✅",
    pending: "Arizangiz ko'rib chiqilmoqda. Natijasini shu yerga yozamiz.",
    wait: 'Arizangiz tasdiqlanmagan. Bir sutkadan keyin qayta topshirishingiz mumkin: /advokat',
    approved: (gift) => "Siz Davo advokatlar ro'yxatiga qo'shildingiz ✅ Mijozlar sizga Telegram orqali yozadi. Mijozlarning so'rovlari shu botga va kabinetingizga keladi." + (gift ? "\n\n🎁 Sizga 1 oylik Davo PRO sovg'a qilindi." : ''),
    waiting: (n) => `Sizni ${n} ta so'rov kutyapti — yuqoridagi xabarlarga qarang.`,
    rejected: "Arizangiz hozircha tasdiqlanmadi. Bir sutkadan keyin qayta topshirishingiz mumkin. Savol bo'lsa: /murojaat",
    delisted: (giftEnded) => `Siz Davo advokatlar ro'yxatidan chiqarildingiz.${giftEnded ? " Sovg'a qilingan PRO oyi ham to'xtatildi." : ''} Savol bo'lsa: /murojaat`,
    cabinetButton: '🗂 Kabinet',
    cabinet: "Advokat kabinetingiz: sizga kelgan so'rovlar va qabul qilganlaringiz shu yerda.",
    cabinetPending: "Arizangiz ko'rib chiqilmoqda. Tasdiqlangach kabinet ochiladi — shu yerga xabar beramiz.",
    cabinetJoin: "Kabinet — Davo ro'yxatidagi advokatlar uchun. Ro'yxatga qo'shilish: /advokat",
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
    waiting: (n) => `${n === 1 ? 'Вас ждёт 1 запрос' : `Вас ждут ${n} ${n < 5 ? 'запроса' : 'запросов'}`} — смотрите сообщения выше.`,
    rejected: 'Заявка пока не подтверждена. Подать повторно можно через сутки. Вопросы: /murojaat',
    delisted: (giftEnded) => `Вы исключены из списка адвокатов Davo.${giftEnded ? ' Подаренный месяц PRO тоже отключён.' : ''} Вопросы: /murojaat`,
    cabinetButton: '🗂 Кабинет',
    cabinet: 'Ваш кабинет адвоката: здесь запросы, которые вам пришли, и те, что вы приняли.',
    cabinetPending: 'Ваша заявка на рассмотрении. После подтверждения откроется кабинет — сообщим здесь.',
    cabinetJoin: 'Кабинет — для адвокатов из списка Davo. Попасть в список: /advokat',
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
    waiting: (n) => `${n} request${n === 1 ? ' is' : 's are'} waiting for you — see the messages above.`,
    rejected: 'Your application is not approved yet. You can apply again in 24 hours. Questions: /murojaat',
    delisted: (giftEnded) => `You have been removed from the Davo lawyers list.${giftEnded ? ' The gifted month of PRO has also ended.' : ''} Questions: /murojaat`,
    cabinetButton: '🗂 Cabinet',
    cabinet: 'Your lawyer cabinet: the requests sent to you and the ones you accepted are here.',
    cabinetPending: 'Your application is being reviewed. The cabinet opens once it is approved — we will tell you here.',
    cabinetJoin: 'The cabinet is for lawyers on the Davo list. To join the list: /advokat',
  },
};

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rows2 = <B,>(items: B[]) => items.reduce<B[][]>((acc, x, i) => (i % 2 ? acc[acc.length - 1].push(x) : acc.push([x]), acc), []);
/** Yordamchi qadam xato bersa ham advokat javobsiz qolmasin: xato yoziladi, chaqiruvchi `undefined` oladi */
const attempt = <R,>(what: string, run: () => Promise<R>): Promise<R | undefined> =>
  Promise.resolve()
    .then(run)
    .catch((e) => (console.error(`lawyer ${what}`, String(e).slice(0, 160)), undefined));

/** Mini App'ni kabinet bo'limida ochadigan tugma: advokat ro'yxatga qo'shilganda, /kabinet buyrug'ida va so'rov qabul qilingach. Manzil so'rov xabaridagi tugma bilan bitta (lead-flow) */
export const cabinetKeyboard = (lang: Lang) => ({ inline_keyboard: [[{ text: T[lang].cabinetButton, web_app: { url: CABINET_URL } }]] });

// ---------- admin ko'radigan ariza ----------

export function lawyerAdminText(l: LawyerDoc, auto = false): string {
  // auto — advokat ro'yxatga o'zi qo'shildi (tasdiq kutilmaydi): admin faqat xabardor qilinadi va kerak bo'lsa chiqarib yuboradi
  // Kutayotgan arizada ism oddiy bo'lmasa, admin nega tasdiq so'ralayotganini ko'radi (oddiy ismli advokat o'zi qo'shiladi — ./lawyers.ts, plainName)
  const state = auto
    ? "\n\n✅ <b>Ro'yxatga o'zi qo'shildi</b> — tasdiq kutilmadi, 1 oylik PRO berildi. Shubhali bo'lsa, pastdagi tugma bilan chiqaring."
    : l.status === 'approved'
      ? '\n\n✅ <b>Tasdiqlandi</b>'
      : l.status === 'rejected'
        ? '\n\n❌ <b>Rad etildi</b>'
        : l.status === 'pending' && !plainName(l.name)
          ? "\n\n⚠️ Ismi oddiy emas — shu sabab ro'yxatga o'zi qo'shilmadi, qaroringizni kutyapti."
          : '';
  // Ism bosiladigan havola: admin profilni ochib, advokatga o'zi yoza oladi
  return `⚖️ <b>Advokat arizasi</b>\n<a href="tg://user?id=${l.tgId}">${esc(l.name)}</a> (@${esc(l.username)}) · ID ${l.tgId}\nYo'nalish: ${LAW_AREAS[l.area]?.uz ?? esc(l.area)}\nHudud: ${esc(l.region || '—')}${state}`;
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

/** Adminlarga ariza, tugmalari bilan. Bitta adminga yetmasa ham qolganlariga boradi; bu qadamdagi xato advokatni javobsiz qoldirmaydi. */
async function tellAdmins(l: LawyerDoc, auto: boolean) {
  await attempt('admins', async () => {
    const text = lawyerAdminText(l, auto);
    for (const admin of await adminIds()) await say(admin, text, { reply_markup: lawyerKeyboard(l) }).catch(() => {});
  });
}

/** Admin: kutayotgan arizalar va oxirgi tasdiqlangan advokatlar — har biri o'z tugmalari bilan (admin xabari yo'qolgan bo'lsa ham qaror qilish mumkin) */
export async function showLawyers(chatId: number) {
  const list = await adminLawyers(10);
  if (!list.length) return say(chatId, "Advokat arizalari ham, ro'yxatdagi advokatlar ham yo'q.");
  for (const l of list) await say(chatId, lawyerAdminText(l), { reply_markup: lawyerKeyboard(l) });
}

/** Admin: /advokat <id> — bitta advokatning arizasi, tugmalari bilan */
export async function showLawyerCard(chatId: number, tgId: number) {
  const l = await getLawyer(tgId);
  return say(chatId, l ? lawyerAdminText(l) : 'Bunday advokat topilmadi.', l ? { reply_markup: lawyerKeyboard(l) } : {});
}

// ---------- ro'yxatga qo'shilgan advokatga xabar ----------

/**
 * «Ro'yxatga qo'shildingiz» matni. Undan oldin shu advokatni kutib turgan ochiq so'rovlar yuboriladi (lead-flow): ular bo'lsa,
 * matnga bitta qator qo'shiladi — yangi advokat birinchi daqiqadayoq ish ko'radi, so'rovlar esa egasiz qolmaydi.
 */
async function listedText(lawyerId: number, lang: Lang, gifted: boolean): Promise<string> {
  const waiting = (await attempt('waiting', () => offerWaiting(lawyerId))) || 0;
  return T[lang].approved(gifted) + (waiting > 0 ? `\n\n${T[lang].waiting(waiting)}` : '');
}

/** Advokat ro'yxatga o'zi qo'shildi (admin tasdig'i kutilmadi): adminlar xabardor qilinadi, advokatga — xabar va kabinet tugmasi */
async function joined(chatId: number, lang: Lang, r: JoinResult) {
  await tellAdmins(r.doc, true);
  await say(chatId, await listedText(r.doc.tgId, lang, r.gifted), { reply_markup: cabinetKeyboard(lang) });
}

/**
 * Arizasi «ko'rib chiqilmoqda» holatida qolgan advokat qaytib keldi. Admin unga hech qachon qaror chiqarmagan bo'lsa (eski tartibdan
 * qolgan yoki avtomatik tasdiq uzilib qolgan ariza), endi kutilmaydi — shu yerning o'zida ro'yxatga qo'shiladi. true — qo'shildi va xabar berildi.
 */
async function finishPending(chatId: number, tgId: number, lang: Lang): Promise<boolean> {
  const r = await attempt('finish', () => finishPendingJoin(tgId));
  if (!r?.auto) return false;
  await joined(chatId, lang, r);
  return true;
}

// ---------- advokat: ro'yxatga qo'shilish ----------

// Havola bilan kelgan advokat botni o'zbekcha ko'radi va salomlashuvni ko'rmaydi: oqimning birinchi xabari ostida til tugmalari bo'ladi
const needUsername = (chatId: number, lang: Lang) => say(chatId, T[lang].needUsername, { reply_markup: { inline_keyboard: [langRow('lawyer')] } });

/**
 * Oqimning birinchi xabari, holatga qarab: ro'yxatdagiga — kabinet, arizasi kutayotganga — natija, qolganlarga — yo'nalish savoli.
 * Til shu xabardagi tugma bilan almashtirilganda ham shu xabar yangi tilda qayta yuboriladi.
 */
export async function askLawyerArea(chatId: number, who: Who, lang: Lang) {
  const t = T[lang];
  // Ro'yxatdagi yoki arizasi ko'rilayotgan advokatga yo'nalish qayta so'ralmaydi
  const st = await lawyerStatus(who.tgId).catch(() => undefined);
  if (st === 'approved') return say(chatId, t.listed, { reply_markup: cabinetKeyboard(lang) });
  if (st === 'pending') return (await finishPending(chatId, who.tgId, lang)) || say(chatId, t.pending);
  if (!who.username) return needUsername(chatId, lang);
  return say(chatId, t.area, { reply_markup: { inline_keyboard: [...rows2(Object.entries(LAW_AREAS).map(([k, v]) => ({ text: v[lang], callback_data: `la:${k}` }))), langRow('lawyer')] } });
}

/** Odam advokat ekanini aytdi (/advokat, ?start=lawyer havolasi yoki «Ha, ro'yxatga qo'shing»): toifasi va roziligi yoziladi, keyin oqim boshlanadi */
export async function beginLawyer(chatId: number, who: Who, lang: Lang) {
  await setAccountRole(who.tgId, 'lawyer');
  await markLawyerLead(who.tgId);
  return askLawyerArea(chatId, who, lang);
}

interface LawyerCallback {
  data?: string;
  message?: { message_id: number; chat: { id: number } };
}

/**
 * Advokat oqimi tugmalari: yo'nalish (la:), hudud (lr:) va adminning ariza ostidagi qarori (law:). true — tugma shu yerda ishlandi.
 * `isAdmin` — bosgan odam admin (law: tugmasi faqat unga ishlaydi).
 */
export async function onLawyerCallback(cb: LawyerCallback, chatId: number, who: Who, lang: Lang, isAdmin: boolean): Promise<boolean> {
  const t = T[lang];
  const area = /^la:([a-z]+)$/.exec(cb.data || '');
  if (area) {
    if (!who.username) return (await needUsername(chatId, lang), true);
    const st = await startLawyer(who.tgId, who.name, who.username, area[1]);
    if (st === 'ok') await say(chatId, t.region, { reply_markup: { inline_keyboard: rows2(LAW_REGIONS.map((r, i) => ({ text: r, callback_data: `lr:${i}` }))) } });
    else if (st !== 'pending' || !(await finishPending(chatId, who.tgId, lang))) await say(chatId, st === 'approved' ? t.listed : st === 'pending' ? t.pending : st === 'wait' ? t.wait : t.again);
    return true;
  }
  const region = /^lr:(\d{1,2})$/.exec(cb.data || '');
  if (region) {
    const r = await joinLawyer(who.tgId, Number(region[1]));
    if (!r) return (await say(chatId, t.again), true);
    const l = r.doc;
    // Arizasiga admin qaror chiqarmagan advokat darhol ro'yxatda (eski tartibdan kutib qolgani ham — joinLawyer shunday qiladi):
    // tasdiq kutilmaydi, kabinet shu xabardagi tugma bilan ochiladi
    if (r.notify && r.auto) return (await joined(chatId, lang, r), true);
    // Adminlarga faqat holat shu bosishda o'zgarganda xabar boradi (tugmani qayta bosish — yo'q)
    if (r.notify) await tellAdmins(l, false);
    await say(chatId, l.status === 'approved' ? t.listed : l.status === 'rejected' ? t.wait : r.notify ? t.sent : t.pending);
    return true;
  }
  const law = /^law:(ok|no|off|re):(\d{3,15})(?::([0-9a-z]{1,11}))?$/.exec(cb.data || '');
  if (!law) return false;
  if (!isAdmin) return true;
  const r = await decideLawyer(Number(law[2]), law[1] as LawyerAction, law[3] ? parseInt(law[3], 36) : undefined);
  if (!r) return (await say(chatId, 'Ariza topilmadi.'), true);
  if (r.stale) return (await say(chatId, 'Bu eski ariza: advokat uni qayta yuborgan. Yangi xabardagi tugmani bosing yoki /admin → Advokatlar.'), true);
  const l = r.doc;
  if (l.status === 'draft') return (await say(chatId, "Advokat arizani qayta to'ldiryapti. Yuborgach, yangi xabar keladi."), true);
  if (cb.message) await tg('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text: lawyerAdminText(l), parse_mode: 'HTML', reply_markup: lawyerKeyboard(l) }).catch(() => {});
  // Advokatga faqat holat haqiqatan o'zgarganda yoziladi (tugma ikki marta bosilsa — bitta xabar)
  if (!r.changed) return true;
  // Xabar advokatning o'zi tanlagan tilda boradi (tugmani bosgan adminning tilida emas)
  const ll = await langFor(l.tgId);
  // Tasdiqlangan advokat kabinetni shu xabardagi tugma bilan ochadi
  if (law[1] === 'ok' || law[1] === 're') await say(l.tgId, await listedText(l.tgId, ll, r.gifted), { reply_markup: cabinetKeyboard(ll) }).catch(() => {});
  // Ro'yxatdan chiqarilganda sovg'a PRO oyi ham to'xtagan bo'lsa (decideLawyer: giftRevoked), advokat buni shu xabardan biladi
  else await say(l.tgId, law[1] === 'no' ? T[ll].rejected : T[ll].delisted(r.giftRevoked === true)).catch(() => {});
  return true;
}

// ---------- advokat kabineti ----------

/** /kabinet: ro'yxatdagi advokatga kabinet tugmasi; arizasi ko'rilayotgan yoki advokat bo'lmagan odamga — nima qilish kerakligi */
export async function showCabinet(chatId: number, tgId: number, lang: Lang) {
  const st = await lawyerStatus(tgId).catch(() => undefined);
  if (st === 'approved') return say(chatId, T[lang].cabinet, { reply_markup: cabinetKeyboard(lang) });
  if (st === 'pending') return (await finishPending(chatId, tgId, lang)) || say(chatId, T[lang].cabinetPending);
  return say(chatId, T[lang].cabinetJoin);
}
