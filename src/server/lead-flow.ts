// Fuqaro so'rovining to'liq oqimi: yaratish → advokatlarga va adminlarga xabar → qabul qilish → ikki tomonga kontakt.
// Bot ham, ilova (api/lawyers.ts) ham faqat shu yerdagi funksiyalarni chaqiradi (submitLead, acceptLead, resendLead, offerWaiting) —
// xabarlar bitta joyda tuziladi.
import { chatQuery } from '../domain/chat.js';
import { asLang, type Lang } from '../domain/lang.js';
import { LAW_AREAS } from '../domain/lawyers.js';
import { adminIds, getAccount } from './billing.js';
import { publicName, type LawyerDoc } from './lawyers.js';
import { regionName } from './bot-lead-region.js';
import { LEAD_BATCH, claimWaiting, createLead, dispatchLead, draftLead, takeLead, type Lead, type NewLead, type TakeResult } from './leads.js';
import { APP_URL, BUILD_TAG, tg } from './telegram.js';

/** Bot tugmalari (callback_data). t — advokat qabul qiladi; m — admin navbatdagi advokatlarga yuboradi. */
export const LEAD_CB = {
  take: (id: string) => `ld:t:${id}`,
  more: (id: string) => `ld:m:${id}`,
} as const;
export const LEAD_CB_RE = /^ld:(t|m):([a-z0-9]{10})$/;

/** Mini App'dagi advokat kabineti: «Kabinet» tugmasi ilovani shu bo'limda ochadi */
export const CABINET_URL = `${APP_URL}/app?v=${BUILD_TAG}&open=cabinet`;
/** Mini App'ni shu so'rov bo'yicha yozishma ochiq holda ochadi (fuqaro va advokat Davo ichida yozishadi: ./lead-chat.ts) */
export const chatUrl = (leadId: string) => `${APP_URL}/app?v=${BUILD_TAG}&${chatQuery(leadId)}`;

interface Texts {
  // advokatga: yangi so'rov
  offer: string;
  area: string;
  noArea: string;
  region: string;
  noText: string;
  /** AI xulosasi sarlavhasi (fuqaroning o'z so'zidan oldin turadi) */
  summary: string;
  quote: (text: string) => string;
  rule: string;
  take: string;
  cabinet: string;
  // qabul qilgan advokatga: mijoz kontakti
  yours: string;
  client: string;
  told: string;
  untold: string;
  writeClient: string;
  // mijozga: advokat topildi
  found: string;
  accepted: (lawyer: string) => string;
  next: string;
  terms: string;
  /** Tekshirilmagan (eski tartibda qo'shilgan) advokat: Davo guvohnomani ko'rmagan */
  check: string;
  /** Reyestr bo'yicha tasdiqlangan advokat: faqat tekshirilgan narsa aytiladi — reyestrdagi ism va tekshiruv paytida faol litsenziya */
  checked: (fullName: string, firm: string | null) => string;
  writeLawyer: string;
  /** Mini App ichidagi yozishma tugmasi (ikki tomonga ham) */
  chat: string;
}

