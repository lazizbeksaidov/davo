// Advokatlar ro'yxati va navbati, taklif, to'lov, qulf mantiqi va niqoblar — haqiqiy modullar, xotiradagi baza bilan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import type { LawyerDoc } from '../src/server/lawyers';
import type { LeadWant } from '../src/server/leads';

const h = vi.hoisted(() => ({ db: null as any }));
vi.mock('../src/server/store.js', () => ({ getDb: async () => h.db, toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10) }));
vi.mock('../src/server/telegram.js', () => ({ BOT_USERNAME: 'mydavo_bot' }));

const L = await import('../src/server/lawyers');
const Q = await import('../src/server/leads');
const R = await import('../src/server/referral');
const B = await import('../src/server/billing');
const V = await import('../src/server/voice-quota');
const { executeTool, PRO_ONLY, LAWYER_SAY } = await import('../src/agent/tools');
const { LAW_REGIONS, lawyerAreaOf, regionKey } = await import('../src/domain/lawyers');
const { bySpeaker } = await import('../src/server/labs');

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 19, 6);
const doc = (path: string) => h.db.docs.get(path);

beforeEach(() => {
  h.db = fakeDb();
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  delete process.env.ADMIN_TG_ID;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("advokatlar ro'yxati", () => {
  /** Reyestr bo'yicha tasdiqlangan qoralama (tekshiruvning o'zi — tests/lawyers-verify.test.ts): ism reyestrdan */
  const verify = (id: number, name = 'Aziz Karimov') =>
    h.db.doc(`lawyers/${id}`).set({ tgId: id, name, status: 'draft', createdAt: T0, verified: true, verifiedAt: T0, reg: { id: 9000 + id, name, fullName: name, licNumber: '', since: null, licType: null, firm: null, region: null, district: null, phoneMatch: true, at: T0 } });
  const apply = async (id = 7) => {
    await verify(id);
    expect(await L.startLawyer(id, 'Aziz <b>Karimov</b>', 'aziz_adv', 'mehnat')).toBe('ok');
    return (await L.submitLawyer(id, 0))!;
  };

  it("ariza: noto'g'ri ma'lumot rad etiladi, tekshiruvsiz ariza yo'q, ism reyestrdan, adminga bir marta xabar", async () => {
    expect(await L.startLawyer(7, 'A', 'aziz_adv', 'kosmos')).toBe('bad');
    expect(await L.startLawyer(7, 'A', 'a b', 'mehnat')).toBe('bad');
    expect(await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'mehnat')).toBe('verify'); // reyestr tekshiruvisiz — yo'q
    const first = await apply();
    expect(first).toMatchObject({ notify: true, doc: { status: 'pending', name: 'Aziz Karimov', region: 'Toshkent shahri' } });
    expect(await L.submitLawyer(7, 3)).toMatchObject({ notify: false, doc: { status: 'pending', region: 'Toshkent shahri' } }); // qayta bosish — yangi xabar yo'q, ariza o'zgarmaydi
    expect(await L.startLawyer(7, 'Boshqa Ism', 'aziz_adv', 'oila')).toBe('pending');
    expect(doc('lawyers/7')).toMatchObject({ name: 'Aziz Karimov', area: 'mehnat' }); // admin ko'rgan ma'lumot o'zgarmaydi
    expect(await L.listLawyers()).toEqual([]);
  });

  it("tasdiq: 1 oylik PRO bir marta; tasdiqlangan advokat qayta bossa ro'yxatdan tushmaydi", async () => {
    const { doc: l } = await apply();
    expect(await L.decideLawyer(7, 'ok', l.submittedAt)).toMatchObject({ changed: true, gifted: true, doc: { status: 'approved' } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', lawyerGift: true, proUntil: T0 + 30 * 24 * HOUR });
    expect(await L.decideLawyer(7, 'ok', l.submittedAt)).toMatchObject({ changed: false, gifted: false }); // ikkinchi bosish
    expect(await L.startLawyer(7, 'Aziz', 'aziz_adv', 'oila')).toBe('approved');
    expect(await L.submitLawyer(7, 5)).toMatchObject({ notify: false, doc: { status: 'approved' } });
    expect(await L.listLawyers()).toEqual([{ name: 'Aziz Karimov', username: 'aziz_adv', area: 'mehnat', region: 'Toshkent shahri', verified: true }]);
    expect(await L.lawyerStatus(7)).toBe('approved');
  });

  it("rad etilgan ariza bir sutkadan keyin qayta topshiriladi; eski tugma yangi arizaga ta'sir qilmaydi", async () => {
    const { doc: first } = await apply();
    expect(await L.decideLawyer(7, 'no', first.submittedAt)).toMatchObject({ changed: true, gifted: false, doc: { status: 'rejected' } });
    expect(doc('accounts/7')).toBeUndefined();
    expect(await L.startLawyer(7, 'Aziz', 'aziz_adv', 'oila')).toBe('wait');
    expect(await L.submitLawyer(7, 1)).toMatchObject({ notify: false, doc: { status: 'rejected' } });
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.startLawyer(7, 'Yangi Ism', 'aziz_adv', 'oila')).toBe('ok');
    const second = (await L.submitLawyer(7, 1))!;
    expect(second).toMatchObject({ notify: true, doc: { status: 'pending', area: 'oila', name: 'Aziz Karimov' } }); // reyestr ismi o'zgarmaydi
    expect(await L.decideLawyer(7, 'ok', first.submittedAt)).toMatchObject({ stale: true, changed: false }); // eski xabardagi tugma
    expect(doc('lawyers/7').status).toBe('pending');
    expect(await L.decideLawyer(7, 'ok', second.doc.submittedAt)).toMatchObject({ changed: true, gifted: true });
  });

  it("qo'shilish: birinchi marta topshirgan advokat darhol ro'yxatda va PRO oladi; admin chiqargani o'zi qaytib qo'shila olmaydi", async () => {
    expect(await L.joinLawyer(7, 0)).toBeNull(); // yo'nalish tanlanmagan
    await verify(7);
    expect(await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'mehnat')).toBe('ok');
    const first = (await L.joinLawyer(7, 0))!;
    expect(first).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', region: 'Toshkent shahri' } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', lawyerGift: true, proUntil: T0 + 30 * 24 * HOUR });
    expect(await L.listLawyers()).toEqual([{ name: 'Aziz Karimov', username: 'aziz_adv', area: 'mehnat', region: 'Toshkent shahri', verified: true }]);
    expect(await L.joinLawyer(7, 3)).toMatchObject({ notify: false, auto: false, gifted: false, doc: { status: 'approved', region: 'Toshkent shahri' } }); // qayta bosish
    // Admin ro'yxatdan chiqardi: sovg'a PRO qaytarib olinadi; sutkadan keyin qayta topshirsa ham o'zi qo'shilmaydi — ariza tekshiruvda qoladi
    expect(await L.decideLawyer(7, 'off', first.doc.submittedAt)).toMatchObject({ changed: true, gifted: false, doc: { status: 'rejected' } });
    expect(doc('accounts/7')).toMatchObject({ proUntil: T0, lawyerGiftRevoked: true });
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'oila')).toBe('ok');
    const second = (await L.joinLawyer(7, 1))!;
    expect(second).toMatchObject({ notify: true, auto: false, gifted: false, doc: { status: 'pending', area: 'oila' } });
    expect(await L.finishPendingJoin(7)).toBeNull(); // qaytib kelsa ham o'zi qo'shilmaydi
    expect(await L.listLawyers()).toEqual([]);
    expect(await L.decideLawyer(7, 'ok', second.doc.submittedAt)).toMatchObject({ changed: true, gifted: false, doc: { status: 'approved' } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', proUntil: T0 + 25 * HOUR + 30 * 24 * HOUR, lawyerGiftRevoked: false }); // olingan oy qaytdi; sovg'a ikkinchi marta e'lon qilinmaydi (gifted: false)
  });

  it("qo'shilish: tugma ikki marta bosilsa ham bitta tasdiq, bitta sovg'a va adminlarga bitta xabar", async () => {
    await verify(7);
    await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'mehnat');
    const both = await Promise.all([L.joinLawyer(7, 0), L.joinLawyer(7, 0)]);
    // Ulgurmagan bosish ham haqiqiy holatni ko'radi (approved), lekin u uchun adminlarga ikkinchi xabar ketmaydi
    expect(both.map((r) => [r!.doc.status, r!.notify, r!.auto, r!.gifted]).sort()).toEqual([['approved', false, false, false], ['approved', true, true, true]]);
    expect(doc('accounts/7').proUntil).toBe(T0 + 30 * 24 * HOUR);
  });

  it("kutib qolgan ariza: reyestr bo'yicha tasdiqlangan bo'lsa tugma qayta bosilganda yoki advokat qaytib kelganda o'zi qo'shiladi", async () => {
    const old = { name: 'Eski Advokat', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'pending', createdAt: T0 - HOUR }; // admin hech qachon qaror chiqarmagan ariza
    const reg = (id: number) => ({ verified: true, reg: { id: 9000 + id, name: 'Eski Advokat', fullName: 'Eski Advokat', licNumber: '', since: null, licType: null, firm: null, region: null, district: null, phoneMatch: true, at: T0 } });
    await h.db.doc('lawyers/8').set({ ...old, tgId: 8, ...reg(8) }); // submittedAt ham yo'q
    await h.db.doc('lawyers/9').set({ ...old, tgId: 9, submittedAt: T0 - HOUR, ...reg(9) });
    expect(await L.joinLawyer(8, 3)).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', region: 'Buxoro' } }); // hudud o'zgarmaydi
    expect(await L.finishPendingJoin(9)).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', decidedAt: T0 } });
    expect(doc('accounts/9')).toMatchObject({ plan: 'pro', lawyerGift: true, proUntil: T0 + 30 * 24 * HOUR });
    // Qolgan hamma holatda — null va hech narsa o'zgarmaydi: ro'yxatda, qoralama, rad etilgan, admin qaror chiqargan, tekshirilmagan, yozuv yo'q
    const stay = { 10: { status: 'draft', ...reg(10) }, 11: { status: 'rejected', decidedAt: T0, ...reg(11) }, 12: { decidedAt: T0 - HOUR, ...reg(12) }, 13: {}, 14: { reg: reg(14).reg } };
    for (const [id, extra] of Object.entries(stay)) await h.db.doc(`lawyers/${id}`).set({ ...old, tgId: Number(id), ...extra });
    for (const id of [9, 10, 11, 12, 13, 14, 404]) expect(await L.finishPendingJoin(id), String(id)).toBeNull();
    expect([10, 11, 12, 13, 14].map((id) => doc(`lawyers/${id}`).status)).toEqual(['draft', 'rejected', 'pending', 'pending', 'pending']);
    await h.db.doc('lawyers/15').set({ ...old, tgId: 15, ...reg(15) });
    h.db = { ...h.db, runTransaction: async () => Promise.reject(new Error('quota exceeded')) };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await L.finishPendingJoin(15)).toBeNull(); // baza javob bermadi: xato chiqmaydi, ariza kutishda qoladi
  });

  it("ism oddiy bo'lmasa tozalab olinadi; tasdiqlangan advokat ismi reyestrdan", async () => {
    const plain = ['Aziz Karimov', "Oʻgʻiloy Qo'chqorova", 'G‘ulom O’g’li', 'Каримов А.А.', 'Ёқубов Ғайрат Ҳамидович', 'A.Karimov', 'Sh.Karimov', 'Anna-Maria', 'Dr. Aziz', 'Ali', 'محمد علي', 'Davron Davlatov', 'Əli Məmmədov'];
    for (const name of plain) expect(L.plainName(name), name).toBe(true);
    const odd = ['Al', 'A'.repeat(61), '', 'Aziz 007', '@aziz_adv', 'Aziz_Karimov', 'Aziz ✅', 'Aziz | Advokat', 'Aziz (Toshkent)', '...', 'Aziz\nKarimov', 12345];
    const links = ['aziz.uz', 'ADVOKAT.UZ', 'www.advokat.com', 'Aziz t.me', 'http aziz', 'karimov.law'];
    const claims = ['Davo yuristi', 'ADMIN', 'Tasdiqlangan advokat', 'Verified Lawyer', 'Rasmiy advokat', 'Official', 'Проверенный адвокат', 'Подтверждённый', 'Официальный адвокат', 'Даво админ', 'Расмий адвокат'];
    const tricks = ['Dаvo yurist', 'Ｄａｖｏ', '𝐃𝐚𝐯𝐨 𝐀𝐝𝐯𝐨𝐤𝐚𝐭', 'ᴀᴅᴍɪɴ', 'Αdmin']; // o'xshash harflar: kirill «а», to'liq enli, «qalin», kichik bosh harflar, yunon «Α»
    for (const name of [...odd, ...links, ...claims, ...tricks]) expect(L.plainName(name), String(name)).toBe(false);
    // Ro'yxatga chiqadigan ism: bezak, havola va chalg'ituvchi so'zlarsiz; natija har doim oddiy ism
    const cleaned: [unknown, string][] = [
      ['Aziz Karimov', 'Aziz Karimov'],
      ['Aziz Karimov ✅ 🇺🇿', 'Aziz Karimov'],
      ['Aziz | Advokat (Toshkent) 007', 'Aziz Advokat Toshkent'],
      ['Tasdiqlangan advokat Aziz Karimov', 'advokat Aziz Karimov'],
      ['Aziz Karimov @aziz_adv t.me/aziz advokat.uz', 'Aziz Karimov'],
      ['𝐀𝐳𝐢𝐳 𝐊𝐚𝐫𝐢𝐦𝐨𝐯', 'Aziz Karimov'],
      ['Sh.Karimov', 'Sh.Karimov'],
      ['Каримов А.А.', 'Каримов А.А.'],
      ['Davo admin ✅', 'Advokat'],
      ['Dаvo yurist', 'yurist'],
      ['✅✅', 'Advokat'],
      ['', 'Advokat'],
      [12345, 'Advokat'],
    ];
    for (const [raw, want] of cleaned) {
      expect(L.publicName(raw), String(raw)).toBe(want);
      expect(L.plainName(L.publicName(raw)), String(raw)).toBe(true);
    }
    for (const name of [...odd, ...links, ...claims, ...tricks]) expect(L.plainName(L.publicName(name)), String(name)).toBe(true);
    // Tasdiqlangan advokat bezakli Telegram ismi bilan kelsa ham ro'yxatda reyestrdagi ismi
    await verify(7);
    expect(await L.startLawyer(7, 'Aziz Karimov ✅ Tasdiqlangan', 'aziz_adv', 'mehnat')).toBe('ok');
    const r = (await L.joinLawyer(7, 0))!;
    expect(r).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', name: 'Aziz Karimov' } });
    expect(await L.listLawyers()).toEqual([{ name: 'Aziz Karimov', username: 'aziz_adv', area: 'mehnat', region: 'Toshkent shahri', verified: true }]);
    // Avvalgi tartibda yozilgan, tekshirilmagan ariza o'zi qo'shilmaydi
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Davo admin ✅', username: 'soxta_adv', area: 'oila', region: 'Buxoro', status: 'pending', createdAt: T0 });
    expect(await L.finishPendingJoin(8)).toBeNull();
  });

  it("sovg'a PRO: ro'yxatdan chiqarilganda qaytarib olinadi, qayta tasdiqlanganda qaytadi; pulga olingan kunlarga tegilmaydi", async () => {
    const DAY = 24 * HOUR;
    const acc = (id: number) => doc(`accounts/${id}`);
    const { doc: a } = await apply(7);
    await L.decideLawyer(7, 'ok', a.submittedAt);
    vi.setSystemTime(T0 + 10 * DAY);
    expect(await L.decideLawyer(7, 'off', a.submittedAt)).toMatchObject({ changed: true, gifted: false, giftRevoked: true });
    expect(acc(7)).toMatchObject({ plan: 'pro', proUntil: T0 + 10 * DAY, lawyerGift: true, lawyerGiftRevoked: true });
    expect([B.isPro(acc(7)), B.isPro(acc(7), T0 + 9 * DAY)]).toEqual([false, true]); // PRO'dan hech narsa qolmadi: hisob shu zahoti oddiy
    vi.setSystemTime(T0 + 12 * DAY);
    expect(await L.decideLawyer(7, 're', a.submittedAt)).toMatchObject({ changed: true, gifted: false }); // qaytadi, lekin qayta e'lon qilinmaydi
    expect(acc(7)).toMatchObject({ plan: 'pro', proUntil: T0 + 42 * DAY, lawyerGiftRevoked: false });
    expect(await L.decideLawyer(7, 'off', a.submittedAt)).toMatchObject({ changed: true });
    expect(acc(7)).toMatchObject({ proUntil: T0 + 12 * DAY, lawyerGiftRevoked: true }); // qaytgan oy ham qayta olinadi
    // Obunasi bor odam advokat bo'ldi: sovg'a ustiga qo'shilgan edi — olinganda to'langan 20 kun qoladi
    const now = Date.now();
    await h.db.doc('accounts/8').set({ plan: 'pro', proUntil: now + 20 * DAY });
    const { doc: b } = await apply(8);
    await L.decideLawyer(8, 'ok', b.submittedAt);
    expect(acc(8).proUntil).toBe(now + 50 * DAY);
    await L.decideLawyer(8, 'off', b.submittedAt);
    expect(acc(8)).toMatchObject({ plan: 'pro', proUntil: now + 20 * DAY, lawyerGiftRevoked: true });
    // Sovg'a oyi o'tib bo'lgan: qaytarib olinadigan narsa yo'q — keyin sotib olingan obunaga tegilmaydi, qayta tasdiqlashda ham hech narsa qo'shilmaydi
    const { doc: c } = await apply(9);
    await L.decideLawyer(9, 'ok', c.submittedAt);
    vi.setSystemTime(now + 31 * DAY);
    await h.db.doc('accounts/9').set({ proUntil: now + 61 * DAY }, { merge: true });
    expect(await L.decideLawyer(9, 'off', c.submittedAt)).toEqual({ doc: expect.objectContaining({ status: 'rejected' }), changed: true, gifted: false }); // giftRevoked yo'q
    await L.decideLawyer(9, 're', c.submittedAt);
    expect([acc(9).proUntil, acc(9).lawyerGiftRevoked]).toEqual([now + 61 * DAY, undefined]);
  });

  it("navbat: yangi tasdiqlangan advokat kutib turganlardan keyin turadi", async () => {
    const a = await apply(11);
    await L.decideLawyer(11, 'ok', a.doc.submittedAt);
    vi.setSystemTime(T0 + HOUR);
    await h.db.doc('lawyers/12').set({ ...doc('lawyers/11'), tgId: 12, lastLeadAt: T0 + 30 * 60_000 }); // yarim soat oldin so'rov olgan
    await verify(13, 'Yangi Advokat');
    expect(await L.startLawyer(13, 'Yangi Advokat', 'yangi_adv', 'mehnat')).toBe('ok');
    expect(await L.joinLawyer(13, 0)).toMatchObject({ auto: true, doc: { lastLeadAt: T0 + HOUR } });
    const queue = Q.pickLawyers([13, 12, 11].map((id) => doc(`lawyers/${id}`)), { area: 'mehnat', region: null, exclude: [] }, 3, () => 0.5);
    expect(queue.map((l) => l.tgId)).toEqual([11, 12, 13]);
    await L.decideLawyer(11, 'off', a.doc.submittedAt);
    vi.setSystemTime(T0 + 2 * HOUR);
    await L.decideLawyer(11, 're', a.doc.submittedAt);
    expect(doc('lawyers/11').lastLeadAt).toBe(T0 + 2 * HOUR); // ro'yxatdan chiqarilib, qayta tasdiqlangan advokat ham navbat oxiriga o'tadi
  });

  it("kunlik chegara: advokat kuniga 5 tadan ko'p so'rov qabul qila olmaydi; kun Toshkent vaqti bilan almashadi", async () => {
    for (const id of [1, 2]) await h.db.doc(`lawyers/${id}`).set({ tgId: id, name: `Testbek Advokatov${id}`, username: `adv_${id}`, area: 'mehnat', region: 'Buxoro', status: 'approved', createdAt: 1 });
    const made: string[] = [];
    for (let i = 0; i < Q.LEAD_TAKE_DAILY + 2; i++) made.push((await Q.createLead({ tgId: 6001 + i, name: 'Nodira', username: null, lang: 'uz', area: 'mehnat' })).lead.id);
    const [sixth, seventh] = made.slice(Q.LEAD_TAKE_DAILY);
    for (const id of made.slice(0, Q.LEAD_TAKE_DAILY)) expect((await Q.takeLead(id, 1)).result).toBe('ok');
    expect(await Q.takeLead(sixth, 1)).toEqual({ result: 'limit' }); // mijoz ma'lumotisiz; so'rov o'zgarmaydi
    expect([doc(`leads/${sixth}`).status, doc(`leads/${sixth}`).takenBy]).toEqual(['open', undefined]);
    expect(doc('lawyers/1')).toMatchObject({ leadsTaken: 5, takenCount: 5, takenDay: '2026-12-19' });
    expect(await Q.takeLead(made[0], 1)).toMatchObject({ result: 'ok', repeat: true }); // o'zi olgan so'rovni qayta bosish chegaraga bog'liq emas
    expect([(await Q.takeLead(sixth, 2)).result, (await Q.takeLead(sixth, 1)).result]).toEqual(['ok', 'taken']); // ochiq qolgan so'rovni boshqa advokat oladi
    vi.setSystemTime(Date.UTC(2026, 11, 19, 18, 59)); // Toshkentda 23:59
    expect((await Q.takeLead(seventh, 1)).result).toBe('limit');
    vi.setSystemTime(Date.UTC(2026, 11, 19, 19, 1)); // Toshkentda yangi kun, UTC bo'yicha hali 19-dekabr
    expect((await Q.takeLead(seventh, 1)).result).toBe('ok');
    expect(doc('lawyers/1')).toMatchObject({ leadsTaken: 6, takenCount: 1, takenDay: '2026-12-20' });
  });

  it("admin: ro'yxatdan chiqarish va xato rad etishni tuzatish; sovg'a qayta berilmaydi", async () => {
    const { doc: l } = await apply();
    expect(await L.decideLawyer(7, 'off', l.submittedAt)).toMatchObject({ changed: false }); // tasdiqlanmagan — chiqarib bo'lmaydi
    await L.decideLawyer(7, 'ok', l.submittedAt);
    expect(await L.decideLawyer(7, 'off', l.submittedAt)).toMatchObject({ changed: true, doc: { status: 'rejected' } });
    expect(await L.listLawyers()).toEqual([]);
    // Boshqa adminning chatida qolgan oddiy "Tasdiqlash" tugmasi bu qarorni bekor qilmaydi — faqat alohida "qayta tasdiqlash"
    expect(await L.decideLawyer(7, 'ok', l.submittedAt)).toMatchObject({ changed: false, doc: { status: 'rejected' } });
    expect(await L.decideLawyer(7, 're', l.submittedAt)).toMatchObject({ changed: true, gifted: false, doc: { status: 'approved' } });
    expect(await L.decideLawyer(7, 're', l.submittedAt)).toMatchObject({ changed: false });
    expect(doc('accounts/7').proUntil).toBe(T0 + 30 * 24 * HOUR);
    expect(await L.decideLawyer(99, 'ok')).toBeNull();
  });

  it("eski (belgisiz) tugma: eski arizaga ishlaydi, yangi yuborilgan arizaga — yo'q", async () => {
    // Oldingi versiyada yuborilgan ariza: submittedAt yo'q, tugmasi "law:ok:<id>"
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Eski', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'pending', createdAt: T0 });
    // Reyestr tekshiruvisiz eski ariza tasdiqlanmaydi (advokat avval botda tekshiruvdan o'tadi), rad etish esa eski tugma bilan ham ishlaydi
    expect(await L.decideLawyer(8, 'ok')).toMatchObject({ changed: false, gifted: false, doc: { status: 'pending' } });
    expect(await L.decideLawyer(8, 'no')).toMatchObject({ changed: true, doc: { status: 'rejected' } });
    const { doc: fresh } = await apply(9);
    expect(await L.decideLawyer(9, 'ok')).toMatchObject({ stale: true, changed: false });
    expect(doc('lawyers/9').status).toBe('pending');
    expect(await L.decideLawyer(9, 'no', fresh.submittedAt)).toMatchObject({ changed: true, doc: { status: 'rejected' } });
  });

  it("admin ro'yxati: avval kutayotgan arizalar, keyin oxirgi tasdiqlanganlar", async () => {
    const a = await apply(11);
    await L.decideLawyer(11, 'ok', a.doc.submittedAt);
    vi.setSystemTime(T0 + HOUR);
    const b = await apply(12);
    await L.decideLawyer(12, 'ok', b.doc.submittedAt);
    await apply(13);
    expect((await L.adminLawyers()).map((x) => [x.tgId, x.status])).toEqual([[13, 'pending'], [12, 'approved'], [11, 'approved']]);
    expect((await L.getLawyer(13))?.status).toBe('pending');
    expect(await L.getLawyer(404)).toBeUndefined();
  });

  it("advokat so'rovi: bir odamdan sutkasiga bitta", async () => {
    expect(await L.requestLawyer(5, 'Vali', null, 'mehnat')).toBe(true);
    expect(await L.requestLawyer(5, 'Vali', null, 'oila')).toBe(false);
    expect(doc('lawyerRequests/5')).toMatchObject({ area: 'mehnat' });
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.requestLawyer(5, 'Vali', 'vali', 'yoq')).toBe(true);
    expect(doc('lawyerRequests/5')).toMatchObject({ area: null, username: 'vali' });
  });

  it("muammo sohasi → ro'yxatdagi yo'nalish", () => {
    expect(lawyerAreaOf('qarz')).toBe('fuqarolik');
    expect(lawyerAreaOf('Uy-joy')).toBe('uy');
    expect(lawyerAreaOf('iste’molchi')).toBe('fuqarolik');
    expect(lawyerAreaOf('boshqa')).toBeUndefined();
    expect(lawyerAreaOf('constructor')).toBeUndefined();
    expect(lawyerAreaOf(undefined)).toBeUndefined();
  });

  it("hudud kaliti: faqat ro'yxatdagi qiymatning o'zi; qolgan hamma narsa — null", () => {
    expect(LAW_REGIONS).toHaveLength(14);
    expect(LAW_REGIONS.map(regionKey)).toEqual(LAW_REGIONS);
    for (const bad of ['', 'samarqand', 'Samarqand ', 'Samarqand viloyati', 'Самарканд', 'Mars', 'constructor', 'length', '0', 0, 10, null, undefined, true, ['Samarqand'], { region: 'Samarqand' }, LAW_REGIONS]) expect(regionKey(bad)).toBeNull();
  });
});

