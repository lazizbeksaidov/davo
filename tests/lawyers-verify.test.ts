// Advokatni Adliya vazirligi reyestri bo'yicha tekshirish va undan keyingi qoidalar — xotiradagi baza, reyestr qidiruvi soxta.
// Reyestrning sof yordamchilari (prettyName, maskPhone, nameTokens, nationalNumber) haqiqiy. Barcha ism va raqamlar o'ylab topilgan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import type { LawyerDoc } from '../src/server/lawyers';
import type { RegRecord } from '../src/server/registry';

const h = vi.hoisted(() => ({ db: null as any, down: false, healthy: true, byPhone: null as any, byName: null as any }));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => {
    if (h.down) throw new Error('db down');
    return h.db;
  },
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
  // Baza holati (store.ts uzgichi): F.I.Sh. kutilishini tekshirish baza ishlamayotganda umuman o'qimaydi
  dbHealthy: () => h.healthy,
  DB_DEADLINE: { counter: 1500, account: 3000 },
}));
vi.mock('../src/server/telegram.js', () => ({ BOT_USERNAME: 'mydavo_bot', APP_URL: 'https://example.test' }));
vi.mock('../src/server/registry.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/registry')>()),
  findByPhone: (...a: unknown[]) => h.byPhone(...a),
  findByName: (...a: unknown[]) => h.byName(...a),
}));

const L = await import('../src/server/lawyers');
const { DOWN_REFUNDS: L_DOWN, sweepStalePhones } = await import('../src/server/lawyer-verify');

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 19, 6);
const doc = (path: string) => h.db.docs.get(path);
const WHO = { name: 'Testbek ✅', username: 'test_adv' };

/**
 * helpers/fake-db ichma-ich maydon bo'yicha (`reg.id`) qidirmaydi — shu yerda qo'shiladi. Haqiqiy bazadagidek: faqat tenglik shartlari
 * (nechta bo'lsa ham) yoki bitta maydon bo'yicha «<» — murakkab indeks kerak emas; natija hujjat ID'si (satr) tartibida va `limit` bilan.
 */
function verifyDb() {
  const base = fakeDb();
  const at = (d: Record<string, any>, path: string) => path.split('.').reduce<any>((v, k) => v?.[k], d);
  const query = (col: string, filters: [string, string, unknown][] = [], max = Infinity): any => ({
    where: (field: string, op: string, value: unknown) => {
      const next: [string, string, unknown][] = [...filters, [field, op, value]];
      if (!['==', '<'].includes(op) || (next.some((f) => f[1] === '<') && next.length > 1)) throw new Error('murakkab indeks kerak');
      return query(col, next, max);
    },
    limit: (n: number) => query(col, filters, n),
    get: async () => {
      const hit = (d: Record<string, any>) => filters.every(([f, op, v]) => (op === '==' ? at(d, f) === v : typeof at(d, f) === 'number' && at(d, f) < (v as number)));
      const found = [...base.docs]
        .filter(([p, d]) => p.startsWith(`${col}/`) && p.split('/').length === 2 && hit(d))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .slice(0, max);
      return { empty: !found.length, size: found.length, docs: found.map(([, d]) => ({ data: () => ({ ...d }) })) };
    },
  });
  return { ...base, collection: (name: string) => query(name) };
}
/** Orqa fonda boshlangan (kutilmaydigan) yozuvlar tugashi uchun navbat bo'shatiladi */
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

const rec = (id: number, last: string, first: string, phones: string[], extra: Partial<RegRecord> = {}): RegRecord => ({
  id,
  fullName: `${last} ${first} SOXTAOTA O‘G‘LI`,
  last,
  first,
  middle: 'SOXTAOTA O‘G‘LI',
  licensed: true,
  licNumber: `L-${id}`,
  since: '2019-03-01',
  licType: 'Fuqarolik ishlari',
  firm: 'Namuna advokatlik byurosi',
  region: 'Toshkent shahri',
  district: 'Yunusobod',
  phones,
  ...extra,
});
const ok = <T>(value: T) => async () => ({ ok: true as const, value });
const fail = async () => ({ ok: false as const });
const SOXTA = rec(501, 'SOXTAYEV', 'TESTBEK', ['901112233']);