const T: Record<Lang, Texts> = {
  uz: {
    offer: "🙋 <b>Yangi mijoz so'rovi</b>",
    area: "Yo'nalish",
    noArea: 'aniqlanmagan',
    region: 'Hudud',
    noText: 'Mijoz muammoni yozmagan.',
    summary: '🧠 AI xulosa:',
    quote: (s) => `«${s}»`,
    rule: "Birinchi bo'lib qabul qilgan advokat mijozning kontaktini oladi.",
    take: '✅ Qabul qilaman',
    cabinet: '🗂 Kabinet',
    yours: "✅ <b>So'rov sizniki</b>",
    client: 'Mijoz',
    told: "Mijozga ismingiz va Telegram manzilingiz yuborildi. Unga Davo ichida yoki Telegram'da yozing.",
    untold: "Mijozga xabarimiz yetmadi (botni ishga tushirmagan bo'lishi mumkin). Unga Davo ichida yoki Telegram'da yozing.",
    writeClient: '✍️ Mijozga yozish',
    found: '⚖️ <b>Advokat topildi</b>',
    accepted: (lawyer) => `${lawyer} so'rovingizni qabul qildi.`,
    next: "Advokat bilan Davo ichida yozishing (pastdagi tugma) yoki Telegram'da yozing.",
    terms: "Xizmat shartlari va haqini advokat bilan o'zingiz kelishasiz.",
    check: "Davo advokatlik guvohnomasini tekshirmaydi: kelishishdan oldin guvohnomani so'rang, oldindan pul o'tkazmang.",
    checked: (name, firm) =>
      `Reyestr bo'yicha tasdiqlangan: advokat Adliya vazirligi reyestrida ${name}${firm ? ` (${firm})` : ''} nomi bilan qayd etilgan, tekshiruv paytida litsenziyasi amalda edi. Advokat xizmati uchun Davo kafolat bermaydi — oldindan pul o'tkazmang.`,
    writeLawyer: '✍️ Advokatga yozish',
    chat: '💬 Davo ichida yozishish',
  },
  ru: {
    offer: '🙋 <b>Новый запрос от клиента</b>',
    area: 'Направление',
    noArea: 'не указано',
    region: 'Регион',
    noText: 'Клиент не описал проблему.',
    summary: '🧠 Резюме ИИ:',
    quote: (s) => `«${s}»`,
    rule: 'Контакт клиента получит адвокат, который первым примет запрос.',
    take: '✅ Принимаю',
    cabinet: '🗂 Кабинет',
    yours: '✅ <b>Запрос ваш</b>',
    client: 'Клиент',
    told: 'Клиент получил ваше имя и ссылку на ваш Telegram. Напишите ему в чате Davo или в Telegram.',
    untold: 'Наше сообщение до клиента не дошло (возможно, бот не запущен). Напишите ему в чате Davo или в Telegram.',
    writeClient: '✍️ Написать клиенту',
    found: '⚖️ <b>Адвокат найден</b>',
    accepted: (lawyer) => `Ваш запрос принят. Адвокат: ${lawyer}.`,
    next: 'Переписывайтесь с адвокатом в чате Davo (кнопка ниже) или в Telegram.',
    terms: 'Условия и стоимость услуг вы согласуете с адвокатом сами.',
    check: 'Davo не проверяет адвокатское удостоверение: попросите показать его до того, как договоритесь, и не переводите деньги заранее.',
    checked: (name, firm) =>
      `Проверен по реестру Минюста: в реестре значится как ${name}${firm ? ` (${firm})` : ''}, на момент проверки лицензия действовала. За услуги адвоката Davo не ручается — не переводите деньги заранее.`,
    writeLawyer: '✍️ Написать адвокату',
    chat: '💬 Чат в Davo',
  },
  en: {
    offer: '🙋 <b>New client request</b>',
    area: 'Area',
    noArea: 'not specified',
    region: 'Region',
    noText: 'The client did not describe the problem.',
    summary: '🧠 AI summary:',
    quote: (s) => `“${s}”`,
    rule: "The first lawyer to accept gets the client's contact.",
    take: '✅ Accept',
    cabinet: '🗂 Cabinet',
    yours: '✅ <b>The request is yours</b>',
    client: 'Client',
    told: 'The client has received your name and Telegram link. Write to them in the Davo chat or on Telegram.',
    untold: 'Our message did not reach the client (the bot may not be started). Write to them in the Davo chat or on Telegram.',
    writeClient: '✍️ Message the client',
    found: '⚖️ <b>A lawyer has been found</b>',
    accepted: (lawyer) => `${lawyer} has accepted your request.`,
    next: 'Chat with the lawyer inside Davo (button below) or on Telegram.',
    terms: 'You agree on the terms and the fee with the lawyer directly.',
    check: "Davo does not check the lawyer's licence: ask to see it before you agree, and do not pay in advance.",
    checked: (name, firm) =>
      `Verified in the Ministry of Justice registry: listed as ${name}${firm ? ` (${firm})` : ''}, with a licence that was active at the time of the check. Davo gives no guarantee for the lawyer's services — do not pay in advance.`,
    writeLawyer: '✍️ Message the lawyer',
    chat: '💬 Chat in Davo',
  },
};

const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Ism bosiladigan havola bo'ladi: username'i yo'q odamga ham profilidan yozish mumkin */
const person = (tgId: number, name: string, username: string | null) => `<a href="tg://user?id=${tgId}">${esc(name || `ID ${tgId}`)}</a>${username ? ` (@${esc(username)})` : ''}`;
const areaName = (area: string | null, lang: Lang) => (area && Object.hasOwn(LAW_AREAS, area) ? LAW_AREAS[area][lang] : area ? esc(area) : T[lang].noArea);
/**
 * Qabul qilingandan keyingi tugmalar: birinchi qatorda — Davo ichidagi yozishma (Mini App), ikkinchisida — Telegram'da yozish.
 * Username yaroqsiz bo'lsa Telegram tugmasi qo'yilmaydi (buzuq havola butun xabarni to'xtatib qo'ymasin).
 */
