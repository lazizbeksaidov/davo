// Reyestr bo'yicha tekshiruvning ro'yxat, so'rovlar va kabinetga ta'siri: tasdiqlangan advokat oldin, yashirin profil so'rov olmaydi,
// kabinetda shaxsiy maydonlar yo'q, fuqaroga to'g'ri gap aytiladi, ochiq ro'yxatga ortiqcha maydon chiqmaydi.
// `showable` — lawyers.ts dagi shartnoma; bu yerda soxtasi: faqat «A.C» va «Г И» yashirin (haqiqiy qoida lawyers.ts sinovlarida).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import type { LawyerDoc, LawyerReg } from '../src/server/lawyers';

const h = vi.hoisted(() => ({
  db: null as any,
  sent: [] as { method: string; body: Record<string, any> }[],
  list: [] as Record<string, unknown>[],
}));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => h.db,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
  incrementWindow: async () => null,
  recordEvent: async () => {},
}));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    return { ok: true };
  },
}));
vi.mock('../src/server/lawyers.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/lawyers')>()),
  showable: (l: { name: string; verified?: boolean }) => l.verified === true || !['A.C', 'Г И'].includes(l.name),
  listLawyers: async () => h.list,
}));

const L = await import('../src/server/leads');
const F = await import('../src/server/lead-flow');
const api = await import('../api/lawyers');

const T0 = Date.UTC(2026, 11, 19, 6);
const reg = (extra: Partial<LawyerReg> = {}): LawyerReg => ({
  id: 4501,
  name: 'Qodirov Javlon',
  fullName: 'Qodirov Javlon Baxtiyor o‘g‘li',
  licNumber: 'LIC-000777',
  since: '2019-03-01',
  licType: 'Advokatlik faoliyati',
  firm: '«Adolat-Test» advokatlik byurosi',
  region: 'Toshkent shahri',
  district: 'Yunusobod',
  phoneMatch: true,
  at: T0,
  ...extra,
});
const lawyer = (tgId: number, extra: Partial<LawyerDoc> = {}): LawyerDoc => ({ tgId, name: `Advokat Sinov`, username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra });
const add = async (...list: LawyerDoc[]) => {
  for (const l of list) await h.db.doc(`lawyers/${l.tgId}`).set(l);
};
const ids = (list: { tgId: number }[]) => list.map((l) => l.tgId);