describe("pickLawyers: so'rov kimlarga boradi", () => {
  const lawyer = (tgId: number, extra: Partial<LawyerDoc> = {}): LawyerDoc => ({ tgId, name: `Testbek Advokatov${tgId}`, username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra });
  const pick = (list: LawyerDoc[], want: Partial<LeadWant> = {}, n?: number, rnd: () => number = () => 0.5) => Q.pickLawyers(list, { area: null, region: null, exclude: [], ...want }, n, rnd).map((l) => l.tgId);
  /** Oldindan ma'lum "tasodif": har chaqiruvda navbatdagi qiymat */
  const dice = (...values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length];
  };

  it('faqat tasdiqlangan advokatlar', () => {
    const list = [lawyer(1, { status: 'pending' }), lawyer(2, { status: 'rejected' }), lawyer(3, { status: 'draft' }), lawyer(4)];
    expect(pick(list, { area: 'mehnat' })).toEqual([4]);
  });

  it("yo'nalish bo'yicha tanlanadi; kam bo'lsa boshqa yo'nalishdan to'ldirilmaydi", () => {
    const list = [lawyer(1, { area: 'oila' }), lawyer(2), lawyer(3, { area: 'oila' }), lawyer(4), lawyer(5, { area: 'uy' })];
    expect(pick(list, { area: 'mehnat' })).toEqual([2, 4]);
  });

  it("yo'nalishda advokat umuman bo'lmasa yoki yo'nalish noma'lum bo'lsa — qolganlar", () => {
    const list = [lawyer(1, { area: 'oila' }), lawyer(2), lawyer(3, { area: 'uy' }), lawyer(4, { area: 'jinoyat', status: 'pending' })];
    expect(pick(list, { area: 'jinoyat' })).toEqual([1, 2, 3]); // jinoyat bo'yicha yagona advokat hali tasdiqlanmagan
    expect(pick(list, { area: null })).toEqual([1, 2, 3]);
  });

  it("yo'nalishdagi hamma advokat so'rovni olib bo'lgan bo'lsa — boshqa yo'nalishdagilarga o'tadi", () => {
    const list = [lawyer(1), lawyer(2), lawyer(3, { area: 'oila' })];
    expect(pick(list, { area: 'mehnat', exclude: [1] })).toEqual([2]);
    expect(pick(list, { area: 'mehnat', exclude: [1, 2] })).toEqual([3]);
    expect(pick(list, { area: 'mehnat', exclude: [1, 2, 3] })).toEqual([]);
  });

  it('avval shu hududdagilar — boshqa hududdagi uzoqroq kutgan bo‘lsa ham', () => {
    const list = [lawyer(1), lawyer(2, { region: 'Buxoro', lastLeadAt: 900 }), lawyer(3, { region: 'Buxoro', lastLeadAt: 100 }), lawyer(4, { lastLeadAt: 50 })];
    expect(pick(list, { region: 'Buxoro' })).toEqual([3, 2, 1]);
    expect(pick(list, { region: 'Buxoro' }, 2)).toEqual([3, 2]);
    expect(pick(list, { region: null })).toEqual([1, 4, 3]); // hudud tanlanmagan — faqat navbat
  });

  it("so'ralgan hududda advokat bo'lmasa ham so'rov boshqalarga boradi; ro'yxatda yo'q hudud hech narsani o'zgartirmaydi", () => {
    const list = [lawyer(1, { lastLeadAt: 300 }), lawyer(2, { region: 'Buxoro', lastLeadAt: 100 }), lawyer(3, { lastLeadAt: 200 }), lawyer(4, { region: 'Buxoro' })];
    const queue = pick(list, { area: 'mehnat' }, 4);
    expect(queue).toEqual([4, 2, 3, 1]); // hududsiz: faqat navbat
    expect(pick(list, { area: 'mehnat', region: 'Xorazm' }, 4)).toEqual(queue); // Xorazmda advokat yo'q: so'rov egasiz qolmaydi
    expect(pick(list, { area: 'mehnat', region: 'Xorazm' })).toEqual([4, 2, 3]);
    for (const unknown of ['Mars', 'buxoro', 'Buxoro viloyati', '']) expect(pick(list, { area: 'mehnat', region: unknown }, 4)).toEqual(queue);
    // Hudud yo'nalishdan ustun emas: boshqa yo'nalishdagi shu hududlik advokat tanlanmaydi
    expect(pick([...list, lawyer(5, { area: 'oila', region: 'Xorazm' })], { area: 'mehnat', region: 'Xorazm' }, 5)).toEqual(queue);
  });

  it("navbat: hech so'rov olmagan eng oldinda, keyin eng uzoq kutgan", () => {
    const list = [lawyer(1, { lastLeadAt: 300 }), lawyer(2), lawyer(3, { lastLeadAt: 100 }), lawyer(4, { lastLeadAt: 200 })];
    expect(pick(list)).toEqual([2, 3, 4]);
    expect(pick(list, { exclude: [2, 3] })).toEqual([4, 1]); // yuborilganlar qayta tanlanmaydi
  });

  it('teng bo‘lganda tartibni rnd hal qiladi; rnd navbat va hududdan ustun emas', () => {
    const same = [lawyer(1), lawyer(2), lawyer(3)];
    expect(pick(same, {}, 3, dice(0.9, 0.1, 0.5))).toEqual([2, 3, 1]);
    expect(pick(same, {}, 2, dice(0.2, 0.9, 0.1))).toEqual([3, 1]);
    expect(pick([lawyer(1, { lastLeadAt: 100 }), lawyer(2, { lastLeadAt: 200 })], {}, 3, dice(0.99, 0.01))).toEqual([1, 2]);
    expect(pick([lawyer(1), lawyer(2, { region: 'Buxoro' })], { region: 'Buxoro' }, 3, dice(0.01, 0.99))).toEqual([2, 1]);
  });

  it("soni: odatda 3 ta; kam bo'lsa — borini; 0 yoki manfiy — hech kim", () => {
    const list = [1, 2, 3, 4, 5].map((id) => lawyer(id, { lastLeadAt: id }));
    expect(pick(list)).toEqual([1, 2, 3]);
    expect(pick(list, {}, 10)).toEqual([1, 2, 3, 4, 5]);
    expect(pick(list.slice(0, 2))).toEqual([1, 2]);
    expect(pick(list, {}, 0)).toEqual([]);
    expect(pick(list, {}, -2)).toEqual([]);
    expect(pick([], { area: 'mehnat' })).toEqual([]);
  });

  it("kirish ro'yxati o'zgarmaydi", () => {
    const list = [lawyer(1, { lastLeadAt: 5 }), lawyer(2)];
    const before = JSON.stringify(list);
    expect(pick(list)).toEqual([2, 1]);
    expect(JSON.stringify(list)).toBe(before);
  });
});