const takenKeyboard = (leadId: string, lang: Lang, write: string, username: string | null) => ({
  reply_markup: {
    inline_keyboard: [[{ text: T[lang].chat, web_app: { url: chatUrl(leadId) } }], ...(username && USERNAME_RE.test(username) ? [[{ text: write, url: `https://t.me/${username}` }]] : [])],
  },
});

/** So'rov mazmuni: yo'nalish, hudud va savol. Mijozning ismi, username'i va ID'si bu yerda yo'q. */
function details(lead: Lead, lang: Lang): string {
  const t = T[lang];
  const rows = [`${t.area}: ${areaName(lead.area, lang)}`];
  // Hudud nomi o'quvchi tilida (ilovadagidek)
  if (lead.region) rows.push(`${t.region}: ${esc(regionName(lead.region, lang))}`);
  // AI xulosasi (bo'lsa) fuqaroning o'z so'zidan oldin: advokat ishni darhol tushunadi
  const summary = typeof lead.summary === 'string' && lead.summary ? ['', `<b>${t.summary}</b>`, esc(lead.summary)] : [];
  return [...rows, ...summary, '', lead.text ? t.quote(esc(lead.text)) : `<i>${t.noText}</i>`].join('\n');
}

/** Advokatga boradigan taklif — mijoz kimligisiz: kontakt faqat so'rov qabul qilingach beriladi */
export const offerText = (lead: Lead, lang: Lang) => `${T[lang].offer}\n${details(lead, lang)}\n\n${T[lang].rule}`;
export const offerKeyboard = (id: string, lang: Lang) => ({ inline_keyboard: [[{ text: T[lang].take, callback_data: LEAD_CB.take(id) }], [{ text: T[lang].cabinet, web_app: { url: CABINET_URL } }]] });

/** Bitta xabar. Yetib bormasa (bot to'xtatilgan, tarmoq uzilgan) — false: xato tashqariga chiqmaydi, qolgan xabarlar yuborilaveradi. */
async function deliver(chatId: number, text: string, extra: Record<string, unknown> = {}): Promise<boolean> {
  try {
    const r = await tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
    if (!r.ok) console.error('lead send', String(r.description).slice(0, 120));
    return r.ok === true;
  } catch (e) {
    console.error('lead send', String(e).slice(0, 120));
    return false;
  }
}

/**
 * Boshqa odamga boradigan xabar tili — uning o'zi tanlagani (accounts/<id>.langPick: til tugmalari yoki /til); tanlamagan bo'lsa o'zbekcha.
 * `lang` maydoniga qaralmaydi: unda avval Telegram ilovasi tilidan yozilgan qiymat qolgan bo'lishi mumkin — u tanlov emas.
 */
export async function langOf(tgId: number): Promise<Lang> {
  const acc = (await getAccount(tgId).catch(() => undefined)) as { langPick?: unknown } | undefined;
  return asLang(acc?.langPick) ?? 'uz';
}

/** Tanlangan advokatlarga taklifni yuboradi, har biriga o'z tilida. Natija — har bir advokatga yetib borgan-bormagani. */
function offer(lead: Lead, lawyers: LawyerDoc[]): Promise<boolean[]> {
  return Promise.all(
    lawyers.map(async (l) => {
      const lang = await langOf(l.tgId);
      return deliver(l.tgId, offerText(lead, lang), { reply_markup: offerKeyboard(lead.id, lang) });
    }),
  );
}

/** Adminlarga xabar. Natija — nechta adminga yetib bordi. */
async function tellAdmins(text: string, extra: Record<string, unknown> = {}): Promise<number> {
  const admins = await adminIds().catch(() => [] as number[]);
  return (await Promise.all(admins.map((id) => deliver(id, text, extra)))).filter(Boolean).length;
}

/** Adminlar so'rov egasini ko'radi (odatdagidek) va so'rov kimlarga borganini biladi */
function adminText(lead: Lead, lawyers: LawyerDoc[], delivered: boolean[]): string {
  const head = `🙋 <b>Advokat so'rovi</b> · №${lead.id}\n${person(lead.tgId, lead.name, lead.username)} · ID ${lead.tgId}\n${details(lead, 'uz')}`;
  if (!lead.rounds) return `${head}\n\n⚠️ So'rov bazaga yozilmadi va advokatlarga yuborilmadi. Mijoz bilan o'zingiz bog'laning.`;
  if (!lawyers.length) return `${head}\n\nMos advokat topilmadi: so'rov hali hech kimga yuborilmadi.`;
  const list = lawyers.map((l, i) => `${delivered[i] ? '✓' : '✗'} ${esc(l.name)} (@${esc(l.username)})`).join('\n');
  return `${head}\n\n${lawyers.length} ta advokatga yuborildi, ${delivered.filter(Boolean).length} tasiga yetib bordi:\n${list}`;
}