beforeEach(() => {
  h.db = fakeDb();
  h.sent.length = 0;
  h.list = [];
  process.env.ADMIN_TG_ID = '900';
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('advokat tanlash (pickLawyers): tasdiqlangan oldin, yashirin profil chetda', () => {
  const zero = () => 0;
  it('yo‘nalish ichida avval tasdiqlanganlar, keyin hudud va navbat; yashirin profil tanlanmaydi', () => {
    const list = [
      lawyer(1, { region: 'Buxoro', lastLeadAt: 1 }),
      lawyer(2, { lastLeadAt: 2 }),
      lawyer(3, { verified: true, region: 'Buxoro', lastLeadAt: 9 }),
      lawyer(4, { name: 'A.C', lastLeadAt: 0 }),
      lawyer(5, { verified: true, lastLeadAt: 5 }),
      lawyer(6, { area: 'oila', verified: true }),
    ];
    expect(ids(L.pickLawyers(list, { area: 'mehnat', region: 'Toshkent shahri', exclude: [] }, 5, zero))).toEqual([5, 3, 2, 1]);
    expect(ids(L.pickLawyers(list, { area: 'mehnat', region: null, exclude: [5] }, 2, zero))).toEqual([3, 1]);
  });

  it("hudud tasdiqdan ustun emas: har bir daraja (tasdiqlangan / tekshirilmagan) ichida avval shu hududdagilar — ular kamroq kutgan bo'lsa ham", () => {
    const list = [
      lawyer(1, { region: 'Buxoro', lastLeadAt: 9 }),
      lawyer(2, { lastLeadAt: 1 }),
      lawyer(3, { verified: true, region: 'Buxoro', lastLeadAt: 8 }),
      lawyer(4, { verified: true, lastLeadAt: 2 }),
      lawyer(5, { verified: true, region: 'Buxoro', lastLeadAt: 7 }),
    ];
    const pick = (region: string | null, n = 5) => ids(L.pickLawyers(list, { area: 'mehnat', region, exclude: [] }, n, zero));
    // Tasdiqlanganlar: Buxorodagilar (5, 3) eng uzoq kutgan 4 dan oldin; keyin tekshirilmaganlar — yana Buxorodagisi oldin
    expect(pick('Buxoro')).toEqual([5, 3, 4, 1, 2]);
    // Uchta joy: tekshirilmagan buxorolik advokat boshqa hududdagi tasdiqlangan advokatdan o'tib ketmaydi
    expect(pick('Buxoro', 3)).toEqual([5, 3, 4]);
    // Hududsiz, advokati yo'q hudud va ro'yxatda yo'q hudud — bir xil: har darajada faqat navbat
    for (const region of [null, 'Xorazm', 'Mars']) expect(pick(region)).toEqual([4, 5, 3, 2, 1]);
  });

  it('yo‘nalishda bo‘sh advokat qolmasa — qolganlar ichida ham tasdiqlangan oldin, yashirin profil baribir chetda', () => {
    const list = [lawyer(1, { area: 'oila', lastLeadAt: 1 }), lawyer(2, { area: 'oila', name: 'Г И' }), lawyer(3, { area: 'oila', verified: true, lastLeadAt: 7 }), lawyer(4, { name: 'A.C' })];
    expect(ids(L.pickLawyers(list, { area: 'mehnat', region: null, exclude: [] }, 3, zero))).toEqual([3, 1]); // 4 — yo'nalishda yagona, lekin yashirin
    expect(ids(L.pickLawyers([lawyer(4, { name: 'A.C', verified: true })], { area: 'mehnat', region: null, exclude: [] }))).toEqual([4]); // tasdiqlangan — har doim ko'rinadi
  });

  it("yashirin advokatga yangi so'rov ham, kutib turgan so'rov ham bormaydi", async () => {
    await add(lawyer(1, { name: 'A.C' }), lawyer(2));
    const made = await L.createLead({ tgId: 5001, name: 'Malika Sobirova', username: 'malika_s', lang: 'uz', area: 'mehnat', text: 'Oylik berilmadi' });
    expect(ids(made.lawyers)).toEqual([2]);
    expect(await L.claimWaiting(1)).toEqual([]); // so'rovlar o'qilmaydi ham
  });

  it("o'zgarishdan oldin yashirin profilga yuborilgan so'rovni u qabul qila olmaydi", async () => {
    await add(lawyer(1), lawyer(2));
    const made = await L.createLead({ tgId: 5001, name: 'Malika Sobirova', username: 'malika_s', lang: 'uz', area: 'mehnat', text: 'Oylik berilmadi' });
    expect(ids(made.lawyers).sort()).toEqual([1, 2]);
    // Shundan keyin profil yashirin bo'lib qoldi (ism «A.C»)
    await h.db.doc('lawyers/1').set(lawyer(1, { name: 'A.C' }));
    // U advokat, faqat avval tasdiqlashi kerak: «advokat emassiz» emas (ilova shu javobda kabinetni yopib qo'yardi)
    expect(await L.takeLead(made.lead!.id, 1)).toEqual({ result: 'hidden' });
    expect((await L.takeLead(made.lead!.id, 5001)).result).toBe('not_lawyer'); // advokat bo'lmagan odam — avvalgidek
    expect((await L.takeLead(made.lead!.id, 2)).result).toBe('ok');
  });
});

describe('kabinet profili', () => {
  const profile = async (extra: Partial<LawyerDoc>) => {
    await add(lawyer(1, extra));
    return (await L.cabinetOf(1))!.profile;
  };
  const PRIVATE = ['phone', 'licNumber', 'LIC-000777', '998901112233', 'tryCount', 'tryDay', '"reg"', 'phoneMatch', 'nameUntil', '4501'];
  const clean = (p: object) => {
    for (const s of PRIVATE) expect(JSON.stringify(p)).not.toContain(s);
  };
  const hidden = { tryDay: '2026-12-19', tryCount: 2 };

  it('tasdiqlangan: reyestr ma’lumoti bor, shaxsiy maydonlar yo‘q', async () => {
    const p = await profile({ name: 'Qodirov Javlon', verified: true, verifiedAt: T0, reg: reg(), ...hidden });
    expect(p).toEqual({
      name: 'Qodirov Javlon',
      username: 'adv_1',
      area: 'mehnat',
      region: 'Toshkent shahri',
      verified: true,
      hidden: false,
      review: false,
      fullName: 'Qodirov Javlon Baxtiyor o‘g‘li',
      firm: '«Adolat-Test» advokatlik byurosi',
      licType: 'Advokatlik faoliyati',
      since: '2019-03-01',
    });
    clean(p);
  });

  it("tasdiqlangan, reyestrda tuzilma va sana yo'q: bo'sh maydonlar qo'shilmaydi", async () => {
    const p = await profile({ verified: true, reg: reg({ firm: null, since: null, licType: ' ' }) });
    expect(p).toMatchObject({ verified: true, fullName: 'Qodirov Javlon Baxtiyor o‘g‘li' });
    expect(['firm', 'since', 'licType'].filter((k) => k in p)).toEqual([]);
  });

  it("eski tartibda qo'shilgan (reyestrsiz): ko'rinadi, tekshiruvda emas, reyestr ma'lumoti yo'q", async () => {
    expect(await profile({})).toEqual({ name: 'Advokat Sinov', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: false, hidden: false, review: false });
  });

  it("telefon mos kelmagan (admin qarori kutilyapti): review, reyestr ma'lumoti va telefon chiqmaydi", async () => {
    const p = await profile({ reg: reg({ phoneMatch: false }), phone: '998901112233', ...hidden });
    expect(p).toEqual({ name: 'Advokat Sinov', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: false, hidden: false, review: true });
    clean(p);
  });

  it("ismi yaroqsiz va tasdiqlanmagan: hidden; tasdiqlangach — ko'rinadi", async () => {
    expect(await profile({ name: 'A.C' })).toMatchObject({ verified: false, hidden: true, review: false });
    expect(await profile({ name: 'A.C', verified: true, reg: reg() })).toMatchObject({ verified: true, hidden: false });
  });
});

describe('fuqaroga: advokat topildi', () => {
  const accept = async (lang: 'uz' | 'ru' | 'en', extra: Partial<LawyerDoc>) => {
    await add(lawyer(1, extra));
    const { lead } = await F.submitLead({ tgId: 5001, name: 'Malika Sobirova', username: 'malika_s', lang, area: 'mehnat', text: 'Oylik berilmadi' });
    h.sent.length = 0;
    expect(await F.acceptLead(lead.id, 1)).toMatchObject({ result: 'ok' });
    return h.sent.find((m) => m.body.chat_id === 5001)!.body.text as string;
  };
  const verified = { name: 'Qodirov Javlon', verified: true, verifiedAt: T0, reg: reg() };

  it.each([
    ['uz', "✅ Reyestr bo'yicha tasdiqlangan: advokat Adliya vazirligi reyestrida Qodirov Javlon Baxtiyor o‘g‘li («Adolat-Test» advokatlik byurosi) nomi bilan qayd etilgan, tekshiruv paytida litsenziyasi amalda edi.", "oldindan pul o'tkazmang"],
    ['ru', '✅ Проверен по реестру Минюста: в реестре значится как Qodirov Javlon Baxtiyor o‘g‘li («Adolat-Test» advokatlik byurosi), на момент проверки лицензия действовала.', 'не переводите деньги заранее'],
    ['en', '✅ Verified in the Ministry of Justice registry: listed as Qodirov Javlon Baxtiyor o‘g‘li («Adolat-Test» advokatlik byurosi), with a licence that was active at the time of the check.', 'do not pay in advance'],
  ] as const)('tasdiqlangan advokat (%s): reyestrdagi ism, faol litsenziya, tuzilma; oldindan to‘lamaslik maslahati qoladi', async (lang, line, advice) => {
    const text = await accept(lang, verified);
    expect(text).toContain('<b>Qodirov Javlon</b> (@adv_1)');
    expect(text).toContain(`\n\n${line}`);
    expect(text).toContain(advice);
    expect(text).not.toContain('⚠️');
    for (const s of ['LIC-000777', '4501']) expect(text).not.toContain(s);
  });

  it.each([
    ['uz', "⚠️ Davo advokatlik guvohnomasini tekshirmaydi"],
    ['ru', '⚠️ Davo не проверяет адвокатское удостоверение'],
    ['en', "⚠️ Davo does not check the lawyer's licence"],
  ] as const)('tekshirilmagan advokat (%s): odatdagi ogohlantirish; eski ismdagi bezak tozalanadi', async (lang, warn) => {
    const text = await accept(lang, { name: '★ Advokat_Sinov ★' });
    expect(text).toContain('<b>Advokat Sinov</b> (@adv_1)');
    expect(text).toContain(warn);
    expect(text).not.toMatch(/Reyestr bo'yicha|Проверен по реестру|Verified in the/);
  });

  it("tuzilmasi yo'q tasdiqlangan advokat: qavs chiqmaydi; telefon mos kelmagan (admin hali tasdiqlamagan) — ogohlantirish", async () => {
    expect(await accept('uz', { ...verified, reg: reg({ firm: null }) })).toContain("reyestrida Qodirov Javlon Baxtiyor o‘g‘li nomi bilan");
    h.db = fakeDb();
    expect(await accept('uz', { reg: reg({ phoneMatch: false }) })).toContain('⚠️ Davo advokatlik guvohnomasini tekshirmaydi');
  });
});

describe("/api/lawyers: ochiq ro'yxat", () => {
  it('kartochkada faqat ruxsat etilgan maydonlar: verified va firm faqat tasdiqlanganda; shaxsiy maydon chiqmaydi', async () => {
    h.list = [
      { name: 'Qodirov Javlon', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: true, firm: '«Adolat-Test» advokatlik byurosi', phone: '998901112233', reg: reg(), tgId: 1 },
      { name: 'Sobirov Anvar', username: 'adv_2', area: 'oila', region: 'Buxoro', verified: true, firm: '' },
      { name: 'Advokat Sinov', username: 'adv_3', area: 'mehnat', region: 'Buxoro', verified: false, firm: 'Soxta firma', tryCount: 3 },
    ];
    const res = await api.GET(new Request('https://example.test/api/lawyers', { headers: { 'x-forwarded-for': '203.0.113.200' } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      lawyers: [
        { name: 'Qodirov Javlon', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: true, firm: '«Adolat-Test» advokatlik byurosi' },
        { name: 'Sobirov Anvar', username: 'adv_2', area: 'oila', region: 'Buxoro', verified: true },
        { name: 'Advokat Sinov', username: 'adv_3', area: 'mehnat', region: 'Buxoro' },
      ],
    });
    for (const s of ['998901112233', 'LIC-000777', 'phone', '"reg"', 'tgId', 'tryCount', 'Soxta']) expect(JSON.stringify(body)).not.toContain(s);
  });
});
