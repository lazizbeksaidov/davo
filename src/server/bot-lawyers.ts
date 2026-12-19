// Botdagi advokat oqimi: reyestr bo'yicha tekshiruv (raqam → kerak bo'lsa F.I.Sh.) → yo'nalish → hudud → ro'yxatda, /kabinet, adminning qarorlari.
// Bu fayl faqat suhbatni yuritadi. Qoidalar va baza — ./lawyers.ts, reyestr — ./registry.ts; kutib turgan so'rovlarni yuborish — ./lead-flow.ts.
import type { Lang } from '../domain/lang.js';
import { LAW_AREAS, LAW_REGIONS } from '../domain/lawyers.js';
import { adminIds, getAccount } from './billing.js';
import type { Run } from './bot-chat.js';
import { LANG_ASK, langFor, langRow } from './bot-lang.js';
import { CABINET_URL, offerWaiting } from './lead-flow.js';
import { REAPPLY_MS, adminLawyers, awaitsName, decideLawyer, finishPendingJoin, getLawyer, joinLawyer, lawyerStatus, markNoticed, showable, startLawyer, unverifiedLawyers, verifyByName, verifyByPhone } from './lawyers.js';
import { nameTokens } from './registry.js';
import type { JoinResult, LawyerAction, LawyerDoc, VerifyOutcome } from './lawyers.js';
import { markLawyerLead, setAccountRole } from './store.js';
import { tg } from './telegram.js';
import { LAWYER_T } from './bot-lawyers-text.js';
import { regionName } from './bot-lead-region.js';

/** Advokat oqimidagi odam: Telegram ismi va username'i (ro'yxatdagi ism tasdiqlangach reyestrdan olinadi) */
export interface Who {
  tgId: number;
  name: string;
  username: string | null;
}

/** Telegram `message.contact`: faqat kerakli maydonlar */
export interface LawyerContact {
  phone_number?: string;
  user_id?: number;
  /** Xabar boshqa chatdan uzatilgan (eski kontakt kartasi): tugma bilan hozir yuborilgan raqam emas */
  forwarded?: boolean;
}

const T = LAWYER_T;

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rows2 = <B,>(items: B[]) => items.reduce<B[][]>((acc, x, i) => (i % 2 ? acc[acc.length - 1].push(x) : acc.push([x]), acc), []);
/** Yordamchi qadam xato bersa ham advokat javobsiz qolmasin: xato yoziladi, chaqiruvchi `undefined` oladi */
const attempt = <R,>(what: string, run: () => Promise<R>): Promise<R | undefined> =>
  Promise.resolve()
    .then(run)
    .catch((e) => (console.error(`lawyer ${what}`, String(e).slice(0, 160)), undefined));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Raqam yuborilgandan keyingi har bir javob pastdagi tugmani olib tashlaydi: u endi kerak emas */
const NO_KEYBOARD = { reply_markup: { remove_keyboard: true } };

/** Mini App'ni kabinet bo'limida ochadigan tugma: advokat ro'yxatga qo'shilganda, /kabinet buyrug'ida va so'rov qabul qilingach. Manzil so'rov xabaridagi tugma bilan bitta (lead-flow) */
export const cabinetKeyboard = (lang: Lang) => ({ inline_keyboard: [[{ text: T[lang].cabinetButton, web_app: { url: CABINET_URL } }]] });