/**
 * Oxirgi qator. Reyestr bo'yicha tasdiqlangan advokat — reyestrdagi to'liq ismi va (bo'lsa) tuzilmasi bilan; qolganlari — ogohlantirish:
 * eski tartibda o'zi qo'shilgan, guvohnomasini Davo ko'rmagan — mijoz kelishishdan oldin buni bilishi kerak.
 */
function checkLine(lawyer: LawyerDoc, lang: Lang): string {
  const reg = lawyer.verified === true ? lawyer.reg : undefined;
  if (!reg) return `⚠️ ${T[lang].check}`;
  return `✅ ${T[lang].checked(esc(reg.fullName || reg.name || lawyer.name), reg.firm ? esc(reg.firm) : null)}`;
}

/**
 * Mijozga: so'rovini kim qabul qilgani — mijozning o'z tilida. Tekshirilmagan advokatning eski ismi (emoji, «ADVOKAT.» kabi bezak)
 * ochiq ro'yxatdagidek tozalanadi; tasdiqlanganniki reyestrdan olingan, o'zgarmaydi.
 */
function foundText(lead: Lead, lawyer: LawyerDoc): string {
  const t = T[lead.lang];
  const about = [areaName(lawyer.area, lead.lang), esc(regionName(lawyer.region || '', lead.lang))].filter(Boolean).join(' · ');
  const name = lawyer.verified === true ? lawyer.name : publicName(lawyer.name);
  return `${t.found}\n${t.accepted(`<b>${esc(name)}</b> (@${esc(lawyer.username)})`)}\n${about}\n\n${t.next}\n<i>${t.terms}</i>\n\n${checkLine(lawyer, lead.lang)}`;
}

/** Qabul qilgan advokatga: mijoz kimligi va savoli. `told` — mijozga xabar yetib bordimi */
function contactText(lead: Lead, lang: Lang, told: boolean): string {
  const t = T[lang];
  return `${t.yours}\n${t.client}: ${person(lead.tgId, lead.name, lead.username)}\n${details(lead, lang)}\n\n${told ? t.told : t.untold}`;
}

/**
 * Fuqaro so'rov yubordi. So'rovni yaratadi; yangi bo'lsa tanlangan advokatlarga (har biriga o'z tilida, «Qabul qilaman»
 * va «Kabinet» tugmalari bilan; mijoz ismi va kontaktisiz) hamda adminlarga («Yana 3 tasiga yuborish» tugmasi bilan) xabar beradi.
 * `sent` — xabar yetib borgan advokatlar soni; `fresh: false` — fuqaroning shu sutkadagi so'rovi allaqachon bor (xabar yuborilmaydi).
 * Fuqaroning o'ziga javobni chaqiruvchi beradi (bot — xabar, ilova — ekran).
 */
export async function submitLead(input: NewLead): Promise<{ lead: Lead; sent: number; fresh: boolean }> {
  let made: Awaited<ReturnType<typeof createLead>>;
  try {
    made = await createLead(input);
  } catch (e) {
    // Baza javob bermadi: so'rov yo'qolmasin — to'g'ridan-to'g'ri adminlarga boradi. Ularga ham yetmasa, xato chaqiruvchiga
    // qaytadi: fuqaro «qabul qilindi» degan noto'g'ri javobni emas, «qayta urinib ko'ring»ni ko'radi.
    console.error('lead create', String(e).slice(0, 160));
    const lead = draftLead(input);
    if (!(await tellAdmins(adminText(lead, [], [])))) throw e;
    return { lead, sent: 0, fresh: true };
  }
  const { lead, lawyers, fresh } = made;
  if (!fresh) return { lead, sent: 0, fresh: false };
  const delivered = await offer(lead, lawyers);
  // «Yana yuborish» tugmasi faqat bazadagi so'rovga ishlaydi
  const more = lead.rounds ? { reply_markup: { inline_keyboard: [[{ text: `➡️ Yana ${LEAD_BATCH} tasiga yuborish`, callback_data: LEAD_CB.more(lead.id) }]] } } : {};
  await tellAdmins(adminText(lead, lawyers, delivered), more);
  return { lead, sent: delivered.filter(Boolean).length, fresh: true };
}