beforeEach(() => {
  h.db = verifyDb();
  h.down = false;
  h.byPhone = vi.fn(ok<RegRecord[]>([]));
  h.byName = vi.fn(ok<RegRecord[]>([]));
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('verifyByPhone', () => {
  it("raqam reyestrdagi bitta faol advokatniki: tasdiqlandi, ism reyestrdan, telefon saqlanmaydi", async () => {
    h.byPhone = vi.fn(ok([SOXTA]));
    const r = await L.verifyByPhone(7, WHO, '+998901112233');
    expect(r).toMatchObject({ kind: 'verified', listed: false, doc: { status: 'draft', name: 'Soxtayev Testbek', verified: true } });
    expect(h.byPhone).toHaveBeenCalledWith('+998901112233');
    const d = doc('lawyers/7');
    expect(d).toMatchObject({ tgId: 7, username: 'test_adv', createdAt: T0, verifiedAt: T0, tryCount: 1, tryDay: '2026-12-19' });
    expect(d.reg).toEqual({ id: 501, name: 'Soxtayev Testbek', fullName: 'Soxtayev Testbek Soxtaota o‘g‘li', licNumber: 'L-501', since: '2019-03-01', licType: 'Fuqarolik ishlari', firm: 'Namuna advokatlik byurosi', region: 'Toshkent shahri', district: 'Yunusobod', phoneMatch: true, at: T0 });
    expect('phone' in d || 'nameUntil' in d).toBe(false);
    // Qayta yuborsa reyestr qayta so'ralmaydi
    expect(await L.verifyByPhone(7, WHO, '+998901112233')).toMatchObject({ kind: 'verified', listed: false });
    expect(h.byPhone).toHaveBeenCalledTimes(1);
  });

  it("username yo'q, rad etilgan, litsenziya faol emas, reyestr javob bermadi", async () => {
    expect(await L.verifyByPhone(7, { name: 'Testbek', username: null }, '998901112233')).toEqual({ kind: 'bad' });
    expect(await L.verifyByPhone(7, { name: 'Testbek', username: 'a b' }, '998901112233')).toEqual({ kind: 'bad' });
    expect(doc('lawyers/7')).toBeUndefined();
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Rad Etilgan', username: 'rad_adv', status: 'rejected', decidedAt: T0 - HOUR, createdAt: 1 });
    expect(await L.verifyByPhone(8, WHO, '998901112233')).toEqual({ kind: 'wait' });
    expect(h.byPhone).not.toHaveBeenCalled();
    h.byPhone = vi.fn(ok([{ ...SOXTA, licensed: false }]));
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'unlicensed' });
    expect(doc('lawyers/7')).toMatchObject({ status: 'draft', tryCount: 1 });
    expect(doc('lawyers/7').verified).toBeUndefined();
    h.byPhone = vi.fn(fail);
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'down' });
    expect(doc('lawyers/7').reg).toBeUndefined();
  });

  it("raqam topilmadi yoki bir nechta advokatda: F.I.Sh. so'raladi, raqam vaqtincha saqlanadi", async () => {
    expect(await L.verifyByPhone(7, WHO, '+998 90 111-22-33')).toEqual({ kind: 'ask_name' });
    expect(doc('lawyers/7')).toMatchObject({ status: 'draft', phone: '901112233', nameUntil: T0 + 15 * 60_000 });
    expect(await L.awaitsName(7)).toBe(true);
    h.byPhone = vi.fn(ok([SOXTA, rec(502, 'BOSHQAYEV', 'TESTJON', ['901112233'])]));
    expect(await L.verifyByPhone(8, WHO, '998901112233')).toEqual({ kind: 'ask_name' });
    h.byPhone = vi.fn(ok([]));
    expect(await L.verifyByPhone(9, WHO, '+44 7700 900123 4567 89')).toEqual({ kind: 'ask_name' });
    expect(doc('lawyers/9').phone).toBe('447700900123456'); // chet el raqami: faqat raqamlar, eng ko'pi 15 ta
    vi.setSystemTime(T0 + 16 * 60_000);
    expect(await L.awaitsName(7)).toBe(false);
  });

  it('kuniga 6 ta urinish; Toshkent vaqti bilan yangi kunda yana', async () => {
    for (let i = 0; i < 6; i++) expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'ask_name' });
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'limit' });
    expect(h.byPhone).toHaveBeenCalledTimes(6);
    vi.setSystemTime(Date.UTC(2026, 11, 19, 19, 1)); // Toshkentda 20-dekabr
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'ask_name' });
    expect(doc('lawyers/7')).toMatchObject({ tryDay: '2026-12-20', tryCount: 1 });
  });

  it("reyestr javob bermasa urinish sarflanmaydi: uzilish paytida bosgan advokat reyestr tiklangach o'ta oladi (kuniga 12 martagacha)", async () => {
    h.byPhone = vi.fn(fail);
    for (let i = 0; i < 8; i++) expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'down' });
    expect(doc('lawyers/7')).toMatchObject({ tryCount: 0, downCount: 8 });
    h.byPhone = vi.fn(ok([SOXTA]));
    expect((await L.verifyByPhone(7, WHO, '998901112233')).kind).toBe('verified'); // «bugungi urinishlar tugadi» emas
    // Reyestrga cheksiz so'rov ham ketmaydi: 12 tadan keyingi javobsiz urinishlar sanaladi
    h.byPhone = vi.fn(fail);
    const answers: string[] = [];
    for (let i = 0; i < 20; i++) answers.push((await L.verifyByPhone(8, WHO, '998935556677')).kind);
    expect(answers.filter((k) => k === 'down')).toHaveLength(L_DOWN + 6);
    expect(answers.at(-1)).toBe('limit');
    expect(h.byPhone).toHaveBeenCalledTimes(L_DOWN + 6);
    // F.I.Sh. bosqichidagi uzilish ham sarflanmaydi
    h.byPhone = vi.fn(ok<RegRecord[]>([]));
    await L.verifyByPhone(9, WHO, '998935556677');
    h.byName = vi.fn(fail);
    expect(await L.verifyByName(9, 'Soxtayev Testbek')).toEqual({ kind: 'down' });
    expect(doc('lawyers/9')).toMatchObject({ tryCount: 1, downCount: 1 });
  });

  it("bitta reyestr yozuvi — bitta Telegram hisobi", async () => {
    h.byPhone = vi.fn(ok([SOXTA]));
    expect((await L.verifyByPhone(7, WHO, '998901112233')).kind).toBe('verified');
    // Raqami mos kelgan odam band yozuvga urildi: kimda bandligi qaytadi (bot adminlarga xabar beradi)
    expect(await L.verifyByPhone(8, { name: 'Boshqa', username: 'boshqa_adv' }, '998901112233')).toEqual({ kind: 'taken', proven: { holder: 7, fullName: 'Soxtayev Testbek Soxtaota o‘g‘li' } });
    expect(doc('lawyers/8').reg).toBeUndefined();
    // Ism bo'yicha ham olib bo'lmaydi
    h.byPhone = vi.fn(ok([]));
    await L.verifyByPhone(9, { name: 'Uchinchi', username: 'uchinchi_adv' }, '998935556677');
    h.byName = vi.fn(ok([SOXTA]));
    expect(await L.verifyByName(9, 'Soxtayev Testbek')).toEqual({ kind: 'taken' });
  });
});

