// Advokatlar ro'yxati, taklif, to'lov va qulf mantiqi — haqiqiy modullar, xotiradagi baza bilan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

const h = vi.hoisted(() => ({ db: null as any }));
vi.mock('../src/server/store.js', () => ({ getDb: async () => h.db, toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10) }));
vi.mock('../src/server/telegram.js', () => ({ BOT_USERNAME: 'mydavo_bot' }));

const L = await import('../src/server/lawyers');
const R = await import('../src/server/referral');
const B = await import('../src/server/billing');
const V = await import('../src/server/voice-quota');
const { executeTool, PRO_ONLY, LAWYER_SAY } = await import('../src/agent/tools');
const { lawyerAreaOf } = await import('../src/domain/lawyers');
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
afterEach(() => vi.useRealTimers());

describe("advokatlar ro'yxati", () => {
  const apply = async (id = 7) => {
    expect(await L.startLawyer(id, 'Aziz <b>Karimov</b>', 'aziz_adv', 'mehnat')).toBe('ok');
    return (await L.submitLawyer(id, 0))!;
  };

  it("ariza: noto'g'ri ma'lumot rad etiladi, teglar tozalanadi, adminga bir marta xabar", async () => {
    expect(await L.startLawyer(7, 'A', 'aziz_adv', 'kosmos')).toBe('bad');
    expect(await L.startLawyer(7, 'A', 'a b', 'mehnat')).toBe('bad');
    const first = await apply();
    expect(first).toMatchObject({ notify: true, doc: { status: 'pending', name: 'Aziz bKarimov/b', region: 'Toshkent shahri' } });
    expect(await L.submitLawyer(7, 3)).toMatchObject({ notify: false, doc: { status: 'pending', region: 'Toshkent shahri' } }); // qayta bosish — yangi xabar yo'q, ariza o'zgarmaydi
    expect(await L.startLawyer(7, 'Boshqa Ism', 'aziz_adv', 'oila')).toBe('pending');
    expect(doc('lawyers/7')).toMatchObject({ name: 'Aziz bKarimov/b', area: 'mehnat' }); // admin ko'rgan ma'lumot o'zgarmaydi
    expect(await L.listLawyers()).toEqual([]);
  });

  it("tasdiq: 1 oylik PRO bir marta; tasdiqlangan advokat qayta bossa ro'yxatdan tushmaydi", async () => {
    const { doc: l } = await apply();
    expect(await L.decideLawyer(7, 'ok', l.submittedAt)).toMatchObject({ changed: true, gifted: true, doc: { status: 'approved' } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', lawyerGift: true, proUntil: T0 + 30 * 24 * HOUR });
    expect(await L.decideLawyer(7, 'ok', l.submittedAt)).toMatchObject({ changed: false, gifted: false }); // ikkinchi bosish
    expect(await L.startLawyer(7, 'Aziz', 'aziz_adv', 'oila')).toBe('approved');
    expect(await L.submitLawyer(7, 5)).toMatchObject({ notify: false, doc: { status: 'approved' } });
    expect(await L.listLawyers()).toEqual([{ name: 'Aziz bKarimov/b', username: 'aziz_adv', area: 'mehnat', region: 'Toshkent shahri' }]);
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
    expect(second).toMatchObject({ notify: true, doc: { status: 'pending', area: 'oila', name: 'Yangi Ism' } });
    expect(await L.decideLawyer(7, 'ok', first.submittedAt)).toMatchObject({ stale: true, changed: false }); // eski xabardagi tugma
    expect(doc('lawyers/7').status).toBe('pending');
    expect(await L.decideLawyer(7, 'ok', second.doc.submittedAt)).toMatchObject({ changed: true, gifted: true });
  });

  it("qo'shilish: birinchi marta topshirgan advokat darhol ro'yxatda va PRO oladi; admin chiqargani o'zi qaytib qo'shila olmaydi", async () => {
    expect(await L.joinLawyer(7, 0)).toBeNull(); // yo'nalish tanlanmagan
    expect(await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'mehnat')).toBe('ok');
    const first = (await L.joinLawyer(7, 0))!;
    expect(first).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', region: 'Toshkent shahri' } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', lawyerGift: true, proUntil: T0 + 30 * 24 * HOUR });
    expect(await L.listLawyers()).toEqual([{ name: 'Aziz Karimov', username: 'aziz_adv', area: 'mehnat', region: 'Toshkent shahri' }]);
    expect(await L.joinLawyer(7, 3)).toMatchObject({ notify: false, auto: false, gifted: false, doc: { status: 'approved', region: 'Toshkent shahri' } }); // qayta bosish
    // Admin ro'yxatdan chiqardi: sutkadan keyin qayta topshirsa ham o'zi qo'shilmaydi — ariza tekshiruvda qoladi
    expect(await L.decideLawyer(7, 'off', first.doc.submittedAt)).toMatchObject({ changed: true, doc: { status: 'rejected' } });
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.startLawyer(7, 'Aziz Karimov', 'aziz_adv', 'oila')).toBe('ok');
    const second = (await L.joinLawyer(7, 1))!;
    expect(second).toMatchObject({ notify: true, auto: false, gifted: false, doc: { status: 'pending', area: 'oila' } });
    expect(await L.listLawyers()).toEqual([]);
    expect(await L.decideLawyer(7, 'ok', second.doc.submittedAt)).toMatchObject({ changed: true, gifted: false, doc: { status: 'approved' } });
    expect(doc('accounts/7').proUntil).toBe(T0 + 30 * 24 * HOUR); // sovg'a ikkinchi marta qo'shilmaydi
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
    expect(await L.decideLawyer(8, 'ok')).toMatchObject({ changed: true, gifted: true, doc: { status: 'approved' } });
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
    expect(await V.reserveVoice(admin)).toMatchObject({ ok: true, granted: V.QUOTA.sessionMaxSec });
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
  it("summa, sana va telefon o'zgarmaydi — yonma-yon kelsa ham", () => {
    for (const s of ['qarz 15 000 000 2026-01-10 da berilgan', 'oylik 12 000 000 15 000 000 oraligida', 'har oy 3500000', "15 000 000 so'm", 'tel 998901234567', '2026-01-10 2026-06-10']) expect(maskPII(s)).toBe(s);
  });
});