/** Telegram raqamini so'raydigan tugma: Telegram raqamni hisob egasining o'zidan yuboradi (contact.user_id = yuboruvchi) */
export const verifyKeyboard = (lang: Lang) => ({ keyboard: [[{ text: T[lang].verifyButton, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true });

// ---------- admin ko'radigan ariza ----------

const phoneText = (p: string) => (/^\d{9}$/.test(p) ? `+998${p}` : esc(p));

/** Reyestrdan olingan ma'lumot: admin kim bilan ish ko'rayotganini ko'radi. Telefon bilan isbotlanmagan bo'lsa — ogohlantirish va Telegram raqami */
function regBlock(l: LawyerDoc): string {
  const r = l.reg;
  // Reyestr yozuvisiz kutayotgan (eski) ariza tasdiqlanmaydi: tugmasi ham yo'q, advokat avval botda tekshiruvdan o'tadi
  if (!r && l.status === 'pending')
    return `\n📜 <b>Reyestr bo'yicha tekshirilmagan</b> — bu holda tasdiqlab bo'lmaydi. Advokat botda raqamini yuborib tekshiruvdan o'tsa, ${l.decidedAt === undefined ? "ro'yxatga o'zi qo'shiladi." : "tasdiqlash tugmasi bilan yangi karta keladi (bu arizaga avval qaror chiqarilgan — o'zi qo'shilmaydi)."}`;
  if (!r) return "\n📜 Reyestr bo'yicha hali tasdiqlanmagan (eski tartibda qo'shilgan)";
  // Belgi nimaga asoslangani ko'rinadi: admin o'zi tasdiqlagan yozuv «telefon mos kelgan» bo'lib ko'rinmasin
  const mark = !l.verified ? '' : r.phoneMatch === false ? ' — ✅ admin tasdiqlagan (telefon bilan isbotlanmagan)' : " — ✅ reyestr bo'yicha tasdiqlangan";
  const lines = [
    `\n📜 Reyestr: <b>${esc(r.fullName)}</b>${mark}`,
    `Litsenziya: № ${esc(r.licNumber || '—')}${r.since ? `, ${esc(r.since)} dan` : ''}${r.licType ? ` · ${esc(r.licType)}` : ''}`,
    ...(r.firm ? [`Tuzilma: ${esc(r.firm)}`] : []),
    ...(r.region || r.district ? [`Reyestrdagi hudud: ${esc([r.region, r.district].filter(Boolean).join(', '))}`] : []),
  ];
  const phone = l.phone ? phoneText(l.phone) : '—';
  const look = 'Reyestrdagi yozuvni https://e-advokat.uz/lawyer da ism bo\'yicha ko\'ring va advokatga yozib, shaxsini aniqlang.';
  if (r.phoneMatch === false && !l.verified)
    lines.push(
      r.sameNumber
        ? `⚠️ <b>Telefon yagona ekani isbotlanmadi</b> — Telegram raqami (${phone}) reyestrdagi raqamga teng, lekin u bir nechta advokatda yozilgan yoki qidiruv uni yagona deb topa olmadi (tuzilmaning umumiy raqami bo'lishi mumkin). ${look}`
        : `⚠️ <b>Telefon mos kelmadi</b> (reyestrdagi raqam boshqa yoki yo'q) — ism bo'yicha topildi, buni istalgan odam yozishi mumkin. Telegram raqami: ${phone}. ${look}`,
    );
  return lines.join('\n');
}

export function lawyerAdminText(l: LawyerDoc, auto = false): string {
  // auto — advokat ro'yxatga o'zi qo'shildi (reyestr tasdiqladi): admin faqat xabardor qilinadi va kerak bo'lsa chiqarib yuboradi
  // Kutayotgan arizada nega tasdiq so'ralayotgani ko'rinadi: telefon mos kelmagan yoki reyestr tekshiruvi umuman yo'q (regBlock)
  const state = auto
    ? "\n\n✅ <b>Ro'yxatga o'zi qo'shildi</b> — reyestr tasdiqladi, 1 oylik PRO berildi. Shubhali bo'lsa, pastdagi tugma bilan chiqaring."
    : l.status === 'approved'
      ? '\n\n✅ <b>Tasdiqlandi</b>'
      : l.status === 'rejected'
        ? '\n\n❌ <b>Rad etildi</b>'
        : '';
  // Ism bosiladigan havola: admin profilni ochib, advokatga o'zi yoza oladi
  return `⚖️ <b>Advokat arizasi</b>\n<a href="tg://user?id=${l.tgId}">${esc(l.name)}</a> (@${esc(l.username)}) · ID ${l.tgId}\nYo'nalish: ${LAW_AREAS[l.area]?.uz ?? esc(l.area || '—')}\nHudud: ${esc(l.region || '—')}${regBlock(l)}${state}`;
}

/** Ariza ostidagi tugmalar holatga qarab: qaror, xatoni tuzatish yoki ro'yxatdan chiqarish. Tugma aynan shu arizaga bog'lanadi. */
export function lawyerKeyboard(l: LawyerDoc) {
  const btn = (text: string, action: LawyerAction) => ({ text, callback_data: `law:${action}:${l.tgId}${l.submittedAt ? `:${l.submittedAt.toString(36)}` : ''}` });
  const off = btn("🚫 Ro'yxatdan chiqarish", 'off');
  /** Isbotlanmagan reyestr yozuvi admin qarorini kutyapti */
  const open = !!l.reg && l.verified !== true;
  const rows =
    l.status === 'pending'
      ? [l.reg ? [btn('✅ Tasdiqlash', 'ok'), btn('❌ Rad etish', 'no')] : [btn('❌ Rad etish', 'no')]]
      : l.status === 'approved'
        ? // Ro'yxatdagi advokatning yozuvi isbotlanmagan: admin tasdiqlaydi, yozuvni bekor qiladi (ro'yxatdagi o'rni qoladi) yoki chiqaradi
          open ? [[btn("✅ Reyestr tasdig'i", 'vf'), btn('✖️ Yozuvni bekor qilish', 'un')], [off]] : [[off]]
        : l.status === 'rejected'
          ? // Tugma nima qilishini aytadi: isbotlanmagan yozuv bilan tasdiqlash belgi beradi. Reyestrsiz qaytarish — faqat avval ro'yxatda bo'lganga
            open ? [[btn('✅ Reyestr yozuvi bilan tasdiqlash', 're')]] : l.reg || l.lastLeadAt !== undefined ? [[btn('↩️ Baribir tasdiqlash', 're')]] : []
          : [];
  return { inline_keyboard: rows };
}

/** Adminlarga ariza, tugmalari bilan. Bitta adminga yetmasa ham qolganlariga boradi; bu qadamdagi xato advokatni javobsiz qoldirmaydi. */
const tellAdmins = (l: LawyerDoc, auto: boolean) => warnAdmins(lawyerAdminText(l, auto), { reply_markup: lawyerKeyboard(l) });

/** Adminlarga xabar (ariza kartasi yoki ogohlantirish). Bitta adminga yetmasa ham qolganlariga boradi; xato advokatni javobsiz qoldirmaydi */
async function warnAdmins(text: string, extra: Record<string, unknown> = {}) {
  await attempt('admins', async () => {
    for (const admin of await adminIds()) await say(admin, text, extra).catch(() => {});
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

/** Advokat ro'yxatga o'zi qo'shildi (reyestr tasdiqladi, admin kutilmadi): adminlar xabardor qilinadi, advokatga — xabar va kabinet tugmasi */
async function joined(chatId: number, lang: Lang, r: JoinResult) {
  await tellAdmins(r.doc, true);
  await say(chatId, await listedText(r.doc.tgId, lang, r.gifted), { reply_markup: cabinetKeyboard(lang) });
}

/** Kutib qolgan, reyestr tasdiqlagan ariza: shu yerning o'zida ro'yxatga qo'shiladi (finishPendingJoin). true — qo'shildi va xabar berildi. */
async function finishPending(chatId: number, tgId: number, lang: Lang): Promise<boolean> {
  const r = await attempt('finish', () => finishPendingJoin(tgId));
  if (!r?.auto) return false;
  await joined(chatId, lang, r);
  return true;
}

// ---------- advokat: tekshiruv va ro'yxatga qo'shilish ----------

// Havola bilan kelgan advokat botni o'zbekcha ko'radi va salomlashuvni ko'rmaydi: oqimning birinchi xabari ostida til tugmalari bo'ladi
const needUsername = (chatId: number, lang: Lang) => say(chatId, T[lang].needUsername, { reply_markup: { inline_keyboard: [langRow('lawyer')] } });
const askArea = (chatId: number, lang: Lang) =>
  say(chatId, T[lang].area, { reply_markup: { inline_keyboard: [...rows2(Object.entries(LAW_AREAS).map(([k, v]) => ({ text: v[lang], callback_data: `la:${k}` }))), langRow('lawyer')] } });

/** Tekshiruv taklifi raqam tugmasi bilan. Bitta xabarda bitta tugmalar to'plami bo'ladi: til tugmalari kerak bo'lsa — alohida qisqa xabarda */
async function askVerify(chatId: number, lang: Lang, langButtons = false) {
  await say(chatId, T[lang].verify, { reply_markup: verifyKeyboard(lang) });
  if (langButtons) await say(chatId, LANG_ASK, { reply_markup: { inline_keyboard: [langRow('lawyer')] } });
}

/**
 * Oqimning birinchi xabari, holatga qarab (/advokat, ?start=lawyer va til almashtirilganda): ro'yxatdagiga — kabinet (tasdiqlanmagan bo'lsa,
 * tekshiruv taklifi ham), telefoni mos kelmaganga — «qo'lda ko'rilmoqda», tekshiruvdan o'tmaganga — raqam tugmasi, o'tganga — yo'nalish savoli.
 */
export async function askLawyerArea(chatId: number, who: Who, lang: Lang) {
  const t = T[lang];
  const l = await getLawyer(who.tgId).catch(() => undefined);
  // Yozuv admin qarorini kutyapti: holat aytiladi va raqam tugmasi qoladi — raqam yoki ism xato ketgan bo'lsa, advokat qayta urina oladi
  const underReview = () => say(chatId, `${t.review}\n\n${t.retry}`, { reply_markup: verifyKeyboard(lang) });
  if (l?.status === 'approved') {
    if (l.verified) return say(chatId, t.listed, { reply_markup: cabinetKeyboard(lang) });
    if (l.reg) return underReview();
    // Ism to'liq emas — profil yashirin: «ro'yxatdasiz» deyish noto'g'ri, nega tasdiqlash kerakligi aytiladi
    if (!showable(l)) return say(chatId, t.hidden, { reply_markup: verifyKeyboard(lang) });
    await say(chatId, t.listed, { reply_markup: cabinetKeyboard(lang) });
    return askVerify(chatId, lang);
  }
  if (l?.status === 'pending') {
    if (l.verified) return (await finishPending(chatId, who.tgId, lang)) || say(chatId, t.pending);
    return l.reg ? underReview() : askVerify(chatId, lang);
  }
  if (l?.status === 'rejected' && Date.now() - (l.decidedAt || 0) < REAPPLY_MS) return say(chatId, t.wait);
  if (!who.username) return needUsername(chatId, lang);
  // Reyestr tekshiruvisiz hech kim yo'nalish va hududga o'tmaydi
  if (!l?.reg) return askVerify(chatId, lang, !l);
  // Isbotlanmagan yozuv bilan davom etayotgan ariza: yo'nalish savolidan oldin qayta urinish tugmasi ham taklif qilinadi
  if (!l.verified) await say(chatId, t.retry, { reply_markup: verifyKeyboard(lang) });
  return askArea(chatId, lang);
}

/** Odam advokat ekanini aytdi (/advokat, ?start=lawyer havolasi yoki «Ha, ro'yxatga qo'shing»): toifasi va roziligi yoziladi, keyin oqim boshlanadi */
export async function beginLawyer(chatId: number, who: Who, lang: Lang) {
  await setAccountRole(who.tgId, 'lawyer');
  await markLawyerLead(who.tgId);
  return askLawyerArea(chatId, who, lang);
}

/** Tekshiruvdan oldin admin qarorini kutayotgan reyestr yozuvi (telefon mos kelmagan): shu yozuv bilan karta allaqachon yuborilgan */
const reviewedReg = (l: LawyerDoc | undefined) => (l?.reg?.phoneMatch === false && l.verified !== true ? l.reg.id : undefined);

interface VerifyCtx {
  /** Tekshiruvdan oldin shu yozuv bilan adminlarga karta yuborilgan (reviewedReg) */
  reviewed?: number;
  /** Tekshiruvdan oldingi hujjat (adminlarga karta uchun) va so'ragan odam */
  prev?: LawyerDoc;
  who?: Who;
  run?: Run;
}

/**
 * Tekshiruv natijasiga javob. Avval qisqa natija yuboriladi (pastdagi raqam tugmasi olinadi — qayta urinish mumkin bo'lgan holatdan tashqari),
 * keyingi savol (ichki tugmalar bilan) — alohida xabarda: bitta xabarda faqat bitta tugmalar to'plami bo'la oladi.
 */
async function answerVerify(chatId: number, lang: Lang, r: VerifyOutcome, ctx: VerifyCtx = {}) {
  const t = T[lang];
  // Natija yetib bordi: keyingi xabar yetmay qolsa ham umumiy «javob bera olmadim, qayta yuboring» chiqmaydi (tugma allaqachon olingan)
  const first = async (text: string, extra: Record<string, unknown> = NO_KEYBOARD) => {
    const sent = await say(chatId, text, extra);
    if (ctx.run && sent?.ok) ctx.run.answered = true;
  };
  if (r.kind === 'verified') {
    const { doc } = r;
    if (r.listed) {
      await first(t.verified(esc(doc.reg?.name ?? doc.name)));
      return say(chatId, t.cabinet, { reply_markup: cabinetKeyboard(lang) });
    }
    const full = esc(doc.reg?.fullName ?? doc.name);
    // «Litsenziya faol» faqat reyestr hozir so'ralgan bo'lsa aytiladi; avvaldan tasdiqlanganga — tekshirilmagan narsa aytilmaydi
    await first(r.fresh ? t.found(full, doc.reg?.firm ? esc(doc.reg.firm) : null) : t.already(full));
    // Eski tartibda yo'nalish va hududni tanlab, kutib qolgan advokat — darhol ro'yxatda
    if (doc.status === 'pending' && doc.area && doc.region) {
      if (await finishPending(chatId, doc.tgId, lang)) return;
      // Avval admin qaror chiqargan ariza o'zi qo'shilmaydi: tasdiqlangani haqida adminlarga tugmali karta boradi (bir marta — shu tekshiruvda)
      if (r.fresh) await tellAdmins(doc, false);
      return say(chatId, t.pending);
    }
    return askArea(chatId, lang);
  }
  if (r.kind === 'mismatch') {
    const { doc } = r;
    // Ro'yxatdagi yoki arizasi kutib turgan advokat qayta so'ralmaydi: adminlarga darhol karta boradi.
    // Shu yozuv bilan karta allaqachon yuborilgan bo'lsa (qayta urinish) — ikkinchi karta yo'q
    const toAdmins = r.listed || doc.status === 'pending';
    const again = ctx.reviewed !== undefined && ctx.reviewed === doc.reg?.id;
    // Raqam tugmasi qoladi: raqam yoki ism xato ketgan bo'lsa, advokat qayta urina oladi (bitta xabarda bitta tugmalar to'plami)
    await first(`${t.mismatch(r.masked ? esc(r.masked) : null, toAdmins)}\n\n${t.retry}`, { reply_markup: verifyKeyboard(lang) });
    if (toAdmins) return again ? undefined : tellAdmins(doc, false);
    return askArea(chatId, lang);
  }
  const who = ctx.who;
  if (r.kind === 'taken' && r.proven && who) {
    // Raqami mos kelgan advokat band yozuvga urildi: hozirgi egasi telefon isbotisiz tasdiqlangan bo'lishi mumkin — adminlar tekshiradi
    await first(t.takenTold);
    return warnAdmins(
      `⚠️ <b>Reyestr yozuvi band</b>\n<a href="tg://user?id=${who.tgId}">${esc(who.name)}</a>${who.username ? ` (@${esc(who.username)})` : ''} · ID ${who.tgId} raqamini yubordi: u reyestrdagi «${esc(r.proven.fullName)}» yozuvining raqamiga mos keldi, lekin bu yozuv ID ${r.proven.holder} hisobida tasdiqlangan.\n\nTekshiring: /advokat ${r.proven.holder}. O'sha hisob telefon isbotisiz (admin tasdig'i bilan) o'tgan va xato bo'lsa — uni ro'yxatdan chiqaring, keyin bu advokatga raqamini qayta yuborishini ayting.`,
    );
  }
  if (r.kind === 'unlicensed' && r.listed && ctx.prev) {
    // Ro'yxatdagi advokatning litsenziyasi reyestrda faol emas: «faqat faol litsenziyalilar qo'shiladi» deb, ro'yxatda qoldirib bo'lmaydi
    await first(t.unlicensedListed);
    return warnAdmins(`⚠️ <b>Litsenziya faol emas</b> — ro'yxatdagi advokat raqamini yubordi: reyestrda shu raqam «${esc(r.fullName ?? '—')}» yozuvida, litsenziyasi faol emas. Tekshirib, kerak bo'lsa ro'yxatdan chiqaring.\n\n${lawyerAdminText(ctx.prev)}`, { reply_markup: lawyerKeyboard(ctx.prev) });
  }
  const text =
    r.kind === 'ask_name' ? t.askName
    : r.kind === 'not_found' ? t.notFound
    : r.kind === 'many' ? t.many(r.count)
    : r.kind === 'unlicensed' ? t.unlicensed
    : r.kind === 'taken' ? t.taken
    : r.kind === 'limit' ? t.limit
    : r.kind === 'wait' ? t.wait
    : r.kind === 'bad' ? t.bad
    : t.down;
  return first(text);
}

/**
 * Advokat raqam tugmasini bosdi (message.contact). Faqat o'z raqami hisoblanadi: contact.user_id yuboruvchining o'zi bo'lishi kerak —
 * boshqa odamning kontakt kartasi bilan birovning nomidan o'tib bo'lmaydi. true — xabar shu yerda ishlandi.
 */
export async function onLawyerContact(chatId: number, who: Who, lang: Lang, contact: LawyerContact, fromId: number, run?: Run): Promise<boolean> {
  // Faqat advokat oqimidagi odamning kontakti: advokat hujjati bor, o'zini advokat deb belgilagan yoki oqimni boshlagan (keyin boshqa
  // toifani bosgan bo'lsa ham). Fuqaroning kontakti odatdagidek ishlanadi — qoralama ochilmaydi, raqami saqlanmaydi, reyestrga so'rov ketmaydi
  let unread = false;
  const miss = () => ((unread = true), undefined);
  const prev = await getLawyer(who.tgId).catch(miss);
  if (!prev) {
    const acc = (await getAccount(who.tgId).catch(miss)) as { role?: string; lawyerLead?: boolean } | undefined;
    // Kimligini o'qib bo'lmadi (baza javob bermadi): tugmani bosgan advokat umumiy «savolingizni yozing» emas, aniq javob oladi
    if (unread) return (await say(chatId, T[lang].down, NO_KEYBOARD), true);
    if (acc?.role !== 'lawyer' && acc?.lawyerLead !== true) return false;
  }
  // Faqat tugma bilan hozir yuborilgan o'z raqami: boshqaning kartasi ham, uzatilgan (eski raqamli) xabar ham qabul qilinmaydi
  if (!contact.phone_number || contact.user_id !== fromId || contact.forwarded) return (await say(chatId, T[lang].ownNumber, { reply_markup: verifyKeyboard(lang) }), true);
  const phone = contact.phone_number;
  const reviewed = reviewedReg(prev); // tekshiruvdan OLDINGI holat: shu yozuv bilan karta yuborilganmi
  // Reyestr yoki baza xato bersa — «javob bermayapti»: tekshiruvsiz hech kim o'tmaydi
  const r = (await attempt('verify phone', () => verifyByPhone(who.tgId, { name: who.name, username: who.username }, phone))) ?? { kind: 'down' };
  await answerVerify(chatId, lang, r, { reviewed, prev, who, run });
  return true;
}

/**
 * Savol va oddiy gap so'zlari (butun so'z — «Nimatov» familiyasi ilinmaydi): «Ajrashish uchun qanday hujjat kerak», «Алимент қанча»,
 * «Мне нужна помощь» ism emas — so'roq belgisisiz ham yordamchiga boradi. O'zbekcha lotin va kirill, ruscha, inglizcha
 */
const QUESTION_RE =
  /(?:^|[\s'’])(?:qanday|qancha|qachon|qayerda|qayerga|qayerdan|nima|nimaga|nimani|nega|kerak|mumkin|qilish|emas|emasman|meni|menga|mening|қандай|қанча|қачон|қаерда|нима|нимага|нега|керак|мумкин|қилиш|эмас|мени|менга|менинг|как|какой|какая|какие|что|сколько|когда|где|почему|можно|нужно|нужна|нужен|не|нет|мне|меня|how|what|when|where|why|can|need|not|was|my)(?=$|[\s.,])/iu;
/** Matn ismga o'xshaydimi: 1–6 so'z, faqat harflar (apostrof, nuqta, chiziqcha bilan), savolga o'xshamaydi. Qolgani yordamchiga o'tadi */
const looksLikeName = (s: string) => s.length <= 80 && /^\p{L}[\p{L}\p{M} '’‘`.-]*$/u.test(s) && s.split(/\s+/).length <= 6 && !QUESTION_RE.test(s);

/** F.I.Sh. kutilayotgan advokatning oddiy matni. false — bu matn tekshiruvga tegishli emas (buyruq, kutilmayapti yoki savolga o'xshaydi). */
export async function onLawyerText(chatId: number, who: Who, lang: Lang, text: string, run?: Run): Promise<boolean> {
  // Vergul va qator uzilishi ism ichida uchraydi («Karimov Aziz, Anvar o'g'li»): ular probel deb olinadi
  const s = text.replace(/[,\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.trim().startsWith('/') || !looksLikeName(s)) return false;
  if (!(await awaitsName(who.tgId).catch(() => false))) return false;
  // Bitta so'z («Karimov», «rahmat»): urinish sarflanmaydi, to'liq yozish so'raladi
  if (nameTokens(s).length < 2) return (await say(chatId, T[lang].fullName), true);
  const prev = await getLawyer(who.tgId).catch(() => undefined);
  const reviewed = reviewedReg(prev);
  const r = (await attempt('verify name', () => verifyByName(who.tgId, s))) ?? { kind: 'down' };
  await answerVerify(chatId, lang, r, { reviewed, prev, who, run });
  return true;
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
    if (st === 'ok') await say(chatId, t.region, { reply_markup: { inline_keyboard: rows2(LAW_REGIONS.map((r, i) => ({ text: regionName(r, lang), callback_data: `lr:${i}` }))) } });
    else if (st === 'verify') await askVerify(chatId, lang);
    else if (st === 'bad') await say(chatId, t.again);
    // Ro'yxatda, kutmoqda yoki rad etilgan: eski tugma /advokat bilan bir xil javob beradi (yashirin profilga «ro'yxatdasiz» deyilmaydi)
    else await askLawyerArea(chatId, who, lang);
    return true;
  }
  const region = /^lr:(\d{1,2})$/.exec(cb.data || '');
  if (region) {
    const r = await joinLawyer(who.tgId, Number(region[1]));
    if (!r) return (await say(chatId, t.again), true);
    const l = r.doc;
    // Reyestr tasdiqlagan advokat darhol ro'yxatda: tasdiq kutilmaydi, kabinet shu xabardagi tugma bilan ochiladi
    if (r.notify && r.auto) return (await joined(chatId, lang, r), true);
    // Adminlarga faqat holat shu bosishda o'zgarganda xabar boradi (tugmani qayta bosish — yo'q)
    if (r.notify) await tellAdmins(l, false);
    // Eski tugma (ro'yxatda yoki rad etilgan) va eski tartibdan qolgan tekshiruvsiz ariza: nima qilish kerakligini /advokat dagi kabi aytadi
    if (l.status !== 'pending' || !l.reg) return (await askLawyerArea(chatId, who, lang), true);
    const review = l.verified !== true;
    await say(chatId, review ? (r.notify ? t.reviewSent : t.review) : r.notify ? t.sent : t.pending);
    return true;
  }
  const law = /^law:(ok|no|off|re|vf|un):(\d{3,15})(?::([0-9a-z]{1,11}))?$/.exec(cb.data || '');
  if (!law) return false;
  if (!isAdmin) return true;
  const r = await decideLawyer(Number(law[2]), law[1] as LawyerAction, law[3] ? parseInt(law[3], 36) : undefined);
  if (!r) return (await say(chatId, 'Ariza topilmadi.'), true);
  if (r.stale) return (await say(chatId, "Bu eski tugma: shundan beri ariza yoki reyestr yozuvi o'zgargan. Yangi xabardagi tugmani bosing yoki /admin → Advokatlar."), true);
  if (r.taken) return (await say(chatId, "Tasdiqlanmadi: bu reyestr yozuvi boshqa Telegram hisobida allaqachon tasdiqlangan (bitta yozuv — bitta hisob). Arizani rad eting yoki ro'yxatdan chiqaring."), true);
  const l = r.doc;
  // Reyestrsiz kutayotgan ariza ham, hech qachon ro'yxatda bo'lmagan rad etilgan odam ham tugma bilan qo'shilmaydi
  if (!r.changed && !l.reg && ((law[1] === 'ok' && l.status === 'pending') || (law[1] === 're' && l.status === 'rejected'))) await say(chatId, "Reyestr tekshiruvisiz ariza tasdiqlanmaydi: advokat botda raqamini yuborib tekshiruvdan o'tsin.");
  if (l.status === 'draft') return (await say(chatId, "Advokat arizani qayta to'ldiryapti. Yuborgach, yangi xabar keladi."), true);
  if (cb.message) await tg('editMessageText', { chat_id: chatId, message_id: cb.message.message_id, text: lawyerAdminText(l), parse_mode: 'HTML', reply_markup: lawyerKeyboard(l) }).catch(() => {});
  // Advokatga faqat holat haqiqatan o'zgarganda yoziladi (tugma ikki marta bosilsa — bitta xabar)
  if (!r.changed) return true;
  // Xabar advokatning o'zi tanlagan tilda boradi (tugmani bosgan adminning tilida emas)
  const ll = await langFor(l.tgId);
  // Admin ro'yxatdagi advokatni reyestr bo'yicha tasdiqladi: ismi endi reyestrdagidek
  if (law[1] === 'vf') await say(l.tgId, T[ll].verified(esc(l.reg?.name ?? l.name)), { reply_markup: cabinetKeyboard(ll) }).catch(() => {});
  // Yozuv bekor qilindi, ro'yxatdagi o'rni qoldi: advokat raqamini qayta yuborib tekshiruvdan o'ta oladi
  else if (law[1] === 'un') await say(l.tgId, T[ll].regDropped, { reply_markup: verifyKeyboard(ll) }).catch(() => {});
  // Tasdiqlangan advokat kabinetni shu xabardagi tugma bilan ochadi
  // Ism to'liq emas va reyestrdan o'tmagan: profil yashirin, so'rov kelmaydi — «so'rovlar keladi» deyilmaydi, tasdiqlash so'raladi
  else if ((law[1] === 'ok' || law[1] === 're') && !showable(l)) await say(l.tgId, T[ll].hidden, { reply_markup: verifyKeyboard(ll) }).catch(() => {});
  else if (law[1] === 'ok' || law[1] === 're') await say(l.tgId, await listedText(l.tgId, ll, r.gifted), { reply_markup: cabinetKeyboard(ll) }).catch(() => {});
  // Ro'yxatdan chiqarilganda sovg'a PRO oyi ham to'xtagan bo'lsa (decideLawyer: giftRevoked), advokat buni shu xabardan biladi
  else await say(l.tgId, law[1] === 'no' ? T[ll].rejected : T[ll].delisted(r.giftRevoked === true)).catch(() => {});
  return true;
}

// ---------- ro'yxatdagi, tekshirilmagan advokatlarga xabar ----------

export interface NoticeReport {
  total: number;
  hidden: number;
  sent: number;
  failed: number;
  /** Avval xabar yuborilgan — bu safar yozilmadi */
  skipped: number;
}

/**
 * Eski tartibda qo'shilgan advokatlardan reyestr tasdig'ini so'rash (scripts/lawyers-verify-notice.mjs). send: false — faqat sanaydi.
 * Telegram cheklovidan oshmaslik uchun bittadan, oraliq bilan yuboriladi; bitta chatdagi xato qolganlarini to'xtatmaydi.
 */
export async function notifyUnverified(opts: { send: boolean; again?: boolean }): Promise<NoticeReport> {
  const list = await unverifiedLawyers();
  const report: NoticeReport = { total: list.length, hidden: 0, sent: 0, failed: 0, skipped: 0 };
  for (const l of list) {
    const hidden = !showable(l);
    if (hidden) report.hidden++;
    // Skript ikkinchi marta ishga tushirilsa, xabar olgan advokatga qayta yozilmaydi (`again` — ataylab qayta yuborish)
    if (l.noticeAt && !opts.again) {
      report.skipped++;
      continue;
    }
    if (!opts.send) continue;
    const lang = (await langFor(l.tgId).catch(() => undefined)) ?? 'uz';
    const res = await say(l.tgId, T[lang].notice(hidden), { reply_markup: verifyKeyboard(lang) }).catch(() => ({ ok: false }));
    if (res?.ok) {
      report.sent++;
      await markNoticed(l.tgId).catch((e) => console.error('lawyer notice mark', String(e).slice(0, 120)));
    } else report.failed++;
    await sleep(70);
  }
  return report;
}

// ---------- advokat kabineti ----------

/** /kabinet: ro'yxatdagi advokatga kabinet tugmasi; arizasi ko'rilayotgan yoki advokat bo'lmagan odamga — nima qilish kerakligi */
export async function showCabinet(chatId: number, tgId: number, lang: Lang) {
  const st = await lawyerStatus(tgId).catch(() => undefined);
  if (st === 'approved') {
    await say(chatId, T[lang].cabinet, { reply_markup: cabinetKeyboard(lang) });
    // Yashirin profil (ism to'liq emas, tekshiruvdan o'tmagan) so'rov olmaydi: kabinet bilan birga nima qilish kerakligi ham aytiladi
    const mine = await getLawyer(tgId).catch(() => undefined);
    if (mine && !mine.reg && !showable(mine)) await say(chatId, T[lang].hidden, { reply_markup: verifyKeyboard(lang) });
    return;
  }
  if (st === 'pending') {
    if (await finishPending(chatId, tgId, lang)) return;
    // Eski tartibdan qolgan, reyestr tekshiruvisiz ariza: uni hech kim ko'rib chiqmaydi — avval tekshiruv
    const l = await getLawyer(tgId).catch(() => undefined);
    return l && !l.reg ? askVerify(chatId, lang) : say(chatId, T[lang].cabinetPending);
  }
  return say(chatId, T[lang].cabinetJoin);
}

/** Testlar uchun: hamma matn uch tilda borligini tekshirish */
export const LAWYER_TEXTS = T;