describe('verifyByName', () => {
  const askName = async (id = 7, phone = '998935556677') => {
    expect(await L.verifyByPhone(id, WHO, phone)).toEqual({ kind: 'ask_name' });
  };

  it("F.I.Sh. kutilmayotgan bo'lsa yoki ism bir so'z — bad; reyestr javob bermasa — down", async () => {
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'bad' });
    await askName();
    expect(await L.verifyByName(7, 'Testbek')).toEqual({ kind: 'bad' });
    expect(h.byName).not.toHaveBeenCalled();
    h.byName = vi.fn(fail);
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'down' });
    vi.setSystemTime(T0 + 20 * 60_000);
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'bad' }); // kutish vaqti o'tdi
  });

  it('topilmadi, litsenziya faol emas, adashlar', async () => {
    await askName();
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'not_found' });
    // «Topilmadi» — yakuniy javob: kutish tugaydi va raqam o'chadi. Aks holda keyingi oddiy gap (savol) ham ism deb olinib,
    // urinishni yeyaverardi — bot esa «savolingizni yozavering» deb va'da bergan. Qayta urinish — /advokat
    expect([doc('lawyers/7').phone, doc('lawyers/7').nameUntil]).toEqual([undefined, undefined]);
    expect(await L.awaitsName(7)).toBe(false);
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'bad' });
    await askName();
    h.byName = vi.fn(ok([SOXTA, rec(502, 'SOXTAYEV', 'TESTBEK', ['907778899']), rec(503, 'SOXTAYEV', 'TESTBEK', [], { licensed: false })]));
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'many', count: 2 });
    expect(await L.awaitsName(7)).toBe(true);
    h.byName = vi.fn(ok([{ ...SOXTA, licensed: false }]));
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toEqual({ kind: 'unlicensed' });
    // Yakuniy javob: F.I.Sh. endi kutilmaydi, Telegram raqami o'chiriladi
    const d = doc('lawyers/7');
    expect([d.reg, d.phone, d.nameUntil]).toEqual([undefined, undefined, undefined]);
    expect(await L.awaitsName(7)).toBe(false);
  });

  it("ism bo'yicha topilgan yozuvda Telegram raqami bor, lekin telefon qidiruvi uni topmagan edi — yagonaligi isbotlanmagan: admin qaror qiladi", async () => {
    // Raqam reyestrda qidiruv topa olmaydigan yozuvda (yoki ikki advokatda shunday): kim ismini yozsa, o'sha «tasdiqlanib» ketmasligi kerak
    await askName(7, '998907778899');
    h.byName = vi.fn(ok([SOXTA, rec(502, 'SOXTAYEV', 'TESTBEK', ['907778899'], { firm: null })]));
    const r = await L.verifyByName(7, 'soxtayev testbek');
    expect(r).toMatchObject({ kind: 'mismatch', listed: false, masked: null, doc: { reg: { id: 502, phoneMatch: false, sameNumber: true } } });
    const d = doc('lawyers/7');
    expect([d.verified, d.nameUntil, d.phone]).toEqual([undefined, undefined, '907778899']); // raqam admin kartasi uchun qoladi
    expect(await L.awaitsName(7)).toBe(false);
    // Admin tasdiqlasa — odatdagidek
    await L.startLawyer(7, 'Testbek', 'test_adv', 'oila');
    const a = (await L.joinLawyer(7, 0))!;
    expect(a).toMatchObject({ auto: false, doc: { status: 'pending' } });
    expect(await L.decideLawyer(7, 'ok', a.doc.submittedAt)).toMatchObject({ changed: true, doc: { status: 'approved', verified: true, name: 'Soxtayev Testbek' } });
  });

  it("telefon qidiruvi to'liq bo'lmasa (bir sahifaga sig'madi) topilgan yagona yozuv ham «yagona» emas: ism so'raladi, admin qaror qiladi", async () => {
    h.byPhone = vi.fn(async () => ({ ok: true as const, value: [SOXTA], partial: true }));
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'ask_name' });
    expect(doc('lawyers/7')).toMatchObject({ phone: '901112233', phoneShared: true });
    expect(doc('lawyers/7').verified).toBeUndefined();
    h.byName = vi.fn(ok([SOXTA]));
    expect(await L.verifyByName(7, 'Soxtayev Testbek')).toMatchObject({ kind: 'mismatch', masked: null, doc: { reg: { phoneMatch: false, sameNumber: true } } });
  });

  it("bitta faol advokat, telefon boshqa — avtomatik tasdiqlanmaydi: yozuv saqlanadi, raqam admin qaroriga qadar qoladi", async () => {
    await askName();
    h.byName = vi.fn(ok([SOXTA]));
    const r = await L.verifyByName(7, 'Soxtayev Testbek');
    expect(r).toMatchObject({ kind: 'mismatch', listed: false, masked: '+998 90 *** ** 33', doc: { reg: { id: 501, phoneMatch: false } } });
    const d = doc('lawyers/7');
    expect(d).toMatchObject({ phone: '935556677', status: 'draft' });
    expect([d.verified, d.nameUntil]).toEqual([undefined, undefined]);
    expect(await L.awaitsName(7)).toBe(false);
    h.byName = vi.fn(ok([rec(504, 'RAQAMSIZOV', 'TESTJON', [])]));
    await askName(8);
    expect(await L.verifyByName(8, 'Raqamsizov Testjon')).toMatchObject({ kind: 'mismatch', masked: null });
  });
});