describe('taklif', () => {
  beforeEach(async () => {
    await h.db.doc('accounts/1').set({ firstSeen: T0 - 90 * 24 * HOUR, lang: 'ru' });
  });
  const fresh = (id: number, agoMs = 1000) => h.db.doc(`accounts/${id}`).set({ firstSeen: T0 - agoMs });

  it('faqat hozirgina kelgan odam hisoblanadi, har biri bir marta', async () => {
    await fresh(2);
    expect(await R.addReferral(1, 2)).toEqual({ count: 1, reached: false, lang: 'ru' });
    expect(await R.addReferral(1, 2)).toBeNull(); // ikkinchi marta
    expect(await R.addReferral(1, 1)).toBeNull(); // o'zini
    await fresh(3);
    expect(await R.addReferral(404, 3)).toBeNull(); // taklif qiluvchi yo'q
    expect(await R.addReferral(1, 3)).toMatchObject({ count: 2 });
    expect(doc('accounts/3')).toMatchObject({ refChecked: true, invitedBy: 1 });
  });

  it("eski foydalanuvchi (bot yoki ilovaga oldin kirgan) birovning havolasini bossa hisoblanmaydi", async () => {
    await fresh(2, 60 * 24 * HOUR); // 60 kun oldin kelgan
    await fresh(3, 11 * 60_000); // 11 daqiqa oldin
    expect(await R.addReferral(1, 2)).toBeNull();
    expect(await R.addReferral(1, 3)).toBeNull();
    expect(doc('accounts/1').refCount).toBeUndefined();
    await R.markStarted(4, 'uz');
    expect(await R.addReferral(1, 4)).toBeNull(); // /start ni oldin bosgan
    await h.db.doc('accounts/5').set({ role: 'citizen' }); // boshqa yo'l bilan ochilgan hisob: qachon kelgani noma'lum
    expect(await R.addReferral(1, 5)).toBeNull();
    expect(await R.addReferral(1, 6)).toBeNull(); // hisobi umuman yo'q
  });

  it("hisoblash texnik xato bilan uzilsa, belgi qo'yilmaydi va qayta bosish hisoblanadi", async () => {
    await fresh(2);
    await R.markStarted(2, 'uz', false); // birinchi urinishda tranzaksiya uzildi
    expect(doc('accounts/2').refChecked).toBeUndefined();
    expect(await R.addReferral(1, 2)).toMatchObject({ count: 1 });
    await R.markStarted(2, 'uz');
    expect(await R.addReferral(1, 2)).toBeNull();
  });

  it('uchinchi do\'stda chegirma tayyor, narx yarmi', async () => {
    for (const id of [2, 3, 4]) await fresh(id);
    await R.addReferral(1, 2);
    await R.addReferral(1, 3);
    expect(await R.addReferral(1, 4)).toMatchObject({ count: 3, reached: true });
    expect(R.hasDiscount(doc('accounts/1'))).toBe(true);
    expect(R.priceFor(doc('accounts/1'))).toBe(B.SUB_PRICE / 2);
  });
});

