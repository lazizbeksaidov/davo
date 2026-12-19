// Advokatni Adliya vazirligining ochiq reyestri (./registry.ts) bo'yicha tekshirish. Nomlar ./lawyers.ts dan ham eksport qilinadi.
// Kuchli dalil — telefon: Telegram hisobining raqami reyestrdagi raqam bilan bir xil va shu raqam faqat bitta yozuvda. Ism va litsenziya
// raqami ochiq ma'lumot, ularni har kim yoza oladi — shuning uchun ism bo'yicha topilgan advokat avtomatik tasdiqlanmaydi, admin qaror qiladi.
// Ma'lumot kam saqlanadi: Telegram raqami faqat tekshiruv tugamaguncha turadi, reyestrdagi raqam umuman saqlanmaydi.
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { REAPPLY_MS, publicName, regHolder, settled, type LawyerDoc, type LawyerReg, type VerifyOutcome } from './lawyers.js';
import { findByName, findByPhone, maskPhone, nameTokens, nationalNumber, prettyFullName, prettyName, type RegRecord } from './registry.js';
import { DB_DEADLINE, dbHealthy, getDb, toshkentDay } from './store.js';

/** Bir advokat bir kunda (Toshkent vaqti) shuncha marta tekshirilishi mumkin: reyestrga so'rovlar va ism tanlab ko'rish cheklanadi */
export const VERIFY_DAILY = 6;
/** Reyestr javob bermagan urinish hisobdan chiqariladi (uzilish advokatning urinishlarini yemasin) — kuniga shuncha marta: reyestrga cheksiz so'rov ketmasin */
export const DOWN_REFUNDS = 12;
/** Telefon reyestrda topilmagach, F.I.Sh. shuncha vaqt kutiladi */
const NAME_WAIT_MS = 15 * 60_000;
/** Telefon mos kelmagan, lekin ariza yuborilmay qolgan (qoralama): Telegram raqami shuncha vaqtdan keyin o'chiriladi */
const DRAFT_PHONE_MS = 7 * 86_400_000;
/** Tashlab ketilgan tekshiruvlar shuncha vaqtda bir marta tozalanadi (shu server ichida) */
const SWEEP_EVERY_MS = 10 * 60_000;
const USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;

type Who = { name: string; username: string | null };

/** Telegram raqami saqlanadigan ko'rinish: O'zbekiston raqami — 9 xonali, chet el raqami — faqat raqamlari (eng ko'pi 15 ta) */
const storedPhone = (raw: string): string => nationalNumber(raw) ?? raw.replace(/\D/g, '').slice(0, 15);

/** Hujjat yo'q bo'lsa — yangi qoralama uchun asos (holat, yo'nalish va hudud keyin tanlanadi) */
function draftOf(tgId: number, cur: LawyerDoc | undefined, who?: Who): LawyerDoc {
  if (cur?.status) return cur;
  return { ...(cur ?? {}), tgId, name: publicName(who?.name), status: 'draft', createdAt: Date.now() } as LawyerDoc;
}

/** Telefon mos kelmay admin qarorini kutayotgan yozuv: uning Telegram raqami admin kartasi uchun kerak */
const awaitsAdmin = (l: LawyerDoc) => l.reg?.phoneMatch === false && l.verified !== true;

/**
 * F.I.Sh. kutish tugadi (yakuniy javob yoki muddati o'tdi): kutish belgisi o'chadi, Telegram raqami ham — admin qarorini kutayotgan
 * yozuv bo'lmasa. Raqam tekshiruv tugamaguncha turadi, undan keyin emas.
 */
function withoutNameWait(l: LawyerDoc): LawyerDoc {
  const next = awaitsAdmin(l) ? { ...l } : settled(l);
  delete next.nameUntil;
  delete next.phoneShared;
  return next;
}
const nameWaitOpen = (l: LawyerDoc | undefined) => typeof l?.nameUntil === 'number' && l.nameUntil > Date.now();
const nameWaitExpired = (l: LawyerDoc | undefined) => typeof l?.nameUntil === 'number' && l.nameUntil <= Date.now();