/**
 * Advokat so'rovni qabul qildi. `ok` bo'lsa: advokatga mijoz kontakti va savoli, mijozga (o'z tilida) advokatning ismi va
 * Telegram manzili, adminlarga qisqa xabar yuboriladi. Qolgan natijalarda hech kimga xabar yuborilmaydi.
 * Shu advokat qayta bossa — `ok`, lekin xabarlar ikkinchi marta yuborilmaydi (`repeat: true`).
 */
export async function acceptLead(id: string, lawyerId: number): Promise<{ result: TakeResult; lead?: Lead; repeat?: boolean }> {
  const r = await takeLead(id, lawyerId);
  // Mijoz ma'lumoti faqat `ok` javobida qaytadi: boshqa natijalarda chaqiruvchiga so'rovning o'zi berilmaydi
  if (r.result !== 'ok' || !r.lead || !r.lawyer) return { result: r.result };
  if (r.repeat) return { result: 'ok', lead: r.lead, repeat: true };
  // So'rov bazada allaqachon shu advokatniki: xabar yuborishdagi har qanday xato natijani o'zgartirmaydi (kontakt kabinetda ham bor)
  await announce(r.lead, r.lawyer).catch((e) => console.error('lead announce', String(e).slice(0, 160)));
  return { result: 'ok', lead: r.lead };
}

/** Qabul qilingani haqida uch tomonga xabar: mijozga, advokatga va adminlarga */
async function announce(taken: Lead, lawyer: LawyerDoc): Promise<void> {
  const lead: Lead = { ...taken, lang: asLang(taken.lang) ?? 'uz' };
  // Avval mijozga yoziladi: advokatga boradigan xabar mijoz xabardor bo'lgan-bo'lmaganini aytadi
  const told = await deliver(lead.tgId, foundText(lead, lawyer), takenKeyboard(lead.id, lead.lang, T[lead.lang].writeLawyer, lawyer.username));
  const lang = await langOf(lawyer.tgId);
  const note = `✅ So'rov №${lead.id}: ${person(lawyer.tgId, lawyer.name, lawyer.username)} qabul qildi. Mijoz: ${person(lead.tgId, lead.name, lead.username)}.${told ? '' : ' ⚠️ Mijozga xabar yetmadi.'}`;
  await Promise.all([deliver(lawyer.tgId, contactText(lead, lang, told), takenKeyboard(lead.id, lang, T[lang].writeClient, lead.username)), tellAdmins(note)]);
}

/** Admin: ochiq so'rovni navbatdagi advokatlarga yuboradi. So'rov yo'q yoki qabul qilingan — null; mos advokat qolmagan — `sent: 0`. */
export async function resendLead(id: string): Promise<{ lead: Lead; sent: number } | null> {
  const r = await dispatchLead(id);
  if (!r) return null;
  const delivered = await offer(r.lead, r.lawyers);
  return { lead: r.lead, sent: delivered.filter(Boolean).length };
}

/**
 * Advokat ro'yxatga qo'shildi yoki qayta tasdiqlandi: uni kutib turgan ochiq so'rovlar (o'z yo'nalishidagi, hali LEAD_BATCH ta advokatga
 * yetmagan, eng yangi 3 tasi) odatdagi taklif xabari bilan yuboriladi — mijoz kimligisiz, «Qabul qilaman» tugmasi bilan.
 * Natija — yetib borgan takliflar soni (yetib bormagani ham kabinetda ko'rinadi). Xato chiqarmaydi: bu qo'shimcha qadam, u uzilsa ham
 * advokat ro'yxatga qo'shilgani haqidagi javobini oladi.
 */
export async function offerWaiting(lawyerId: number): Promise<number> {
  try {
    const leads = await claimWaiting(lawyerId);
    if (!leads.length) return 0;
    const lang = await langOf(lawyerId);
    let sent = 0;
    // Ketma-ket yuboriladi: xabarlar chatda tanlangan tartibda (yangisi oldin) turadi
    for (const lead of leads) if (await deliver(lawyerId, offerText(lead, lang), { reply_markup: offerKeyboard(lead.id, lang) })) sent++;
    return sent;
  } catch (e) {
    console.error('lead waiting', String(e).slice(0, 160));
    return 0;
  }
}
