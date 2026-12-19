// Adliya vazirligi reyestri bilan ishlash (src/server/registry.ts): tarmoqqa chiqilmaydi — reyestr javobi soxtalashtiriladi.
// Bu yerdagi hamma ism va raqam o'ylab topilgan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findByName, findByPhone, maskPhone, nameTokens, nationalNumber, prettyFullName, prettyName, toRecord } from '../src/server/registry';

const raw = (over: Record<string, unknown> = {}) => ({
  id: 1,
  fullName: 'KARIMOV AZIZ ANVAROVICH',
  lastName: 'KARIMOV',
  firstName: 'AZIZ',
  parentName: 'ANVAROVICH',
  status: 'LICENSED',
  regNumber: '1234567890123',
  beginDate: '05-03-2021',
  licenseTypeNameLt: 'Jinoyat ishlari',
  contragentName: 'ADOLAT',
  regionParentNameLt: 'Toshkent shahri',
  regionNameLt: 'Yunusobod tumani',
  phone: '+998901112233',
  mobilePhone: '998 (90) 111-22-33',
  ...over,
});

const reply = (list: unknown[], total = list.length, status = 200) => new Response(JSON.stringify({ list, total, manCount: 0, femaleCount: 0 }), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
/** Reyestrga yuborilgan qidiruv so'zlari, tartib bilan */
const queries = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])).searchParams.get('search'));

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('nationalNumber', () => {
  it('har xil yozilgan raqamni 9 xonaga keltiradi', () => {
    expect(nationalNumber('+998 (90) 111-22-33')).toBe('901112233');
    expect(nationalNumber('998901112233')).toBe('901112233');
    expect(nationalNumber('901112233')).toBe('901112233');
    expect(nationalNumber(998901112233)).toBe('901112233');
  });
  it("to'ldirilmagan, chet el va chala raqamni qabul qilmaydi", () => {
    expect(nationalNumber('+998 00 000-00-00')).toBeNull();
    expect(nationalNumber('+998 99 999-99-99')).toBeNull();
    expect(nationalNumber('+7 999 123 45 67')).toBeNull();
    expect(nationalNumber('+998 90 111 22 3')).toBeNull();
    expect(nationalNumber('')).toBeNull();
    expect(nationalNumber(null)).toBeNull();
    expect(nationalNumber({})).toBeNull();
  });
});

describe('toRecord', () => {
  it('reyestr yozuvidan kerakli maydonlarni oladi', () => {
    expect(toRecord(raw())).toEqual({
      id: 1,
      fullName: 'KARIMOV AZIZ ANVAROVICH',
      last: 'KARIMOV',
      first: 'AZIZ',
      middle: 'ANVAROVICH',
      licensed: true,
      licNumber: '1234567890123',
      since: '2021-03-05',
      licType: 'Jinoyat ishlari',
      firm: 'ADOLAT',
      region: 'Toshkent shahri',
      district: 'Yunusobod tumani',
      phones: ['901112233'],
    });
  });
  it('faqat LICENSED holati — faol litsenziya', () => {
    expect(toRecord(raw({ status: 'STOPPED' }))?.licensed).toBe(false);
    expect(toRecord(raw({ status: undefined }))?.licensed).toBe(false);
    expect(toRecord(raw({ status: 'licensed' }))?.licensed).toBe(false);
  });
  it("ikkala maydondagi raqamlarni yig'adi, to'ldirilmaganini tashlaydi", () => {
    expect(toRecord(raw({ phone: '+998000000000', mobilePhone: '+998 00 000-00-00' }))?.phones).toEqual([]);
    expect(toRecord(raw({ phone: '+998901112233', mobilePhone: '90 555-44-33, 71 200-10-20' }))?.phones).toEqual(['901112233', '905554433', '712001020']);
    expect(toRecord(raw({ phone: null, mobilePhone: null }))?.phones).toEqual([]);
  });
  it("ismi yoki raqami yo'q yozuvni tashlaydi; bo'sh maydonlar null bo'ladi", () => {
    expect(toRecord(raw({ id: '7' }))).toBeNull();
    expect(toRecord(raw({ lastName: '' }))).toBeNull();
    expect(toRecord(null)).toBeNull();
    expect(toRecord('x')).toBeNull();
    const r = toRecord(raw({ contragentName: ' ', beginDate: '2021-03-05', regNumber: null, fullName: '' }));
    expect(r).toMatchObject({ firm: null, since: null, licNumber: '', fullName: 'KARIMOV AZIZ ANVAROVICH' });
  });
});