describe("tekshiruvdan keyingi qoidalar", () => {
  const verified = async (id = 7, r = SOXTA, phone = '998901112233') => {
    h.byPhone = vi.fn(ok([r]));
    expect((await L.verifyByPhone(id, WHO, phone)).kind).toBe('verified');
  };
  const mismatch = async (id = 7, r = SOXTA) => {
    h.byPhone = vi.fn(ok([]));
    await L.verifyByPhone(id, WHO, '998935556677');
    h.byName = vi.fn(ok([r]));
    expect((await L.verifyByName(id, 'Soxtayev Testbek')).kind).toBe('mismatch');
  };

  it("tekshiruvsiz yo'nalish va hudud tanlab bo'lmaydi", async () => {
    expect(await L.startLawyer(7, 'Testbek', 'test_adv', 'mehnat')).toBe('verify');
    await h.db.doc('lawyers/7').set({ tgId: 7, name: 'Testbek', username: 'test_adv', area: 'mehnat', status: 'draft', createdAt: T0 });
    expect(await L.joinLawyer(7, 0)).toBeNull();
    expect(doc('lawyers/7').status).toBe('draft');
  });

  it("tasdiqlangan advokat o'zi qo'shiladi va PRO oladi; reyestr ismi Telegram ismi bilan almashmaydi", async () => {
    await verified();
    expect(await L.startLawyer(7, 'Boshqa Ism ✅', 'test_adv', 'mehnat')).toBe('ok');
    expect(doc('lawyers/7').name).toBe('Soxtayev Testbek');
    expect(await L.joinLawyer(7, 0)).toMatchObject({ notify: true, auto: true, gifted: true, doc: { status: 'approved', name: 'Soxtayev Testbek', verified: true } });
    expect(doc('accounts/7')).toMatchObject({ plan: 'pro', lawyerGift: true });
  });

  it("telefon mos kelmagan ariza adminni kutadi; admin tasdiqlasa — tasdiqlangan, raqam o'chiriladi", async () => {
    await mismatch();
    expect(await L.startLawyer(7, 'Testbek', 'test_adv', 'oila')).toBe('ok');
    const r = (await L.joinLawyer(7, 2))!;
    expect(r).toMatchObject({ notify: true, auto: false, gifted: false, doc: { status: 'pending' } });
    expect(doc('accounts/7')).toBeUndefined();
    expect(await L.finishPendingJoin(7)).toBeNull();
    expect(await L.decideLawyer(7, 'ok', r.doc.submittedAt)).toMatchObject({ changed: true, gifted: true, doc: { status: 'approved', verified: true, verifiedAt: T0, name: 'Soxtayev Testbek' } });
    expect(doc('lawyers/7').phone).toBeUndefined();
  });

  it("admin rad etsa ham raqam o'chiriladi", async () => {
    await mismatch();
    await L.startLawyer(7, 'Testbek', 'test_adv', 'oila');
    const r = (await L.joinLawyer(7, 2))!;
    expect(await L.decideLawyer(7, 'no', r.doc.submittedAt)).toMatchObject({ changed: true, doc: { status: 'rejected' } });
    expect([doc('lawyers/7').phone, doc('lawyers/7').verified]).toEqual([undefined, undefined]);
  });

  const legacy = { name: 'A.C', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'approved', createdAt: 1, decidedAt: T0 - HOUR, submittedAt: T0 - 2 * HOUR, leadsSent: 4, lastLeadAt: T0 - HOUR };

  it("ro'yxatdagi eski advokat tasdiqlanadi: ism reyestrdan, qolgani o'zgarmaydi", async () => {
    await h.db.doc('lawyers/7').set({ ...legacy, tgId: 7 });
    expect(await L.unverifiedLawyers()).toMatchObject([{ tgId: 7 }]);
    h.byPhone = vi.fn(ok([SOXTA]));
    expect(await L.verifyByPhone(7, { name: 'A.C', username: 'yangi_nom' }, '998901112233')).toMatchObject({ kind: 'verified', listed: true });
    expect(doc('lawyers/7')).toMatchObject({ ...legacy, name: 'Soxtayev Testbek', username: 'yangi_nom', verified: true });
    expect(await L.unverifiedLawyers()).toEqual([]);
    expect(doc('accounts/7')).toBeUndefined();
  });

  it("vf: ro'yxatdagi eski advokatning mos kelmagan yozuvini admin tasdiqlaydi", async () => {
    await h.db.doc('lawyers/7').set({ ...legacy, tgId: 7 });
    expect(await L.decideLawyer(7, 'vf', legacy.submittedAt)).toMatchObject({ changed: false }); // reyestr yozuvi yo'q
    await mismatch(7);
    expect(doc('lawyers/7')).toMatchObject({ status: 'approved', name: 'A.C', phone: '935556677', submittedAt: T0 });
    // Reyestr yozuvi qo'shilgach, adminlarda qolgan eski karta tugmasi eskirgan: yangi karta (ogohlantirish bilan) bilan tasdiqlanadi
    expect(await L.decideLawyer(7, 'vf', legacy.submittedAt)).toMatchObject({ stale: true, changed: false });
    expect(await L.decideLawyer(7, 'vf', T0)).toEqual({ doc: expect.objectContaining({ status: 'approved', verified: true, name: 'Soxtayev Testbek' }), changed: true, gifted: false });
    expect(doc('lawyers/7')).toMatchObject({ decidedAt: legacy.decidedAt, lastLeadAt: legacy.lastLeadAt, leadsSent: 4, verifiedAt: T0 });
    expect(doc('lawyers/7').phone).toBeUndefined();
    expect(doc('accounts/7')).toBeUndefined();
    expect(await L.decideLawyer(7, 'vf', T0)).toMatchObject({ changed: false }); // allaqachon tasdiqlangan
    // Kutayotgan arizaga vf ishlamaydi — u oddiy tasdiqlash bilan hal qilinadi
    await mismatch(8, rec(502, 'BOSHQAYEV', 'TESTJON', ['907778899']));
    await L.startLawyer(8, 'Testbek', 'test_adv', 'oila');
    const r = (await L.joinLawyer(8, 2))!;
    expect(await L.decideLawyer(8, 'vf', r.doc.submittedAt)).toMatchObject({ changed: false, doc: { status: 'pending' } });
  });

  it("eski tartibda kutib qolgan ariza (reyestrsiz): tekshiruvdan keyingina o'zi qo'shiladi", async () => {
    const { decidedAt: _never, ...pending } = legacy; // admin hech qachon qaror chiqarmagan
    await h.db.doc('lawyers/7').set({ ...pending, tgId: 7, name: 'Eski Advokat', status: 'pending' });
    expect(await L.finishPendingJoin(7)).toBeNull();
    expect(await L.joinLawyer(7, 0)).toMatchObject({ auto: false, notify: false, doc: { status: 'pending' } });
    await verified(7);
    expect(await L.finishPendingJoin(7)).toMatchObject({ auto: true, gifted: true, doc: { status: 'approved', name: 'Soxtayev Testbek', region: 'Buxoro' } });
  });
});