/** Yakuniy javobdan keyin F.I.Sh. endi kutilmaydi: oddiy matnlar yana yordamchiga boradi */
async function endNameWait(d: Firestore, ref: DocumentReference): Promise<void> {
  await d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    if (cur && (cur.nameUntil !== undefined || (cur.phone !== undefined && !awaitsAdmin(cur)))) tx.set(ref, withoutNameWait(cur));
  });
}

/** Urinish hisoblanadi. false — bugungi urinishlar tugagan. Hujjat bo'lmasa qoralama yaratiladi (hisob shu hujjatda turadi). */
async function countTry(d: Firestore, ref: DocumentReference, tgId: number, who?: Who): Promise<boolean> {
  const today = toshkentDay();
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    const sameDay = cur?.tryDay === today;
    const used = sameDay ? cur.tryCount || 0 : 0;
    if (used >= VERIFY_DAILY) {
      if (cur && nameWaitExpired(cur)) tx.set(ref, withoutNameWait(cur));
      return false;
    }
    // Muddati o'tgan F.I.Sh. kutish shu yerda tozalanadi: tashlab ketilgan tekshiruvning raqami qolib ketmaydi
    const base = draftOf(tgId, cur && nameWaitExpired(cur) ? withoutNameWait(cur) : cur, who);
    const username = who?.username && USERNAME_RE.test(who.username) && !base.username ? { username: who.username } : {};
    tx.set(ref, { ...base, ...username, tryDay: today, tryCount: used + 1, ...(sameDay ? {} : { downCount: 0 }) });
    return true;
  });
}

/**
 * Reyestr javob bermadi — tekshiruv bo'lmagan: urinish hisobdan chiqariladi. Aks holda uzilish paytida olti marta bosgan advokat
 * reyestr tiklangach ham ertagacha tekshiruvdan o'ta olmasdi. Kuniga DOWN_REFUNDS martagacha; xato chiqarmaydi.
 */
async function refundTry(d: Firestore, ref: DocumentReference): Promise<void> {
  const today = toshkentDay();
  await d
    .runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
      if (!cur || cur.tryDay !== today || !cur.tryCount || (cur.downCount || 0) >= DOWN_REFUNDS) return;
      tx.set(ref, { ...cur, tryCount: cur.tryCount - 1, downCount: (cur.downCount || 0) + 1 });
    })
    .catch((e) => console.error('lawyer refund', String(e).slice(0, 120)));
}

const toReg = (r: RegRecord, phoneMatch: boolean, sameNumber = false): LawyerReg => ({
  id: r.id,
  name: prettyName(r),
  fullName: prettyFullName(r),
  licNumber: r.licNumber,
  since: r.since,
  licType: r.licType,
  firm: r.firm,
  region: r.region,
  district: r.district,
  phoneMatch,
  ...(sameNumber && !phoneMatch ? { sameNumber: true } : {}),
  at: Date.now(),
});

interface SaveOpts {
  who?: Who;
  /** Reyestrdagi raqam advokatga ko'rsatilmaydi (u o'zinikidir yoki bir nechta advokatda) */
  shared?: boolean;
  /** Yozuv F.I.Sh. bo'yicha topildi: saqlash paytida ham F.I.Sh. kutish ochiq bo'lishi shart */
  byName?: boolean;
  /** Telegram raqami yozuvdagi raqamlardan biri, lekin yagonaligi isbotlanmagan: admin kartasida aytiladi */
  sameNumber?: boolean;
}