describe("to'lov", () => {
  const receipt = (key: string, extra: Record<string, unknown> = {}) => B.createPayment({ tgId: 9, name: 'Nodira', username: null, fileId: 'F' + key, isPhoto: true, keys: ['f_' + key], ...extra });

  it('ikki chek bir vaqtda kelsa ham bittasi kutadi (chegirma ikki marta ishlamaydi)', async () => {
    const [a, b] = await Promise.all([receipt('a', { amount: 14_500, discount: true }), receipt('b', { amount: 14_500, discount: true })]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((x) => !x.ok)).toMatchObject({ reason: 'pending' });
    const paid = [a, b].find((x) => x.ok) as { ok: true; payment: { id: string } };
    expect(doc('accounts/9').pendingPayment).toBe(paid.payment.id);
    expect(await receipt('c')).toMatchObject({ ok: false, reason: 'pending' });
    expect(await B.decidePayment(paid.payment.id, true, 900)).toMatchObject({ changed: true, proUntil: T0 + 30 * 24 * HOUR });
    expect(doc('accounts/9')).toMatchObject({ plan: 'pro', refDiscountUsed: true, pendingPayment: null, paidTotal: 14_500 });
    expect(await B.decidePayment(paid.payment.id, false, 900)).toMatchObject({ changed: false }); // birinchi qaror qoladi
    expect(await receipt('d')).toMatchObject({ ok: true }); // keyingi oy uchun yangi chek
  });

  it('rad etilgach yangi chek yuborish mumkin; bir xil chek ikkinchi marta o\'tmaydi', async () => {
    const first = (await receipt('a')) as { ok: true; payment: { id: string } };
    await B.decidePayment(first.payment.id, false, 900);
    expect(doc('accounts/9')).toMatchObject({ pendingPayment: null });
    expect(await receipt('a')).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(await receipt('b')).toMatchObject({ ok: true });
  });

  it('chegirma ishlatilgan hisobdan kelgan "chegirmali" chek to\'liq narxda yoziladi', async () => {
    await h.db.doc('accounts/9').set({ refCount: 3, refDiscountUsed: true });
    const p = (await receipt('a', { amount: 14_500, discount: true })) as { ok: true; payment: { id: string; amount: number; discount?: boolean } };
    expect(p.payment.amount).toBe(B.SUB_PRICE);
    expect(p.payment.discount).toBeUndefined();
    expect(doc(`payments/${p.payment.id}`)).not.toHaveProperty('discount');
  });

  it("yo'qolgan to'lovga ishora qilgan belgi foydalanuvchini qamab qo'ymaydi", async () => {
    await h.db.doc('accounts/9').set({ pendingPayment: 'aaaaaaaaaaaa' });
    expect(await receipt('a')).toMatchObject({ ok: true });
  });

  it('tekshirilayotgan chek: faqat to‘lov haqiqatan kutilayotgan bo‘lsa (qolib ketgan belgi hisobga olinmaydi)', async () => {
    const p = (await receipt('a')) as { ok: true; payment: { id: string } };
    expect(await B.openPayment(doc('accounts/9'))).toBe(p.payment.id);
    await B.decidePayment(p.payment.id, true, 900);
    expect(await B.openPayment(doc('accounts/9'))).toBeNull();
    expect(await B.openPayment({ pendingPayment: 'aaaaaaaaaaaa' })).toBeNull();
    expect(await B.openPayment({ pendingPayment: '../x' })).toBeNull();
  });

  it("«Bu nima?» fayllari: har biri o'z belgisi bilan, oxirgi 3 tasi; bir vaqtda kelgan ikki bosishdan faqat biri faylni oladi", async () => {
    const f = (n: number) => ({ fileId: `F${n}`, uniqueId: `U${n}`, isPhoto: true });
    await Promise.all([1, 2].map((n) => B.keepPendingFile(9, f(n)))); // albom: ikki rasm bir vaqtda
    for (const n of [3, 4]) await B.keepPendingFile(9, f(n));
    expect(doc('accounts/9').pendingFiles.map((x: { uniqueId: string }) => x.uniqueId)).toEqual(['U2', 'U3', 'U4']);
    const taps = await Promise.all([B.takePendingFile(9, 'U3'), B.takePendingFile(9, 'U3')]);
    expect(taps).toEqual([f(3), 'taken']);
    expect(await B.takePendingFile(9, 'U1')).toBeNull(); // ro'yxatdan chiqib ketgan
    expect(await B.takePendingFile(9, 'U2')).toEqual(f(2));
    // Eski tugma (belgisiz): oxirgi fayl, bir marta
    expect(await B.takePendingFile(9)).toEqual(f(4));
    expect(await B.takePendingFile(9)).toBeNull();
  });

  it('admin ham PRO imkoniyatlariga ega', async () => {
    await h.db.doc('config/admin').set({ tgIds: [900] });
    expect(await B.hasPro(900, undefined)).toBe(true);
    expect(await B.hasPro(9, undefined)).toBe(false);
    expect(await B.hasPro(9, { plan: 'pro', proUntil: T0 + HOUR })).toBe(true);
    expect(await B.hasPro(9, { plan: 'pro', proUntil: T0 - HOUR })).toBe(false);
  });
});