describe("ochiq ro'yxat", () => {
  const row = (tgId: number, extra: Partial<LawyerDoc>) => h.db.doc(`lawyers/${tgId}`).set({ tgId, username: `adv_${tgId}`, area: 'mehnat', region: 'Buxoro', status: 'approved', createdAt: 1, ...extra });

  it("showable: tasdiqlangan — har doim; tasdiqlanmagan — faqat odam ismiga o'xshasa", () => {
    for (const name of ['A.C', 'Г И', 'O.F.O', 'Бек', 'Advokat', '✅✅', '', 'Davo admin']) expect(L.showable({ name, verified: undefined }), name).toBe(false);
    for (const name of ['Aziz Karimov', 'Sh.Karimov', 'Каримов А.А.', 'ADVOKAT. Testbek 🇺🇿']) expect(L.showable({ name }), name).toBe(true);
    expect(L.showable({ name: 'A.C', verified: true })).toBe(true);
    // Emoji ortidagi ko'rinmas belgi (⚖️ = U+2696 U+FE0F) ismni «Advokat» ga aylantirib yubormaydi
    expect([L.publicName('⚖️ Nodir_Testov ✅'), L.publicName('👨‍⚖️Nodir Testov')]).toEqual(['Nodir Testov', 'Nodir Testov']);
    expect(L.showable({ name: '⚖️ Nodir_Testov' })).toBe(true);
  });

  it("yashirin ismlar chiqmaydi, eski ismlar tozalanadi, tasdiqlanganlar oldinda, shaxsiy maydonlar yo'q", async () => {
    await row(1, { name: 'A.C' });
    await row(2, { name: '🇺🇿 Nodir_Testov ADVOKAT. 📞' });
    await row(3, { name: 'Soxtayev Testbek', verified: true, verifiedAt: T0, phone: '901112233', reg: { ...({} as any), id: 501, name: 'Soxtayev Testbek', firm: 'Namuna byurosi', licNumber: 'L-501', phoneMatch: true } });
    await row(4, { name: 'Raqamsizov Testjon', verified: true, reg: { id: 504, name: 'Raqamsizov Testjon', firm: null } as any });
    await row(5, { name: 'Kutayotgan Testbek', status: 'pending', verified: true });
    const list = await L.listLawyers();
    expect(list).toEqual([
      { name: 'Soxtayev Testbek', username: 'adv_3', area: 'mehnat', region: 'Buxoro', verified: true, firm: 'Namuna byurosi' },
      { name: 'Raqamsizov Testjon', username: 'adv_4', area: 'mehnat', region: 'Buxoro', verified: true },
      { name: 'Nodir Testov ADVOKAT.', username: 'adv_2', area: 'mehnat', region: 'Buxoro' },
    ]);
  });

  it("awaitsName hech qachon xato chiqarmaydi", async () => {
    expect(await L.awaitsName(404)).toBe(false);
    h.down = true;
    expect(await L.awaitsName(7)).toBe(false);
    h.down = false;
    h.db = { ...h.db, doc: () => ({ get: async () => Promise.reject(new Error('quota exceeded')) }) };
    expect(await L.awaitsName(7)).toBe(false);
  });

  it("awaitsName oddiy savolni ushlab qolmaydi: baza ishlamasa o'qimaydi, sekin bo'lsa 1,5 soniyadan ortiq kutmaydi", async () => {
    h.byPhone = vi.fn(ok([]));
    expect(await L.verifyByPhone(7, WHO, '998935556677')).toEqual({ kind: 'ask_name' });
    expect(await L.awaitsName(7)).toBe(true);
    // Uzgich ochiq: bazaga umuman murojaat qilinmaydi
    const get = vi.fn(async () => ({ data: () => ({ nameUntil: Date.now() + HOUR }) }));
    const real = h.db;
    h.db = { ...real, doc: () => ({ get }) };
    h.healthy = false;
    expect(await L.awaitsName(7)).toBe(false);
    expect(get).not.toHaveBeenCalled();
    h.healthy = true;
    // Baza javob bermay osilib qoldi: 1,5 soniyada «kutilmayapti» — matn yordamchiga o'tadi
    vi.useFakeTimers();
    try {
      h.db = { ...real, doc: () => ({ get: () => new Promise(() => {}) }) };
      const p = L.awaitsName(7);
      let done: boolean | undefined;
      void p.then((v) => (done = v));
      await vi.advanceTimersByTimeAsync(1400);
      expect(done).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(false);
    } finally {
      vi.useRealTimers();
      h.db = real;
    }
  });
});

describe("ko'rib chiqish natijalari bo'yicha tuzatishlar", () => {
  const DAY = 24 * HOUR;
  const nameMismatch = async (id: number, r = SOXTA, who = WHO) => {
    h.byPhone = vi.fn(ok([]));
    expect(await L.verifyByPhone(id, who, '998935556677')).toEqual({ kind: 'ask_name' });
    h.byName = vi.fn(ok([r]));
    return L.verifyByName(id, 'Soxtayev Testbek');
  };

  it("rad etilgan odam boshqaning ismini yozsa: eski «Baribir tasdiqlash» tugmasi eskiradi, tasdiq bermaydi", async () => {
    const S = T0 - 3 * DAY;
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Soxta', username: 'soxta_adv', area: 'oila', region: 'Buxoro', status: 'rejected', createdAt: 1, submittedAt: S, decidedAt: T0 - 2 * DAY });
    expect(await nameMismatch(8)).toMatchObject({ kind: 'mismatch', doc: { status: 'rejected', submittedAt: T0 } });
    expect(await L.decideLawyer(8, 're', S)).toMatchObject({ stale: true, changed: false });
    expect(doc('lawyers/8')).toMatchObject({ status: 'rejected', name: 'Soxta' });
    expect(doc('lawyers/8').verified).toBeUndefined();
    // Mos kelmaslik ikki urinish: raqam (1) + ism (1) + 1
    expect(doc('lawyers/8').tryCount).toBe(3);
  });

  it("eski kutayotgan ariza: reyestr yozuvi qo'shilgach eski «Tasdiqlash» tugmasi ishlamaydi; shu yozuv bilan qayta urinish belgini o'zgartirmaydi", async () => {
    const S = T0 - DAY;
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Eski Ariza', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'pending', createdAt: 1, submittedAt: S });
    expect(await L.decideLawyer(8, 'ok', S)).toMatchObject({ changed: false, doc: { status: 'pending' } }); // reyestrsiz — tasdiqlanmaydi
    await nameMismatch(8);
    expect(await L.decideLawyer(8, 'ok', S)).toMatchObject({ stale: true });
    vi.setSystemTime(T0 + HOUR);
    await nameMismatch(8);
    expect(doc('lawyers/8')).toMatchObject({ submittedAt: T0, tryCount: 5 }); // shu yozuv: belgi va qo'shimcha urinish yo'q
    expect(await L.decideLawyer(8, 'ok', T0)).toMatchObject({ changed: true, doc: { status: 'approved', verified: true } });
  });

  it("admin tasdig'i yozuvni ikkinchi hisobga bermaydi (ok, vf)", async () => {
    // Soxta odam ismni yozdi va ariza topshirdi, eski profil ham shu ismni yozdi; keyin haqiqiy advokat o'z raqami bilan o'tdi
    expect((await nameMismatch(8, SOXTA, { name: 'Soxta', username: 'soxta_adv' })).kind).toBe('mismatch');
    await L.startLawyer(8, 'Soxta', 'soxta_adv', 'oila');
    const a = (await L.joinLawyer(8, 0))!;
    await h.db.doc('lawyers/9').set({ tgId: 9, name: 'Eski Profil', username: 'eski9', area: 'oila', region: 'Buxoro', status: 'approved', createdAt: 1 });
    expect((await nameMismatch(9)).kind).toBe('mismatch');
    h.byPhone = vi.fn(ok([SOXTA]));
    expect((await L.verifyByPhone(7, WHO, '998901112233')).kind).toBe('verified');
    expect(await L.decideLawyer(8, 'ok', a.doc.submittedAt)).toMatchObject({ taken: true, changed: false, doc: { status: 'pending' } });
    expect(await L.decideLawyer(9, 'vf', doc('lawyers/9').submittedAt)).toMatchObject({ taken: true, changed: false });
    expect([doc('lawyers/8').verified, doc('lawyers/9').verified, doc('lawyers/9').name]).toEqual([undefined, undefined, 'Eski Profil']);
  });

  it("xato tasdiqlangan hujjat ro'yxatdan chiqarilsa, haqiqiy advokat o'ta oladi", async () => {
    expect((await nameMismatch(8, SOXTA, { name: 'Soxta', username: 'soxta_adv' })).kind).toBe('mismatch');
    await L.startLawyer(8, 'Soxta', 'soxta_adv', 'oila');
    const a = (await L.joinLawyer(8, 0))!;
    expect(await L.decideLawyer(8, 'ok', a.doc.submittedAt)).toMatchObject({ changed: true, doc: { verified: true } });
    h.byPhone = vi.fn(ok([SOXTA]));
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toMatchObject({ kind: 'taken', proven: { holder: 8 } });
    expect(await L.decideLawyer(8, 'off', a.doc.submittedAt)).toMatchObject({ changed: true, doc: { status: 'rejected' } });
    expect((await L.verifyByPhone(7, WHO, '998901112233')).kind).toBe('verified');
  });

  it("umumiy (tuzilma) raqam: ism mos kelsa ham avtomatik tasdiq yo'q — admin qaror qiladi, reyestr raqami ko'rsatilmaydi", async () => {
    const A = rec(601, 'BIRINCHIYEV', 'TESTBEK', ['712223344']);
    const B = rec(602, 'IKKINCHIYEV', 'TESTJON', ['712223344', '907770011']);
    h.byPhone = vi.fn(ok([A, B]));
    expect(await L.verifyByPhone(7, WHO, '+998712223344')).toEqual({ kind: 'ask_name' });
    expect(doc('lawyers/7')).toMatchObject({ phone: '712223344', phoneShared: true });
    h.byName = vi.fn(ok([B]));
    expect(await L.verifyByName(7, 'Ikkinchiyev Testjon')).toMatchObject({ kind: 'mismatch', masked: null, doc: { reg: { id: 602, phoneMatch: false } } });
    const d = doc('lawyers/7');
    expect([d.verified, d.phoneShared, d.phone]).toEqual([undefined, undefined, '712223344']);
    // Raqam bitta advokatniki bo'lsa — belgi qo'yilmaydi
    h.byPhone = vi.fn(ok([]));
    await L.verifyByPhone(8, WHO, '998935556677');
    expect('phoneShared' in doc('lawyers/8')).toBe(false);
  });

  it("Telegram raqami tekshiruv tugagach qolmaydi: urinish tugasa, kutish muddati o'tsa", async () => {
    h.byPhone = vi.fn(ok([]));
    await L.verifyByPhone(7, WHO, '998935556677');
    expect(await L.awaitsName(7)).toBe(true);
    vi.setSystemTime(T0 + 16 * 60_000);
    expect(await L.awaitsName(7)).toBe(false);
    await settle(); // tozalash javobni kutdirmaydi: orqa fonda bajariladi
    expect([doc('lawyers/7').phone, doc('lawyers/7').nameUntil]).toEqual([undefined, undefined]);
    // Urinishlar tugadi: kutish va raqam o'chadi
    await L.verifyByPhone(8, WHO, '998935556677');
    await h.db.doc('lawyers/8').set({ ...doc('lawyers/8'), tryCount: 6 });
    expect(await L.verifyByName(8, 'Soxtayev Testbek')).toEqual({ kind: 'limit' });
    expect([doc('lawyers/8').phone, doc('lawyers/8').nameUntil]).toEqual([undefined, undefined]);
    // Mos kelmagan, admin kutayotgan yozuvning raqami esa qoladi
    await nameMismatch(9);
    expect(doc('lawyers/9').phone).toBe('935556677');
  });

  it("eski advokatlarga xabar faqat reyestr yozuvi yo'qlarga (qo'lda ko'rilayotganlarga emas)", async () => {
    await h.db.doc('lawyers/7').set({ tgId: 7, name: 'Eski Profil', username: 'eski7', status: 'approved', createdAt: 1 });
    await h.db.doc('lawyers/8').set({ tgId: 8, name: 'Eski Profil', username: 'eski8', status: 'approved', createdAt: 1 });
    await nameMismatch(8);
    expect((await L.unverifiedLawyers()).map((l) => l.tgId)).toEqual([7]);
  });
});