/**
 * Reyestr yozuvini saqlaydi. phoneMatch: true — advokat tasdiqlandi: ism reyestrdan, Telegram raqami o'chiriladi.
 * false — telefon bilan isbotlanmagan: yozuv saqlanadi, raqam admin qaroriga qadar qoladi, `verified` o'zgarmaydi. Yozuv yangi bo'lsa
 * (avval boshqasi edi yoki umuman yo'q edi), ariza belgisi (`submittedAt`) yangilanadi: adminlarning chatida qolgan eski tugmalar
 * (ogohlantirishsiz «Tasdiqlash», «Baribir tasdiqlash») endi bu yozuvni tasdiqlay olmaydi. Bunday natija ikki urinish hisoblanadi —
 * boshqalarning ismini yozib adminlarni kartalar bilan ko'mib bo'lmasin. Holat, yo'nalish va hududga tegilmaydi.
 */
async function saveReg(d: Firestore, tgId: number, rec: RegRecord, phoneMatch: boolean, o: SaveOpts = {}): Promise<VerifyOutcome> {
  const holder = await regHolder(d, tgId, rec.id);
  // Raqami mos kelgan (haqiqiy) egasi band yozuvga urildi: demak hozirgi egasi telefon isbotisiz tasdiqlangan — buni adminlar bilishi kerak
  if (holder !== undefined) return { kind: 'taken', ...(phoneMatch ? { proven: { holder, fullName: prettyFullName(rec) } } : {}) };
  const ref = d.doc(`lawyers/${tgId}`);
  return d.runTransaction(async (tx) => {
    const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
    // Reyestr javobi kutilgan paytda admin qaror chiqarib ulgurgan bo'lishi mumkin. Tasdiqlangan hujjatning yozuvi almashtirilmaydi
    // (admin ko'rmagan yozuv «tasdiqlangan» bo'lib qolmasin); admin qarori F.I.Sh. kutishni ham tugatadi — tugagan kutish yozuv qo'shmaydi
    if (cur?.verified === true) return { kind: 'verified', doc: cur, listed: cur.status === 'approved' };
    if (o.byName && !nameWaitOpen(cur)) return { kind: 'bad' };
    const base = draftOf(tgId, cur, o.who);
    const reg = toReg(rec, phoneMatch, o.sameNumber);
    const now = Date.now();
    let next: LawyerDoc;
    if (phoneMatch) {
      const username = o.who?.username && USERNAME_RE.test(o.who.username) ? { username: o.who.username } : {};
      next = { ...settled(base), ...username, reg, verified: true, verifiedAt: now, name: reg.name };
    } else {
      const same = cur?.reg?.id === rec.id && awaitsAdmin(cur);
      next = { ...base, reg };
      delete next.nameUntil;
      delete next.phoneShared;
      // Qoralamani adminlar ko'rmaydi: ariza yuborilmay qolsa, Telegram raqami cheksiz turmaydi
      if (next.status === 'draft') next.phoneUntil = now + DRAFT_PHONE_MS;
      else delete next.phoneUntil;
      if (!same && next.status !== 'draft') next.submittedAt = now;
      if (!same && next.tryDay === toshkentDay()) next.tryCount = (next.tryCount || 0) + 1;
    }
    tx.set(ref, next);
    const listed = next.status === 'approved';
    if (phoneMatch) return { kind: 'verified', doc: next, listed, fresh: true };
    return { kind: 'mismatch', doc: next, listed, masked: !o.shared && rec.phones[0] ? maskPhone(rec.phones[0]) || null : null };
  });
}

/**
 * Advokat o'z Telegram raqamini yubordi (kontakt tugmasi; `user_id` yuboruvchinikiga tengligini bot tekshiradi): reyestrdan shu raqam qidiriladi.
 * Reyestr javob bermasa — `down`: tekshiruvsiz hech kim qo'shilmaydi.
 */