describe('findByPhone', () => {
  /**
   * Soxta reyestr haqiqiysi kabi qidiradi: so'rovdagi har bir so'z yozuvning xom matnida (ism va telefon maydonlari, qanday yozilgan
   * bo'lsa shunday) bo'lak sifatida uchrashi kerak. `down` — shu so'rovlarga javob bermaydi
   */
  const registry = (rows: Record<string, unknown>[], down: string[] = []) =>
    fetchMock.mockImplementation(async (url: string) => {
      const q = new URL(String(url)).searchParams.get('search') || '';
      if (down.includes(q)) throw new Error('timeout');
      const hay = (r: Record<string, unknown>) => `${r.fullName} ${r.phone ?? ''} ${r.mobilePhone ?? ''}`.toUpperCase();
      return reply(rows.filter((r) => q.toUpperCase().split(/\s+/).every((w) => hay(r).includes(w))));
    });
  const ids = async (phone: string) => {
    const r = await findByPhone(phone);
    return r.ok ? r.value.map((x) => x.id).sort() : null;
  };

  it("raqamni hamma ko'rinishda so'raydi va faqat shu raqam yozilgan advokatni qaytaradi", async () => {
    registry([raw(), raw({ id: 2, phone: '+998909990011', mobilePhone: '+998909990011' })]);
    const r = await findByPhone('+998 90 111 22 33');
    expect(r).toEqual({ ok: true, value: [expect.objectContaining({ id: 1 })] });
    expect(queries()).toEqual(['901112233', '111-22-33', '1112233', '111 22 33']);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.startsWith('https://api.e-advokat.uz/')).toBe(true);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ page: 0, limit: 100 });
  });
  it("faqat chiziqchali ko'rinishda saqlangan raqamni ham topadi", async () => {
    registry([raw({ phone: '', mobilePhone: '998 (90) 111-22-33' })]);
    expect(await ids('998901112233')).toEqual([1]);
  });
  it("umumiy raqam ikki advokatda ikki xil yozilgan bo'lsa ham ikkalasi qaytadi — birinchi topilganda to'xtab, «yagona» deb bo'lmaydi", async () => {
    const office = (id: number, phone: string) => raw({ id, fullName: `XODIM ${id}`, phone, mobilePhone: null });
    // Yaxlit + chiziqchali (asosiy ko'rinishlar)
    registry([office(1, '+998712223344'), office(2, '998 (71) 222-33-44')]);
    expect(await ids('+998712223344')).toEqual([1, 2]);
    // Yaxlit + probel bilan; ikkalasi ham probel bilan; qavsli kod + yaxlit yetti raqam
    registry([office(1, '+998712223344'), office(2, '+998 71 222 33 44')]);
    expect(await ids('+998712223344')).toEqual([1, 2]);
    registry([office(1, '+998 71 222 33 44'), office(2, '71 222 33 44')]);
    expect(await ids('+998712223344')).toEqual([1, 2]);
    registry([office(1, '(71) 2223344'), office(2, '998 (71) 222-33-44')]);
    expect(await ids('+998712223344')).toEqual([1, 2]);
    // Boshqa operator kodidagi o'xshash raqam aralashmaydi
    registry([office(1, '+998712223344'), office(2, '+998 90 222 33 44')]);
    expect(await ids('+998712223344')).toEqual([1]);
  });
  it("asosiy so'rov sahifaga sig'masa — natija to'liq emas (partial); qo'shimcha so'rovlar javob bermasa asosiy natija qoladi", async () => {
    fetchMock.mockImplementation(async (url: string) => (new URL(String(url)).searchParams.get('search') === '901112233' ? reply([raw()], 240) : reply([])));
    expect(await findByPhone('901112233')).toEqual({ ok: true, value: [expect.objectContaining({ id: 1 })], partial: true });
    // Yaroqsiz deb tashlangan yozuv «sig'madi» degani emas
    fetchMock.mockImplementation(async () => reply([raw(), raw({ id: 'x' })]));
    expect((await findByPhone('901112233')) as { partial?: boolean }).not.toHaveProperty('partial');
    registry([raw()], ['1112233', '111 22 33']);
    expect(await findByPhone('901112233')).toEqual({ ok: true, value: [expect.objectContaining({ id: 1 })] });
    // Asosiy ko'rinishlardan biri javob bermasa — «topilmadi» ham, «yagona» ham emas
    registry([raw()], ['111-22-33']);
    expect(await findByPhone('901112233')).toEqual({ ok: false });
  });
  it("bitta yozuv bir necha so'rovda (yoki bitta javobda ikki marta) qaytsa ham bitta advokat: yozuv raqami (id) bo'yicha birlashtiriladi", async () => {
    const one = raw({ id: 21, phone: '+998901112233' });
    registry([one, one, raw({ id: 22, phone: '+998935550000', mobilePhone: '' })]);
    const found = await findByPhone('998901112233');
    expect(found).toMatchObject({ ok: true, value: [{ id: 21 }] });
    expect(found.ok && found.partial).toBeFalsy();
  });

  it("ikkala so'rovda ham bo'lmasa — bo'sh ro'yxat (reyestr javob bergan)", async () => {
    fetchMock.mockImplementation(async () => reply([]));
    expect(await findByPhone('901112233')).toEqual({ ok: true, value: [] });
  });
  it("litsenziyasi faol bo'lmagan yozuvni ham qaytaradi (qaror chaqiruvchida)", async () => {
    registry([raw({ status: 'STOPPED' })]);
    const r = await findByPhone('901112233');
    expect(r.ok && r.value[0].licensed).toBe(false);
  });
  it("O'zbekiston raqami bo'lmasa reyestrga so'rov yubormaydi", async () => {
    expect(await findByPhone('+7 999 123 45 67')).toEqual({ ok: true, value: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('reyestr javob bermasa — ok: false (topilmadi emas)', async () => {
    const always = (make: () => Response) => fetchMock.mockReset().mockImplementation(async () => make());
    fetchMock.mockImplementation(async () => Promise.reject(new Error('timeout')));
    expect(await findByPhone('901112233')).toEqual({ ok: false });
    always(() => reply([], 0, 500));
    expect(await findByPhone('901112233')).toEqual({ ok: false });
    always(() => new Response('<html>', { status: 200 }));
    expect(await findByPhone('901112233')).toEqual({ ok: false });
    always(() => new Response(JSON.stringify({ message: 'x' }), { status: 200 }));
    expect(await findByPhone('901112233')).toEqual({ ok: false });
    // Bitta asosiy so'rov bo'sh, ikkinchisi xato: «topilmadi» deb bo'lmaydi
    registry([], ['111-22-33']);
    expect(await findByPhone('901112233')).toEqual({ ok: false });
  });
  it("reyestr satrlari kesiladi: buzuq (juda uzun) yozuv xabarni Telegram chegarasidan oshirmaydi", () => {
    const long = 'A'.repeat(5000);
    const r = toRecord(raw({ contragentName: long, licenseTypeNameLt: long, regionParentNameLt: long, regionNameLt: long, regNumber: long, fullName: long, parentName: long }))!;
    expect([r.firm!.length, r.licType!.length, r.region!.length, r.district!.length, r.licNumber.length, r.middle.length]).toEqual([120, 120, 60, 60, 40, 60]);
    expect(r.fullName.length).toBeLessThanOrEqual(190);
    expect(prettyFullName(r).length).toBeLessThanOrEqual(90);
  });
});

describe('nameTokens', () => {
  it("apostrofni bitta ko'rinishga keltiradi, kirillni lotinga o'giradi", () => {
    expect(nameTokens("Tog'ayeva Dilnoza")).toEqual(['TOG‘AYEVA', 'DILNOZA']);
    expect(nameTokens('Togʻayeva  dilnoza ')).toEqual(['TOG‘AYEVA', 'DILNOZA']);
    expect(nameTokens('Тоғаева Дилноза')).toEqual(['TOG‘AYEVA', 'DILNOZA']);
    expect(nameTokens('Елена Шоҳруҳ Ўткир')).toEqual(['YELENA', 'SHOHRUH', 'O‘TKIR']);
    expect(nameTokens('Karimov Aziz 123 @x')).toEqual(['KARIMOV', 'AZIZ', 'X']);
    expect(nameTokens(42)).toEqual([]);
  });
});

describe('findByName', () => {
  const toga = raw({ id: 5, fullName: 'TOG‘AYEVA DILNOZA SADIR QIZI', lastName: 'TOG‘AYEVA', firstName: 'DILNOZA', parentName: 'SADIR QIZI' });

  it('apostrof qanday yozilganidan qat\u2019i nazar topadi: reyestrga apostrofsiz bo\u2019laklar yuboriladi', async () => {
    for (const typed of ["Tog'ayeva Dilnoza", 'Togʻayeva Dilnoza', 'Togayeva Dilnoza', 'Dilnoza Tog‘ayeva', 'Тоғаева Дилноза']) {
      fetchMock.mockReset().mockResolvedValueOnce(reply([toga]));
      const r = await findByName(typed);
      expect(r.ok && r.value.map((x) => x.id), typed).toEqual([5]);
      expect(queries().length, typed).toBe(1);
      expect(queries()[0], typed).not.toMatch(/[‘’ʻ']/);
      expect(new Set(queries()[0]!.split(' ')), typed).toEqual(new Set(['AYEVA', 'DILNO']));
    }
  });
  it("familiya va ism to'liq mos kelishi shart: o'xshash yozuv qabul qilinmaydi", async () => {
    fetchMock.mockImplementation(async () => reply([raw({ id: 8, firstName: 'AZIZBEK' }), raw({ id: 9, lastName: 'KARIMOVA' })]));
    expect(await findByName('Karimov Aziz')).toEqual({ ok: true, value: [] });
  });
  it("bitta so'z yoki juda qisqa so'z — reyestrga so'rov yuborilmaydi", async () => {
    expect(await findByName('Karimov')).toEqual({ ok: true, value: [] });
    expect(await findByName('K A')).toEqual({ ok: true, value: [] });
    expect(await findByName('')).toEqual({ ok: true, value: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("adashlar orasidan ota ismi mosini tanlaydi («ovich» va «o'g'li» bir xil)", async () => {
    const one = raw({ id: 11, parentName: 'RUSTAM O‘G‘LI' });
    const two = raw({ id: 12, parentName: 'ANVAROVICH' });
    fetchMock.mockImplementation(async () => reply([one, two]));
    const pick = async (typed: string) => {
      const r = await findByName(typed);
      return r.ok ? r.value.map((x) => x.id) : null;
    };
    expect(await pick('Karimov Aziz Rustamovich')).toEqual([11]);
    expect(await pick("Karimov Aziz Anvar o'g'li")).toEqual([12]);
    // Ota ismi yozilmagan yoki hech biriga mos emas: ikkalasi qaytadi — chaqiruvchi aniqlashtiradi
    expect(await pick('Karimov Aziz')).toEqual([11, 12]);
    expect(await pick('Karimov Aziz Botirovich')).toEqual([11, 12]);
  });
  it("birinchi sahifaga sig'magan bo'lsa, so'zlarning o'zi bilan qayta so'raydi", async () => {
    fetchMock.mockResolvedValueOnce(reply([raw({ id: 3, firstName: 'AZIZA' })], 240)).mockResolvedValueOnce(reply([raw({ id: 4 })]));
    const r = await findByName('Karimov Aziz');
    expect(r.ok && r.value.map((x) => x.id)).toEqual([4]);
    expect(queries()[1]).toBe('KARIMOV AZIZ');
  });
  it("familiya yoki ism reyestrda ikki so'zdan iborat bo'lsa ham topadi (uchinchi so'z qo'shnisiga ulab solishtiriladi)", async () => {
    const abdul = raw({ id: 41, lastName: 'KARIMOV', firstName: 'ABDUL AZIZ', parentName: 'ANVAROVICH', fullName: 'KARIMOV ABDUL AZIZ ANVAROVICH' });
    const mirzo = raw({ id: 42, lastName: 'MIRZO ULUG‘BEK', firstName: 'ANVAR', parentName: 'SOBIROVICH', fullName: 'MIRZO ULUG‘BEK ANVAR SOBIROVICH' });
    const pick = async (typed: string) => {
      fetchMock.mockReset().mockImplementation(async () => reply([abdul, mirzo, raw({ id: 43 })]));
      const r = await findByName(typed);
      return r.ok ? r.value.map((x) => x.id) : null;
    };
    expect(await pick('Karimov Abdul Aziz')).toEqual([41]);
    expect(await pick('Abdul Aziz Karimov')).toEqual([41]);
    expect(await pick("Mirzo Ulug'bek Anvar")).toEqual([42]);
    // Oddiy ikki so'zli ism avvalgidek: ota ismi qo'shilsa ham boshqa odamga o'tib ketmaydi
    expect(await pick('Karimov Aziz Anvarovich')).toEqual([43]);
    expect(await pick('Karimov Abdul')).toEqual([]);
  });
  it("yozilmay qolgan tutuq belgisi: bitta so'zning bo'lagi bilan topadi", async () => {
    const maruf = raw({ id: 21, firstName: 'MA’RUF', fullName: 'KARIMOV MA’RUF ANVAROVICH' });
    fetchMock.mockResolvedValueOnce(reply([])).mockResolvedValueOnce(reply([maruf]));
    const r = await findByName('Karimov Maruf');
    expect(r.ok && r.value.map((x) => x.id)).toEqual([21]);
    expect(queries()).toEqual(['KARIMO MARUF', 'KARIMO']);
  });
  it('zaxira qidiruv ikki sahifadan oshmaydi', async () => {
    fetchMock.mockResolvedValueOnce(reply([])).mockImplementation(async () => reply([raw({ id: 30, firstName: 'BOTIR' })], 900));
    expect(await findByName('Karimov Maruf')).toEqual({ ok: true, value: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('reyestr javob bermasa — ok: false', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'));
    expect(await findByName('Karimov Aziz')).toEqual({ ok: false });
    fetchMock.mockReset().mockResolvedValueOnce(reply([])).mockRejectedValueOnce(new Error('down'));
    expect(await findByName('Karimov Aziz')).toEqual({ ok: false });
  });
});

describe("ko'rsatish", () => {
  it('ismni odatdagi yozuvga keltiradi', () => {
    expect(prettyName({ last: 'TOG‘AYEVA', first: 'DILNOZA' })).toBe('Tog‘ayeva Dilnoza');
    expect(prettyFullName({ last: 'ERKINOV', first: 'ILG‘ORJON', middle: 'VOXIDJON-O‘G‘LI' })).toBe('Erkinov Ilg‘orjon Voxidjon-o‘g‘li');
    expect(prettyFullName({ last: 'KARIMOVA', first: 'NODIRA', middle: 'ANVAR QIZI' })).toBe('Karimova Nodira Anvar qizi');
    expect(prettyFullName({ last: 'KARIMOV', first: 'AZIZ', middle: '' })).toBe('Karimov Aziz');
  });
  it("raqamni yashirib ko'rsatadi", () => {
    expect(maskPhone('901112233')).toBe('+998 90 *** ** 33');
    expect(maskPhone('12')).toBe('');
  });
});