describe('yakuniy ko‘rik natijalari bo‘yicha tuzatishlar', () => {
  const DAY = 24 * HOUR;
  const X = { name: 'Soxta', username: 'soxta_adv' };
  /** Raqami reyestrda yo'q odam ismni yozdi: yozuv isbotlanmagan holda saqlanadi */
  const claim = async (id: number, r = SOXTA, who = WHO) => {
    h.byPhone = vi.fn(ok<RegRecord[]>([]));
    expect(await L.verifyByPhone(id, who, '998935556677')).toEqual({ kind: 'ask_name' });
    h.byName = vi.fn(ok([r]));
    expect((await L.verifyByName(id, 'Soxtayev Testbek')).kind).toBe('mismatch');
  };
  /** X ismni yozdi, ariza topshirdi va admin (xato qilib) tasdiqladi */
  const approvedByAdmin = async (id = 8) => {
    await claim(id, SOXTA, X);
    await L.startLawyer(id, 'Soxta', 'soxta_adv', 'oila');
    const a = (await L.joinLawyer(id, 0))!;
    expect(await L.decideLawyer(id, 'ok', a.doc.submittedAt)).toMatchObject({ changed: true, doc: { verified: true, name: 'Soxtayev Testbek' } });
    return a.doc.submittedAt!;
  };
  const byPhone = async (id: number, who = WHO) => {
    h.byPhone = vi.fn(ok([SOXTA]));
    return L.verifyByPhone(id, who, '998901112233');
  };

  it("admin chiqargan (yoki rad etgan) hisobda isbotlanmagan yozuv va belgi qolmaydi: yozuv bo'shaydi, keyingi ariza tekshiruvdan boshlanadi", async () => {
    const stamp = await approvedByAdmin(8);
    expect((await byPhone(7)).kind).toBe('taken');
    const off = (await L.decideLawyer(8, 'off', stamp))!;
    expect(off).toMatchObject({ changed: true, doc: { status: 'rejected', name: 'Advokat' } }); // reyestrdagi ism ham qolmaydi
    expect([off.doc.verified, off.doc.verifiedAt, off.doc.reg]).toEqual([undefined, undefined, undefined]);
    expect((await byPhone(7)).kind).toBe('verified');
    // Bir sutkadan keyin X qaytadi: tekshiruvsiz yo'nalish tanlay olmaydi, hujjati yozuvni band qilmaydi
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.startLawyer(8, 'Soxta', 'soxta_adv', 'oila')).toBe('verify');
    expect(doc('lawyers/8').status).toBe('rejected');
    // Kartada qolgan «Baribir tasdiqlash» X ni reyestr belgisi bilan qaytarmaydi: avval ro'yxatda bo'lgani uchun faqat belgisiz, yashirin profil
    const back = (await L.decideLawyer(8, 're', stamp))!;
    expect(back).toMatchObject({ changed: true, doc: { status: 'approved', name: 'Advokat' } });
    expect(back.doc.verified).toBeUndefined();
    expect(L.showable(back.doc)).toBe(false);
    expect((await L.listLawyers()).map((l) => l.username)).toEqual([]); // 7 hali yo'nalish tanlamagan; 8 yashirin
    // Rad etish (no) ham shunday: kutayotgan arizaning isbotlanmagan yozuvi o'chadi
    await claim(9, rec(502, 'BOSHQAYEV', 'TESTJON', ['907778899']), { name: 'Uchinchi', username: 'uchinchi_adv' });
    await L.startLawyer(9, 'Uchinchi', 'uchinchi_adv', 'oila');
    const p = (await L.joinLawyer(9, 0))!;
    const no = (await L.decideLawyer(9, 'no', p.doc.submittedAt))!;
    expect([no.doc.status, no.doc.reg, no.doc.verified, no.doc.phone, no.doc.name]).toEqual(['rejected', undefined, undefined, undefined, 'Uchinchi']);
  });

  it("telefon bilan tasdiqlangan advokat chiqarilsa belgisi qoladi, lekin qaytarilayotganda yozuv boshqa hisobda band bo'lsa — tasdiqlanmaydi", async () => {
    expect((await byPhone(7)).kind).toBe('verified');
    await L.startLawyer(7, 'Testbek', 'test_adv', 'oila');
    const a = (await L.joinLawyer(7, 0))!;
    expect(a).toMatchObject({ auto: true, doc: { status: 'approved' } });
    const off = (await L.decideLawyer(7, 'off', a.doc.submittedAt))!;
    expect(off.doc).toMatchObject({ status: 'rejected', verified: true, name: 'Soxtayev Testbek', reg: { id: 501, phoneMatch: true } });
    // Shu orada yozuvni boshqa hisob (admin tasdig'i bilan) oldi
    await approvedByAdmin(8);
    expect(await L.decideLawyer(7, 're', a.doc.submittedAt)).toMatchObject({ taken: true, changed: false, doc: { status: 'rejected' } });
    expect(doc('lawyers/7').status).toBe('rejected');
  });

  it("reyestr javobi kutilgan paytda admin tasdiqlab ulgursa: tasdiqlangan hujjatning yozuvi almashmaydi, F.I.Sh. kutish ochilmaydi, raqam saqlanmaydi", async () => {
    const B = rec(502, 'BOSHQAYEV', 'MASHHUR', ['907778899'], { firm: 'Mashhur himoya' });
    // 1) Ism javobi kutilganda
    await claim(8, SOXTA, X);
    await L.startLawyer(8, 'Soxta', 'soxta_adv', 'oila');
    const a = (await L.joinLawyer(8, 0))!;
    expect(await L.verifyByPhone(8, X, '998935556677')).toEqual({ kind: 'ask_name' });
    h.byName = vi.fn(async () => {
      await L.decideLawyer(8, 'ok', a.doc.submittedAt); // admin tugmani shu paytda bosdi
      return { ok: true as const, value: [B] };
    });
    expect(await L.verifyByName(8, 'Boshqayev Mashhur')).toMatchObject({ kind: 'verified', doc: { reg: { id: 501 } } });
    expect(doc('lawyers/8')).toMatchObject({ status: 'approved', verified: true, name: 'Soxtayev Testbek', reg: { id: 501 } });
    expect(doc('lawyers/8').phone).toBeUndefined();
    // 2) Telefon javobi kutilganda
    await claim(9, B, { name: 'Uchinchi', username: 'uchinchi_adv' });
    await L.startLawyer(9, 'Uchinchi', 'uchinchi_adv', 'oila');
    const c = (await L.joinLawyer(9, 0))!;
    h.byPhone = vi.fn(async () => {
      await L.decideLawyer(9, 'ok', c.doc.submittedAt);
      return { ok: true as const, value: [] as RegRecord[] };
    });
    expect(await L.verifyByPhone(9, WHO, '998931112244')).toMatchObject({ kind: 'verified', doc: { reg: { id: 502 } } });
    const d = doc('lawyers/9');
    expect([d.verified, d.phone, d.nameUntil, d.reg.id]).toEqual([true, undefined, undefined, 502]);
    expect(await L.awaitsName(9)).toBe(false);
  });

  it("tashlab ketilgan tekshiruvning raqami qolmaydi: odam botga qaytmasa ham kutish muddatidan keyin, yuborilmagan arizaniki — 7 kundan keyin o'chadi", async () => {
    h.byPhone = vi.fn(ok<RegRecord[]>([]));
    await L.verifyByPhone(7, WHO, '998935556677'); // F.I.Sh. so'raldi, odam ketib qoldi
    await claim(8, SOXTA, X); // mos kelmadi, yo'nalish tanlanmadi — qoralama
    await claim(9, rec(502, 'BOSHQAYEV', 'TESTJON', []), { name: 'Uchinchi', username: 'uchinchi_adv' });
    await L.startLawyer(9, 'Uchinchi', 'uchinchi_adv', 'oila');
    await L.joinLawyer(9, 0); // ariza yuborildi: raqam admin qarorigacha turadi
    expect(doc('lawyers/8')).toMatchObject({ phone: '935556677', phoneUntil: T0 + 7 * DAY });
    expect('phoneUntil' in doc('lawyers/9')).toBe(false);
    expect(await sweepStalePhones()).toBe(0); // muddat o'tmagan
    vi.setSystemTime(T0 + 30 * 60_000);
    expect(await sweepStalePhones()).toBe(1);
    expect([doc('lawyers/7').phone, doc('lawyers/7').nameUntil]).toEqual([undefined, undefined]);
    expect(doc('lawyers/8').phone).toBe('935556677');
    vi.setSystemTime(T0 + 8 * DAY);
    expect(await sweepStalePhones()).toBe(1);
    expect([doc('lawyers/8').phone, doc('lawyers/8').phoneUntil, doc('lawyers/8').reg.id]).toEqual([undefined, undefined, 501]);
    expect(doc('lawyers/9').phone).toBe('935556677'); // adminlar ko'rayotgan ariza
    expect(await sweepStalePhones()).toBe(0);
    // Boshqa odamning oddiy xabari ham tozalashni ishga tushiradi (awaitsName har bir ismga o'xshash matn oldida turadi)
    await L.verifyByPhone(11, WHO, '998935550011');
    vi.setSystemTime(T0 + 9 * DAY);
    expect(await L.awaitsName(404)).toBe(false);
    await settle();
    expect([doc('lawyers/11').phone, doc('lawyers/11').nameUntil]).toEqual([undefined, undefined]);
  });

  it("«Baribir tasdiqlash» tekshiruvsiz yangi odamni qo'shmaydi: reyestr yozuvisiz faqat avval ro'yxatda bo'lgan qaytariladi", async () => {
    const never = { tgId: 8, name: 'Hech Qachon', username: 'hech_adv', area: 'oila', region: 'Buxoro', status: 'rejected', createdAt: 1, decidedAt: T0 - 3 * DAY };
    await h.db.doc('lawyers/8').set(never);
    expect(await L.decideLawyer(8, 're')).toMatchObject({ changed: false, doc: { status: 'rejected' } });
    expect(doc('accounts/8')).toBeUndefined(); // PRO sovg'asi ham yo'q
    await h.db.doc('lawyers/9').set({ ...never, tgId: 9, name: 'Eski Advokat', lastLeadAt: T0 - 5 * DAY });
    const back = (await L.decideLawyer(9, 're'))!;
    expect(back).toMatchObject({ changed: true, doc: { status: 'approved', name: 'Eski Advokat' } });
    expect(back.doc.verified).toBeUndefined();
    // Navbat belgisi (lastLeadAt) kiritilishidan oldin qo'shilgan, hali so'rov olmagan eski advokat: admin adashib chiqarsa, qaytara oladi —
    // ro'yxatdan chiqarishning o'zi «ro'yxatda bo'lgan» belgisini qo'yadi
    await h.db.doc('lawyers/10').set({ tgId: 10, name: 'Eski Profil', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'approved', createdAt: 1 });
    expect(await L.decideLawyer(10, 'off')).toMatchObject({ changed: true, doc: { status: 'rejected', lastLeadAt: T0 } });
    expect(await L.decideLawyer(10, 're')).toMatchObject({ changed: true, doc: { status: 'approved', name: 'Eski Profil' } });
  });

  it("un: ro'yxatdagi advokatning isbotlanmagan yozuvi bekor qilinadi — ro'yxatdagi o'rni, navbati va PRO o'zgarmaydi", async () => {
    const legacy = { tgId: 7, name: 'Eski Profil', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'approved', createdAt: 1, decidedAt: T0 - HOUR, lastLeadAt: T0 - HOUR, leadsSent: 4 };
    await h.db.doc('lawyers/7').set(legacy);
    expect(await L.decideLawyer(7, 'un')).toMatchObject({ changed: false }); // yozuv yo'q
    await claim(7);
    const stamp = doc('lawyers/7').submittedAt;
    const r = (await L.decideLawyer(7, 'un', stamp))!;
    expect(r).toMatchObject({ changed: true, gifted: false, doc: { ...legacy, name: 'Eski Profil' } });
    expect([r.doc.reg, r.doc.phone, r.doc.verified]).toEqual([undefined, undefined, undefined]);
    expect(doc('accounts/7')).toBeUndefined();
    expect((await L.unverifiedLawyers()).map((l) => l.tgId)).toEqual([7]); // yana «tekshirilmagan»: qayta urina oladi
  });

  it("bitta yozuv — bitta hisob: shu ismni yozib ko'rgan 20 ta hujjat tasdiqlangan egasini yashirmaydi", async () => {
    const dummy = (id: number) => ({ tgId: id, name: 'Qiziquvchan', username: `q_${id}`, status: 'draft', createdAt: 1, reg: { id: 501, name: 'Soxtayev Testbek', fullName: 'x', phoneMatch: false } });
    for (let i = 0; i < 20; i++) await h.db.doc(`lawyers/${1000100 + i}`).set(dummy(1000100 + i));
    expect((await byPhone(9990001)).kind).toBe('verified'); // ID tartibida oxirida turadi
    expect(await L.regTakenByOther(h.db, 1000121, 501)).toBe(true);
    expect(await L.regHolder(h.db, 1000121, 501)).toBe(9990001);
    expect((await byPhone(1000121, { name: 'Yigirma Birinchi', username: 'yb_adv' })).kind).toBe('taken');
  });

  it("ro'yxatdagi advokatning raqami mos kelgan yozuvda litsenziya faol emas: bu holat qaytadi (bot adminlarga xabar beradi)", async () => {
    await h.db.doc('lawyers/7').set({ tgId: 7, name: 'Eski Profil', username: 'eski_adv', area: 'oila', region: 'Buxoro', status: 'approved', createdAt: 1 });
    h.byPhone = vi.fn(ok([{ ...SOXTA, licensed: false }]));
    expect(await L.verifyByPhone(7, WHO, '998901112233')).toEqual({ kind: 'unlicensed', listed: true, fullName: 'Soxtayev Testbek Soxtaota o‘g‘li' });
    expect(await L.verifyByPhone(8, WHO, '998901112233')).toEqual({ kind: 'unlicensed' }); // ro'yxatda bo'lmagan odam — oddiy javob
  });

  it("admin ro'yxati: yozuvi qaror kutayotgan ro'yxatdagi advokat oxirgi o'ntalikka sig'masa ham chiqadi", async () => {
    for (let i = 0; i < 12; i++) await h.db.doc(`lawyers/${100 + i}`).set({ tgId: 100 + i, name: 'Yangi Advokat', username: `y_${i}`, status: 'approved', createdAt: 1, decidedAt: T0 - i });
    await h.db.doc('lawyers/7').set({ tgId: 7, name: 'Eski Profil', username: 'eski_adv', status: 'approved', createdAt: 1, decidedAt: 5 });
    await claim(7);
    const list = await L.adminLawyers(10);
    expect(list).toHaveLength(11);
    expect(list[0].tgId).toBe(7);
  });

  it("showable: qisqa, lekin to'liq ism-familiya ham ko'rinadi; bosh harflar va bitta qisqa so'z — yo'q", () => {
    for (const name of ['Kim Lev', 'Li Ira', 'Ким Лев', 'Xo Min']) expect(L.showable({ name }), name).toBe(true);
    for (const name of ['A.C', 'Г И', 'O.F.O', 'Бек', 'Li', 'A Li']) expect(L.showable({ name }), name).toBe(false);
  });
});