export async function verifyByPhone(tgId: number, who: Who, phone: string): Promise<VerifyOutcome> {
  const d = await getDb();
  if (!d) return { kind: 'down' };
  const ref = d.doc(`lawyers/${tgId}`);
  const cur = (await ref.get()).data() as LawyerDoc | undefined;
  if (!cur && !USERNAME_RE.test(who.username ?? '')) return { kind: 'bad' };
  if (cur?.status === 'rejected' && Date.now() - (cur.decidedAt || 0) < REAPPLY_MS) return { kind: 'wait' };
  if (cur?.verified === true) return { kind: 'verified', doc: cur, listed: cur.status === 'approved' };
  sweepSometimes();
  if (!(await countTry(d, ref, tgId, who))) return { kind: 'limit' };
  const found = await findByPhone(phone);
  if (!found.ok) return (await refundTry(d, ref), { kind: 'down' });
  // Raqam aynan bitta yozuvda va qidiruv natijasi to'liq: bu o'sha advokat
  if (found.value.length === 1 && !found.partial) {
    const [rec] = found.value;
    if (rec.licensed) return saveReg(d, tgId, rec, true, { who });
    return { kind: 'unlicensed', ...(cur?.status === 'approved' ? { listed: true, fullName: prettyFullName(rec) } : {}) };
  }
  // Raqam reyestrda yo'q, bir nechta advokatda (tuzilmaning umumiy raqami) yoki natija to'liq emas: ism so'raladi, raqam shu tekshiruv
  // uchun saqlanadi. Umumiy raqam shaxsni isbotlamaydi (kotib ham, hamkasb ham egasi bo'lishi mumkin) — buni eslab qolamiz
  const shared = found.value.length > 1 || found.partial === true;
  return d.runTransaction(async (tx): Promise<VerifyOutcome> => {
    const now = (await tx.get(ref)).data() as LawyerDoc | undefined;
    // Reyestr javobi kutilgan paytda admin tasdiqlab ulgurgan: tasdiqlangan hujjatda F.I.Sh. kutish ochilmaydi, raqam ham saqlanmaydi
    if (now?.verified === true) return { kind: 'verified', doc: now, listed: now.status === 'approved' };
    const next: LawyerDoc = { ...draftOf(tgId, now, who), phone: storedPhone(phone), nameUntil: Date.now() + NAME_WAIT_MS, phoneShared: true };
    if (!shared) delete next.phoneShared;
    tx.set(ref, next);
    return { kind: 'ask_name' };
  });
}

/** Telefon topilmagan advokat F.I.Sh.ini yozdi: reyestrdan ism bo'yicha qidiriladi */
export async function verifyByName(tgId: number, text: string): Promise<VerifyOutcome> {
  const d = await getDb();
  if (!d) return { kind: 'down' };
  const ref = d.doc(`lawyers/${tgId}`);
  const cur = (await ref.get()).data() as LawyerDoc | undefined;
  if (!cur || !nameWaitOpen(cur)) return { kind: 'bad' };
  if (nameTokens(text).length < 2) return { kind: 'bad' };
  // Yakuniy javoblarda F.I.Sh. kutish va raqam o'chiriladi. «Topilmadi» ham yakuniy: aks holda keyingi oddiy gap (savol) ham ism deb
  // olinib, urinishni yeyaverardi — qayta urinish uchun /advokat. Faqat «adashlar ko'p» da kutish qoladi: ota ismi bilan qayta yoziladi
  const end = async (r: VerifyOutcome): Promise<VerifyOutcome> => (await endNameWait(d, ref), r);
  if (!(await countTry(d, ref, tgId))) return end({ kind: 'limit' });
  const found = await findByName(text);
  if (!found.ok) return (await refundTry(d, ref), end({ kind: 'down' }));
  if (!found.value.length) return end({ kind: 'not_found' });
  const licensed = found.value.filter((r) => r.licensed);
  if (!licensed.length) return end({ kind: 'unlicensed' });
  // Ism bo'yicha topilganlardan birida Telegram raqami yozilgan. Telefon qidiruvi bu raqamni yagona deb topmagan edi (topganida ism
  // so'ralmasdi): u bir nechta advokatda yoki reyestrda qidiruv topa olmaydigan yozuvda — yagonaligi isbotlanmagan. Shuning uchun bu ham
  // avtomatik tasdiq emas: admin qaror qiladi, kartada raqam mos kelgani aytiladi, reyestrdagi raqam esa advokatga ko'rsatilmaydi
  const same = cur.phone ? licensed.find((r) => r.phones.includes(cur.phone!)) : undefined;
  const r = same
    ? await saveReg(d, tgId, same, false, { byName: true, shared: true, sameNumber: true })
    : licensed.length > 1
      ? ({ kind: 'many', count: licensed.length } as const)
      : await saveReg(d, tgId, licensed[0], false, { byName: true });
  return r.kind === 'taken' || r.kind === 'bad' ? end(r) : r;
}