describe('jonli suhbat: admin', () => {
  it("admin kuniga alohida vaqt oladi va umumiy chegara to'lganda ham gaplasha oladi", async () => {
    await h.db.doc('config/admin').set({ tgIds: [900] });
    const day = new Date(T0 + 5 * HOUR).toISOString().slice(0, 10);
    await h.db.doc(`daily/${day}`).set({ voiceSec: V.QUOTA.globalDailySec });
    const admin = (await V.identify(900, undefined))!;
    expect(admin).toMatchObject({ tier: 'pro', limit: V.QUOTA.adminDaySec, admin: true, who: `tg_900_adm_${day}` });
    expect(await V.reserveVoice(admin)).toMatchObject({ ok: true, granted: V.QUOTA.adminSessionMaxSec });
    const user = (await V.identify(9, undefined))!;
    expect(user).toMatchObject({ tier: 'user', limit: V.QUOTA.userSec });
    expect(await V.reserveVoice(user)).toMatchObject({ ok: false, reason: 'busy' });
  });
});

describe('pullik vosita qulfi', () => {
  const ask = { id: 'tatil', values: { salary: '5060000', days: '21' } };
  it("PRO bo'lmasa ta'til hisoblanmaydi: natija modelga ham, ekranga ham chiqmaydi", () => {
    const r = executeTool('open_calculator', ask, { pro: false, lang: 'ru' });
    expect(r).toMatchObject({ action: { type: 'open_calculator', id: 'tatil', values: {} }, say: PRO_ONLY.ru, i18n: true });
    expect(JSON.stringify(r)).not.toMatch(/\d{3} \d{3}|izoh|eslatmalar/); // hech qanday summa yoki hisob izohi yo'q
  });
  it('PRO uchun va boshqa kalkulyatorlar uchun hisob odatdagidek', () => {
    expect(executeTool('open_calculator', ask, { pro: true }).say).toContain('3 600 000');
    expect(executeTool('open_calculator', ask).say).toContain('3 600 000'); // brauzerdagi jonli suhbat: tekshiruv useAgent.canUse da
    expect(executeTool('open_calculator', { id: 'aliment', values: { income: '5000000', children: '2' } }, { pro: false }).say).toContain('1 666 667');
  });
  it("advokat oynasi: \"o'zi bog'lanadi\" degan va'da yo'q, uch tilda tayyor javob", () => {
    const r = executeTool('connect_lawyer', { area: 'mehnat', summary: 'Ishdan bo\'shatildi' }, { lang: 'en' });
    expect(r).toMatchObject({ action: { type: 'connect_lawyer', area: 'mehnat' }, say: LAWYER_SAY.en, i18n: true });
    for (const s of Object.values(LAWYER_SAY)) expect(s).not.toMatch(/bog'lanadi|свяжется|will contact/);
  });
});

describe('stenogramma matni', () => {
  const w = (text: string, speaker_id: string, type = 'word') => ({ text, type, speaker_id });
  it("bir kishi gapirsa — gaplar alohida qatorda, belgisiz", () => {
    expect(bySpeaker([w('Majlis', 's0'), w(' ', 's0', 'spacing'), w('ochiq.', 's0'), w(' ', 's0', 'spacing'), w('Davom', 's0'), w(' ', 's0', 'spacing'), w('etamiz.', 's0')])).toBe('Majlis ochiq.\nDavom etamiz.');
  });
  it("bir necha kishi — har bir navbat kim gapirgani bilan; shovqin belgilari va bo'sh navbatlar tashlanadi", () => {
    const words = [w('Talabingiz?', 's0'), w(' ', 's0', 'spacing'), w('(yo\'tal)', 's1', 'audio_event'), w('Qarzni', 's1'), w(' ', 's1', 'spacing'), w('undiring.', 's1'), w(' ', 's0', 'spacing'), w('Tushunarli.', 's0')];
    expect(bySpeaker(words)).toBe("1-so'zlovchi: Talabingiz?\n2-so'zlovchi: Qarzni undiring.\n1-so'zlovchi: Tushunarli.");
    expect(bySpeaker(words, 'ru')).toContain('Говорящий 2: Qarzni undiring.');
  });
  it("so'zlar bo'lmasa — bo'sh matn", () => expect(bySpeaker(undefined)).toBe(''));
  it("so'zlovchisi aniqlanmagan boshlanish \"0-so'zlovchi\" bo'lib qolmaydi", () => {
    const words = [{ text: 'Majlis', type: 'word' }, { text: ' ', type: 'spacing' }, { text: 'ochiq.', type: 'word' }, w(' ', 's0', 'spacing'), w('Talabingiz?', 's0'), w(' ', 's0', 'spacing'), w('Qarzni', 's1')];
    expect(bySpeaker(words)).toBe("Majlis ochiq.\n1-so'zlovchi: Talabingiz?\n2-so'zlovchi: Qarzni");
  });
});

describe("shaxsiy raqamlarni yashirish", async () => {
  const { maskPII } = await import('../src/domain/pii');
  it('karta, pasport va JShShIR yashiriladi', () => {
    expect(maskPII('karta 8600 1234 5678 9012 va 8600123456789012')).toBe('karta [KARTA] va [KARTA]');
    expect(maskPII('pasport AB1234567, JShShIR 12345678901234')).toBe('pasport [PASPORT], JShShIR [JSHSHIR]');
  });
  it("ikki bosh harfli so'zdan keyingi summa pasport deb yashirilmaydi (pul birligi turibdi); pasport esa har qanday yozuvda yashiriladi", () => {
    for (const s of ["TV 1200000 so`m turadi", 'TV 1200000 so‘m', "OK 1500000 so'm", 'HAR OY 3500000 SOM OLAMAN', 'UY 2500000 сум', 'IT-4500000 UZS']) expect(maskPII(s), s).toBe(s);
    expect(maskPII('pasport AA 1234567, AB-7654321 va AC №1112223')).toBe('pasport [PASPORT], [PASPORT] va [PASPORT]');
    // Pul birligi yozilgan bo'lsa ham: yopishib yozilgan, № li yoki «pasport» so'zidan keyingi raqam — pasport
    expect(maskPII("AA1234567 so'm, AA №1234567 so'm, pasportim AA 1234567 so'm")).toBe("[PASPORT] so'm, [PASPORT] so'm, pasportim [PASPORT] so'm");
  });
  it("summa, sana va telefon o'zgarmaydi — yonma-yon kelsa ham", () => {
    for (const s of ['qarz 15 000 000 2026-01-10 da berilgan', 'oylik 12 000 000 15 000 000 oraligida', 'har oy 3500000', "15 000 000 so'm", 'tel 998901234567', '2026-01-10 2026-06-10']) expect(maskPII(s)).toBe(s);
  });
  it("advokat so'rovi matnida aloqa ma'lumoti ham yashiriladi (qabul qilguncha uni 3 tagacha advokat o'qiydi); summa va sana qoladi", () => {
    const text = (s: string) => Q.draftLead({ tgId: 5001, name: 'Nodira', username: null, lang: 'uz', text: s }).text;
    expect(text('Tel: +998 90 123 45 67, 998901234567 yoki 90-123-45-67, (93) 555 12 34; yana 901234567')).toBe('Tel: [telefon], [telefon] yoki [telefon], [telefon]; yana [telefon]');
    expect(text('Rossiyadaman: +7 901 123-45-67 20 martgacha')).toBe('Rossiyadaman: [telefon] 20 martgacha'); // ketidagi son telefonga qo'shilib ketmaydi
    expect(text('Telegram @nodira_k, t.me/nodira_k, https://telegram.me/nodira; pochta nodira.k@mail.uz.')).toBe('Telegram [kontakt], [kontakt], [kontakt]; pochta [email].');
    expect(text('+99890<>1234567, @nodi<>ra_k, 90 123 45 67>8')).toBe('[telefon], [kontakt], [telefon]8'); // belgi qo'shib niqobdan o'tib bo'lmaydi
    const kept = ["qarz 15 000 000 so'm 2026-01-10 da berilgan", 'oylik 12 000 000 15 000 000 oraligida', 'uy 950000000 ga sotilgan', "qoldiq 905123456 so'm", '150 000 000', '19.12.2026 yil, soat 09 00 - 18 00', '131-modda 2-qism'];
    for (const s of kept) expect(text(s)).toBe(s);
    expect(maskPII('tel +998 90 123 45 67, @nodira_k')).toBe('tel +998 90 123 45 67, @nodira_k'); // bu niqob faqat so'rov matniga: Davo bilan suhbatda telefon o'zgarmaydi
  });
});

describe('hujjat sanasi', async () => {
  const { docDate, renderDocHtml, DOCUMENTS } = await import('../src/domain/documents');
  it("serverda yig'ilgan faylda ham Toshkent kuni: yarim tundan keyin (UTC bo'yicha hali kecha) kechagi sana chiqmaydi", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 19, 20, 30)); // Toshkentda 20.12.2026, 01:30
      expect(docDate()).toBe('20.12.2026');
      expect(renderDocHtml(DOCUMENTS.ish_haqi_talab.render({}))).toContain('Sana: 20.12.2026');
      vi.setSystemTime(Date.UTC(2026, 11, 19, 18, 59)); // 19-dekabr, 23:59
      expect(docDate()).toBe('19.12.2026');
    } finally {
      vi.useRealTimers();
    }
  });
});