/**
 * Tashlab ketilgan tekshiruvlarning Telegram raqamini o'chiradi: muddati o'tgan F.I.Sh. kutish (odam botga qaytmasa ham) va telefon
 * mos kelmay, arizasi yuborilmay qolgan qoralama. Har biri bitta maydon bo'yicha so'rov — murakkab indeks kerak emas. Xato chiqarmaydi.
 */
export async function sweepStalePhones(limit = 20): Promise<number> {
  try {
    const d = await getDb();
    if (!d) return 0;
    const now = Date.now();
    const col = d.collection('lawyers');
    const [waits, drafts] = await Promise.all([col.where('nameUntil', '<', now).limit(limit).get(), col.where('phoneUntil', '<', now).limit(limit).get()]);
    let cleaned = 0;
    for (const id of new Set([...waits.docs, ...drafts.docs].map((x) => (x.data() as LawyerDoc).tgId))) {
      const ref = d.doc(`lawyers/${id}`);
      await d.runTransaction(async (tx) => {
        const cur = (await tx.get(ref)).data() as LawyerDoc | undefined;
        if (!cur) return;
        let next = nameWaitExpired(cur) ? withoutNameWait(cur) : cur;
        if (typeof next.phoneUntil === 'number' && next.phoneUntil <= Date.now()) {
          next = { ...next };
          delete next.phone;
          delete next.phoneUntil;
        }
        if (next === cur) return;
        tx.set(ref, next);
        cleaned++;
      });
    }
    return cleaned;
  } catch (e) {
    console.error('lawyer sweep', String(e).slice(0, 160));
    return 0;
  }
}

let lastSweep = 0;
/** Tozalash javobni kutdirmaydi va tez-tez takrorlanmaydi: har SWEEP_EVERY_MS da bir marta, orqa fonda */
function sweepSometimes(): void {
  const now = Date.now();
  if (now - lastSweep < SWEEP_EVERY_MS && now >= lastSweep) return;
  lastSweep = now;
  void sweepStalePhones();
}

/**
 * Shu odamdan hozir F.I.Sh. kutilyaptimi (bot har bir oddiy matnni shunga qarab yo'naltiradi): bitta hujjat o'qiladi. Xato chiqarmaydi.
 * Baza ishlamayotgan yoki sekin bo'lsa kutilmaydi — bu o'qish har bir oddiy savol oldida turadi, savol esa ushlanib qolmasligi kerak.
 */
export async function awaitsName(tgId: number): Promise<boolean> {
  if (!dbHealthy()) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const d = await getDb();
    if (!d) return false;
    const ref = d.doc(`lawyers/${tgId}`);
    const read = ref.get().then((snap) => ({ l: snap.data() as LawyerDoc | undefined }));
    // Kechikkan o'qish xatosi javobdan keyin «ushlanmagan xato» bo'lib chiqmasin
    read.catch(() => {});
    const got = await Promise.race([read, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), DB_DEADLINE.counter)))]);
    if (!got) return false;
    const { l } = got;
    // Muddati o'tgan kutish: raqam shu yerda o'chiriladi. Yozuv kutilmaydi — baza yozuvni ushlab qolsa ham matn yordamchiga o'tadi
    if (nameWaitExpired(l)) void endNameWait(d, ref).catch(() => {});
    // Boshqalarning tashlab ketgan tekshiruvlari ham shu yerdan vaqti-vaqti bilan tozalanadi (ular botga qaytmasligi mumkin)
    sweepSometimes();
    return nameWaitOpen(l);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
