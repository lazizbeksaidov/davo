// Fuqaroning hududi (ilova tomoni): qurilmadagi tanlov va hisobdagi hududni moslash, saqlangan qiymatni tekshirish, ro'yxatni ikkiga ajratish,
// so'rov tanasidagi hudud va yangi matnlar. Brauzer ham, tarmoq ham yo'q: localStorage va fetch — xotiradagi soxta nusxalar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dict from '../src/i18n-dict.json';
import { formRegion, keepsRegion, needBody, parseDraft, regionFirst, splitByRegion } from '../src/components/cabinet/logic';
import { CABINET_TEXT } from '../src/components/cabinet/text';
import { breakable, REGION_TEXT } from '../src/components/region-text';
import { LANGS } from '../src/domain/lang';
import { LAW_REGIONS, type LawyerCard } from '../src/domain/lawyers';
import { TERMS_SECTIONS } from '../src/domain/terms';
import { regionSync } from '../src/region';

const DICT = dict as Record<string, string[]>;

describe('qurilma va hisob: qaysi hudud qoladi, nima yuboriladi', () => {
  it('1-holat: hisobga yetib bormagan tanlov eng yangisi — u yuboriladi va qurilmada qoladi', () => {
    expect(regionSync('Buxoro', true, null, 'mine')).toEqual({ keep: 'Buxoro', send: 'Buxoro' });
    expect(regionSync('Buxoro', true, 'Xorazm', 'mine')).toEqual({ keep: 'Buxoro', send: 'Buxoro' });
    // Tanlov olib tashlangan, lekin hali yetib bormagan: hisobga null boradi
    expect(regionSync(null, true, 'Xorazm', 'mine')).toEqual({ keep: null, send: null });
    // Server allaqachon shuni biladi (javob yo'lda yo'qolgan) — qayta yozilmaydi
    expect(regionSync('Buxoro', true, 'Buxoro', 'mine')).toEqual({ keep: 'Buxoro' });
    expect(regionSync(null, true, null, 'mine')).toEqual({ keep: null });
  });

  it('2-holat: hisobda boshqa hudud (botda yoki boshqa qurilmada tanlangan) — o‘shanisi olinadi, hech narsa yuborilmaydi', () => {
    for (const origin of ['guest', 'mine', 'other'] as const) {
      expect(regionSync('Buxoro', false, 'Xorazm', origin)).toEqual({ keep: 'Xorazm' });
      expect(regionSync(null, false, 'Xorazm', origin)).toEqual({ keep: 'Xorazm' });
    }
  });

  it('3-holat: hisobda hudud yo‘q, qurilmada kirishdan oldin tanlangani bor — hisobga yoziladi', () => {
    expect(regionSync('Buxoro', false, null, 'guest')).toEqual({ keep: 'Buxoro', send: 'Buxoro' });
  });

  it('hisobda hudud yo‘q, qurilmadagisi esa hisobniki — yuborilmaydi, qurilma hisobga ergashadi', () => {
    // Shu hisobniki edi: tanlov boshqa qurilmada olib tashlangan — bu yerdan qayta tiriltirilmaydi
    expect(regionSync('Buxoro', false, null, 'mine')).toEqual({ keep: null });
    // Shu qurilmada oldin kirgan boshqa hisobniki (oiladagi umumiy telefon): bu hisobga o'tkazilmaydi
    expect(regionSync('Buxoro', false, null, 'other')).toEqual({ keep: null });
  });

  it('ikkalasi bir xil yoki ikkalasida ham yo‘q — hech narsa qilinmaydi', () => {
    for (const origin of ['guest', 'mine', 'other'] as const) {
      expect(regionSync('Buxoro', false, 'Buxoro', origin)).toEqual({ keep: 'Buxoro' });
      expect(regionSync(null, false, null, origin)).toEqual({ keep: null });
    }
  });

  it('ro‘yxatda yo‘q qiymat «hudud yo‘q» deb olinadi: na saqlanadi, na yuboriladi', () => {
    expect(regionSync('Mars', false, null, 'guest')).toEqual({ keep: null });
    expect(regionSync('Buxoro', false, 'Mars', 'guest')).toEqual({ keep: 'Buxoro', send: 'Buxoro' });
    expect(regionSync('Buxoro', false, 'Mars', 'mine')).toEqual({ keep: null });
    expect(regionSync('buxoro', false, 'Xorazm', 'guest')).toEqual({ keep: 'Xorazm' });
  });
});

describe('saqlangan hudud va hisobga yozish', () => {
  const store = new Map<string, string>();
  /** Serverga ketgan so'rovlar tanasi */
  const calls: Record<string, unknown>[] = [];
  /** Server javoblari navbati — har so'rovga bittadan; navbat bo'sh bo'lsa — tarmoq yo'q */
  let answers: (Response | Promise<Response>)[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const me = (region?: unknown) => json({ pro: false, proUntil: null, admin: false, lawyer: null, ...(region === undefined ? {} : { region }) });
  const SESSION = 's1.7001.imzo';
  /** Shu brauzerda hisob saqlangan (ilova avval kirgan) */
  const signedIn = () => store.set('davo_account', JSON.stringify({ id: 7001, name: 'Nodira', username: null, session: SESSION, pro: false, proUntil: null, admin: false, lawyer: null }));
  const unsent = () => store.get('davo_region_unsent');
  /** Har sinovda modullar noldan: account.ts hisobni xotirada ushlab turadi */
  const load = async () => ({ ...(await import('../src/region')), ...(await import('../src/account')) });
  const settle = () => new Promise((done) => setTimeout(done, 0));

  beforeEach(() => {
    vi.resetModules();
    store.clear();
    calls.length = 0;
    answers = [];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push(JSON.parse(String(init.body)));
        const next = answers.shift();
        if (!next) throw new Error('offline');
        return next;
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("ro'yxatda yo'q qiymat hisobga olinmaydi; yaroqsiz tanlov e'tiborsiz qoladi", async () => {
    const { getRegion, setRegion } = await load();
    for (const junk of ['Mars', 'buxoro', ' Buxoro', 'Buxoro viloyati', '', 'null', '{"region":"Buxoro"}']) {
      store.set('davo_region', junk);
      expect(getRegion(), junk).toBeNull();
    }
    for (const region of LAW_REGIONS) {
      store.set('davo_region', region);
      expect(getRegion()).toBe(region);
    }
    setRegion('Mars');
    expect(store.get('davo_region')).toBe('Xorazm');
    setRegion(null);
    expect(store.has('davo_region')).toBe(false);
    // Kirilmagan: tanlov faqat qurilmada, hech narsa yuborilmaydi va «yetib bormagan» belgisi qo'yilmaydi
    expect([calls, unsent()]).toEqual([[], undefined]);
  });

  it('kirgan odamning tanlovi hisobga yoziladi; yetib bormasa belgi turadi va keyingi yangilanishda qayta yuboriladi', async () => {
    signedIn();
    const { getRegion, setRegion, refreshAccount } = await load();
    setRegion('Buxoro'); // tarmoq yo'q
    expect(calls).toEqual([{ action: 'region', session: SESSION, region: 'Buxoro' }]);
    await settle();
    // Ekran kutmaydi va xato ko'rsatilmaydi: tanlov qurilmada turibdi, belgi — shu hisob uchun
    expect([getRegion(), unsent()]).toEqual(['Buxoro', '7001']);

    // Ilova qayta ochildi: hisobda hali hudud yo'q, belgi bor — qurilmadagisi yuboriladi va endi yetib boradi
    answers = [me(null), json({ ok: true, region: 'Buxoro' })];
    await refreshAccount();
    await vi.waitFor(() => expect(unsent()).toBeUndefined());
    expect(calls.slice(1)).toEqual([{ action: 'me', session: SESSION }, { action: 'region', session: SESSION, region: 'Buxoro' }]);
    expect(getRegion()).toBe('Buxoro');

    // Tanlovni olib tashlash hisobga null bo'lib boradi
    answers = [json({ ok: true, region: null })];
    setRegion(null);
    await vi.waitFor(() => expect(unsent()).toBeUndefined());
    expect(calls.at(-1)).toEqual({ action: 'region', session: SESSION, region: null });
    expect(getRegion()).toBeNull();
  });

  it("hisobda boshqa hudud bo'lsa (botda tanlangan) — o'shanisi olinadi; eski server hududni aytmasa hech narsa o'zgarmaydi", async () => {
    signedIn();
    store.set('davo_region', 'Buxoro');
    const { getRegion, refreshAccount } = await load();
    answers = [me()]; // eski server: javobda `region` maydoni yo'q
    await refreshAccount();
    expect(getRegion()).toBe('Buxoro');
    answers = [me('Samarqand')];
    await refreshAccount();
    await settle();
    expect(getRegion()).toBe('Samarqand');
    expect(calls.map((c) => c.action)).toEqual(['me', 'me']);
  });

  it('kirishdan oldin tanlangan hudud kirgach hisobga yoziladi; hisobdan chiqilganda qurilmada qoladi', async () => {
    const { getRegion, setRegion, loginWithWidget, logout } = await load();
    setRegion('Xorazm');
    expect(calls).toEqual([]);
    // Kirish javobidagi hudud ishlatilmaydi (u null bo'lishi mumkin): kirishning o'zi chaqiradigan `me` hal qiladi
    answers = [json({ user: { id: 7001, name: 'Nodira', username: null, lawyer: null, region: null }, session: SESSION }), me(null), json({ ok: true, region: 'Xorazm' })];
    await loginWithWidget({ id: 7001, hash: 'imzo' });
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls.slice(1)).toEqual([{ action: 'me', session: SESSION }, { action: 'region', session: SESSION, region: 'Xorazm' }]);
    await vi.waitFor(() => expect(unsent()).toBeUndefined());
    logout();
    expect([getRegion(), store.get('davo_region')]).toEqual(['Xorazm', 'Xorazm']);
  });

  it("yo'lda turgan eski `me` javobi hozirgina qilingan tanlovni bosib ketmaydi", async () => {
    signedIn();
    store.set('davo_region', 'Andijon');
    const { getRegion, setRegion, refreshAccount } = await load();
    let answerMe!: (r: Response) => void;
    answers = [new Promise<Response>((done) => (answerMe = done)), json({ ok: true, region: 'Xorazm' })];
    const refreshing = refreshAccount();
    expect(calls).toEqual([{ action: 'me', session: SESSION }]);
    setRegion('Xorazm');
    await vi.waitFor(() => expect(unsent()).toBeUndefined()); // hisobga yozildi
    answerMe(me('Andijon')); // server bu javobni tanlovdan oldin tayyorlagan edi
    await refreshing;
    await settle();
    expect(getRegion()).toBe('Xorazm');
    expect(calls.map((c) => c.action)).toEqual(['me', 'region']);
  });

  it('ketma-ket tanlovlar bittalab yuboriladi: hisobda oxirgisi qoladi', async () => {
    signedIn();
    const { getRegion, setRegion } = await load();
    let first!: (r: Response) => void;
    answers = [new Promise<Response>((done) => (first = done)), json({ ok: true, region: 'Namangan' })];
    setRegion('Buxoro');
    setRegion('Namangan');
    expect(calls).toHaveLength(1); // ikkinchisi birinchisining javobini kutadi: server ularni aralash tartibda olmaydi
    first(json({ ok: true, region: 'Buxoro' }));
    await vi.waitFor(() => expect(unsent()).toBeUndefined());
    await settle();
    expect([calls.map((c) => c.region), getRegion()]).toEqual([['Buxoro', 'Namangan'], 'Namangan']);
  });

  it("server rad etgan qiymat qayta-qayta yuborilmaydi", async () => {
    signedIn();
    const { setRegion } = await load();
    answers = [json({ error: 'region' }, 400)];
    setRegion('Buxoro');
    await vi.waitFor(() => expect(unsent()).toBeUndefined());
    expect(calls).toHaveLength(1);
  });

  /** Boshqa hisob bilan kirish (tests/account-login: kirish oynasida odamning o'zi tanlaydi) */
  const signInAs = async (loginWithWidget: (u: unknown) => Promise<unknown>, id: number, session: string, meRegion: string | null) => {
    answers.push(json({ user: { id, name: `Hisob ${id}`, username: null, lawyer: null, region: null }, session }), me(meRegion));
    await loginWithWidget({ id, hash: 'imzo' });
    await vi.waitFor(() => expect(answers).toHaveLength(0));
    await settle();
    await settle();
  };

  it("boshqa hisobning yetib bormagan belgisi tashlanadi: o'sha hisob qaytib kirganda qurilmadagi begona hududni yubormaydi", async () => {
    signedIn(); // A — 7001, hisobida «Andijon»
    store.set('davo_region', 'Andijon');
    store.set('davo_region_from', '7001');
    const { getRegion, setRegion, loginWithWidget } = await load();
    setRegion('Buxoro'); // tarmoq yo'q: belgi A uchun turadi
    await settle();
    expect(unsent()).toBe('7001');
    // B kirdi: hisobida «Xorazm» (botda tanlangan) — qurilma o'shanisini oladi, A ning belgisi tashlanadi
    await signInAs(loginWithWidget, 8002, 's1.8002.imzo', 'Xorazm');
    expect([getRegion(), unsent()]).toEqual(['Xorazm', undefined]);
    // A qaytib kirdi: hisobidagi «Andijon» olinadi, B ning hududi A ga yozilmaydi
    await signInAs(loginWithWidget, 7001, SESSION, 'Andijon');
    expect(getRegion()).toBe('Andijon');
    expect(calls.filter((c) => c.action === 'region')).toEqual([{ action: 'region', session: SESSION, region: 'Buxoro' }]);
  });

  it("bitta telefonda ikkinchi hisob birinchisining hududini meros qilib olmaydi", async () => {
    signedIn(); // A — hududi «Buxoro», qurilma u bilan moslangan
    store.set('davo_region', 'Buxoro');
    store.set('davo_region_from', '7001');
    const { getRegion, loginWithWidget, logout } = await load();
    logout();
    expect(getRegion()).toBe('Buxoro'); // chiqqanda qurilmada qoladi
    await signInAs(loginWithWidget, 8002, 's1.8002.imzo', null); // B — hududi yo'q
    expect(getRegion()).toBeNull();
    // Kirish va `me` — hisobga hech narsa yozilmaydi
    expect(calls.map((c) => c.action)).toEqual([undefined, 'me']);
  });

  it("boshqa qurilmada olib tashlangan hudud bu qurilmadan qayta yozilmaydi", async () => {
    signedIn();
    store.set('davo_region', 'Buxoro');
    store.set('davo_region_from', '7001');
    const { getRegion, refreshAccount } = await load();
    answers = [me(null)]; // telefonda «Tanlovni olib tashlash» bosilgan
    await refreshAccount();
    await settle();
    expect(getRegion()).toBeNull();
    expect(calls.map((c) => c.action)).toEqual(['me']);
  });

  it("kirishdan keyin forma yuborishdan oldin hisob javobini kutsa, hisobdagi hudud so'rovga tushadi", async () => {
    // Saytda: hudud tanlamagan mehmon so'rov yozdi, kirdi — hisobida botda tanlangan «Xorazm» bor
    const { getRegion, loginWithWidget, refreshAccount } = await load();
    answers = [json({ user: { id: 7001, name: 'Nodira', username: null, lawyer: null, region: 'Xorazm' }, session: SESSION }), me('Xorazm'), me('Xorazm')];
    await loginWithWidget({ id: 7001, hash: 'imzo' });
    // Kirish `me` ni faqat boshlab qo'yadi: shu zahoti yuborilsa «Farqi yo'q» (null) ketardi
    expect(getRegion()).toBeNull();
    await refreshAccount(); // NeedForm kirgandan keyin shuni kutadi
    expect(getRegion()).toBe('Xorazm');
    expect(needBody({ text: 'Oylik berilmadi', region: formRegion(undefined, getRegion()) }, 'uz').region).toBe('Xorazm');
    // Bir martalik boshqa hudud endi saqlangan hududning o'rniga yozilmaydi
    expect(keepsRegion('Buxoro', getRegion())).toBe(false);
  });
});

describe("«Advokat» bo'limi: ro'yxat hudud bo'yicha ikkiga ajraladi", () => {
  const card = (username: string, region: string, extra: Partial<LawyerCard> = {}): LawyerCard => ({ name: `Advokat ${username}`, username, area: 'mehnat', region, ...extra });
  // Server tartibi: avval reyestr bo'yicha tasdiqlanganlar
  const list = [card('adv_a', 'Toshkent shahri', { verified: true }), card('adv_b', 'Buxoro', { verified: true }), card('adv_c', 'Toshkent shahri'), card('adv_d', 'Samarqand'), card('adv_e', 'Buxoro')];
  const names = (l: LawyerCard[]) => l.map((x) => x.username);

  it("hudud tanlanmagan bo'lsa — ajratilmaydi, ro'yxat avvalgidek", () => {
    expect(splitByRegion(list, null)).toBeNull();
    expect(splitByRegion(list, undefined)).toBeNull();
    expect(splitByRegion(list, 'Mars')).toBeNull();
  });

  it('avval shu hududdagilar, keyin qolganlari — ikkala qismda server tartibi saqlanadi', () => {
    const bux = splitByRegion(list, 'Buxoro')!;
    expect([names(bux.near), names(bux.far)]).toEqual([['adv_b', 'adv_e'], ['adv_a', 'adv_c', 'adv_d']]);
    const tosh = splitByRegion(list, 'Toshkent shahri')!;
    expect([names(tosh.near), names(tosh.far)]).toEqual([['adv_a', 'adv_c'], ['adv_b', 'adv_d', 'adv_e']]);
  });

  it("hududda hech kim yo'q bo'lsa — birinchi qism bo'sh, hammasi ikkinchisida", () => {
    expect(splitByRegion(list, 'Xorazm')).toEqual({ near: [], far: list });
    expect(splitByRegion([], 'Buxoro')).toEqual({ near: [], far: [] });
  });

  it("yo'nalish filtridan keyin ajratiladi", () => {
    const all = [...list, card('adv_f', 'Buxoro', { area: 'oila' }), card('adv_g', 'Andijon', { area: 'oila' })];
    const oila = splitByRegion(all.filter((l) => l.area === 'oila'), 'Buxoro')!;
    expect([names(oila.near), names(oila.far)]).toEqual([['adv_f'], ['adv_g']]);
  });

  it("suhbatdagi «Advokatga ulanish» oynasi: hududdagilar oldinda, har qismda tartib o'zgarmaydi", () => {
    expect(names(regionFirst(list, 'Buxoro'))).toEqual(['adv_b', 'adv_e', 'adv_a', 'adv_c', 'adv_d']);
    expect(names(regionFirst(list, null))).toEqual(names(list));
    expect(names(regionFirst(list, 'Xorazm'))).toEqual(names(list));
  });
});

describe("so'rov tanasidagi hudud", () => {
  it("forma kalitni doim yuboradi: tegilmagan — saqlangan hudud, «Farqi yo'q» — null", () => {
    expect([formRegion(undefined, 'Buxoro'), formRegion(undefined, null), formRegion(null, 'Buxoro'), formRegion('Xorazm', 'Buxoro'), formRegion('Mars', 'Buxoro')]).toEqual(['Buxoro', null, null, 'Xorazm', null]);
    // Tarmoqqa ketadigan ko'rinish: null kalit JSON'da qoladi (server uni «hamma hudud» deb oladi)
    const wire = (pick: string | null | undefined, saved: string | null) => JSON.parse(JSON.stringify(needBody({ text: 'Oylik berilmadi', region: formRegion(pick, saved) }, 'uz')));
    expect(wire(undefined, 'Buxoro')).toEqual({ action: 'need', lang: 'uz', region: 'Buxoro', text: 'Oylik berilmadi' });
    expect(wire(null, 'Buxoro')).toEqual({ action: 'need', lang: 'uz', region: null, text: 'Oylik berilmadi' });
    expect(wire(undefined, null)).toEqual({ action: 'need', lang: 'uz', region: null, text: 'Oylik berilmadi' });
    expect(wire('Xorazm', 'Buxoro')).toEqual({ action: 'need', lang: 'uz', region: 'Xorazm', text: 'Oylik berilmadi' });
  });

  it("boshqa chaqiruvchilar: hudud berilmasa kalit umuman yo'q — server hisobdagi hududni oladi", () => {
    expect(Object.hasOwn(needBody({ text: 'Savol' }, 'uz'), 'region')).toBe(false);
    expect(Object.hasOwn(needBody({ text: 'Savol', region: undefined }, 'uz'), 'region')).toBe(false);
    expect(needBody({ text: 'Savol', region: 'Buxoro' }, 'uz').region).toBe('Buxoro');
  });

  it("«Farqi yo'q» qoralamada saqlanadi: forma qayta ochilganda saqlangan hudud uning o'rniga qo'yilmaydi", () => {
    expect(parseDraft(JSON.stringify({ region: null, text: 'Savol' }))).toEqual({ region: null, text: 'Savol' });
    expect(parseDraft(JSON.stringify({ text: 'Savol' }))).toEqual({ text: 'Savol' }); // tegilmagan
    expect(parseDraft(JSON.stringify({ region: 'Mars' }))).toEqual({});
  });

  it("yuborilgan hudud faqat saqlangan hududi bo'lmasa «o'z hududi» bo'ladi", () => {
    expect(keepsRegion('Buxoro', null)).toBe(true);
    expect(keepsRegion('Buxoro', 'Xorazm')).toBe(false); // bir martalik boshqa tanlov saqlanganini almashtirmaydi
    expect(keepsRegion('Buxoro', 'Buxoro')).toBe(false);
    expect(keepsRegion(null, null)).toBe(false); // «Farqi yo'q»
    expect(keepsRegion('Mars', null)).toBe(false);
  });
});

describe('yangi matnlar uch tilda', () => {
  // Har satr va har funksiya natijasi (tests/cabinet.test.ts dagi kabi)
  const leaves = (v: unknown, path = ''): [string, string][] => {
    if (typeof v === 'string') return [[path, v]];
    if (typeof v === 'function') return leaves((v as (...a: unknown[]) => unknown)(3, 'x'), `${path}()`);
    return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => leaves(x, path ? `${path}.${k}` : k));
  };

  it("hudud oynasi, ro'yxat va suhbatdagi qator: uchala tilda bir xil kalitlar, bo'sh satr yo'q, tarjima o'zbekchaning o'zi emas", () => {
    const uz = leaves(REGION_TEXT.uz);
    const uzOf = new Map(uz);
    expect(uz).toHaveLength(13);
    for (const l of LANGS) {
      const all = leaves(REGION_TEXT[l]);
      expect(all.map(([k]) => k)).toEqual(uz.map(([k]) => k));
      expect(all.filter(([, s]) => s.trim().length < 3).map(([k]) => k)).toEqual([]);
      if (l !== 'uz') expect(all.filter(([k, s]) => uzOf.get(k) === s).map(([k]) => k)).toEqual([]);
    }
  });

  it('topshiriqdagi yozuvlar', () => {
    const T = REGION_TEXT.uz;
    expect([T.title, T.line, T.remove, T.choose, T.chooseHint, T.change, T.near, T.othersTitle, T.none]).toEqual([
      'Qaysi hududdasiz?',
      "Shu hududdagi advokatlar birinchi ko'rsatiladi, so'rovingiz ham avval ularga boradi.",
      'Tanlovni olib tashlash',
      'Hududingizni tanlang',
      "Shu hududdagi advokatlar birinchi ko'rsatiladi",
      "O'zgartirish",
      'Sizning hududingizda',
      'Boshqa hududlar',
      "Bu hududda hozircha advokat yo'q. Boshqa hududdagi advokatlar ham masofadan yordam bera oladi.",
    ]);
    expect(T.others(4)).toBe('Boshqa hududlardagi advokatlar (4)');
    for (const l of LANGS) expect(REGION_TEXT[l].others(4)).toContain('(4)');
  });

  it("forma izohi va profildagi «Hududim» qatori", async () => {
    // Sahifa moduli shu sinovning ichida yuklanadi (tests/miniapp.test.ts dagi kabi): yuklanmasa faqat shu sinov yiqiladi
    const { PROFILE_TEXT } = await import('../src/pages/Profile');
    expect([CABINET_TEXT.uz.need.regionHint, PROFILE_TEXT.uz.region, PROFILE_TEXT.uz.regionNone]).toEqual(["So'rov avval shu hududdagi advokatlarga boradi.", 'Hududim', 'Tanlanmagan']);
    const uz = [CABINET_TEXT.uz.need.regionHint, PROFILE_TEXT.uz.region, PROFILE_TEXT.uz.regionNone];
    for (const l of ['ru', 'en'] as const) {
      const got = [CABINET_TEXT[l].need.regionHint, PROFILE_TEXT[l].region, PROFILE_TEXT[l].regionNone];
      got.forEach((s, i) => {
        expect(s.trim().length).toBeGreaterThan(3);
        expect(s).not.toBe(uz[i]);
      });
    }
  });

  it("uzun hudud nomlari bo'g'in chegarasidan bo'linadi (yumshoq defis), matnning o'zi o'zgarmaydi", () => {
    const shy = (s: string) => breakable(s).replaceAll('\u00ad', '-');
    expect(LAW_REGIONS.map(shy).filter((s) => s.includes('-'))).toEqual(['Qashqa-daryo', "Qoraqalpo-g'iston", 'Sir-daryo', 'Surxon-daryo']);
    const tr = (i: 0 | 1) => LAW_REGIONS.map((r) => DICT[r][i]);
    expect(tr(0).map(shy).filter((s) => s.includes('-'))).toEqual(['Ташкент-ская область', 'Кашка-дарья', 'Каракал-пак-стан', 'Сыр-дарья', 'Сурхан-дарья']);
    expect(tr(1).map(shy).filter((s) => s.includes('-'))).toEqual(['Kashka-darya', 'Karakalpak-stan', 'Syr-darya', 'Surkhan-darya']);
    for (const name of [...LAW_REGIONS, ...tr(0), ...tr(1)]) expect(breakable(name).replaceAll('\u00ad', '')).toBe(name);
  });

  it("hudud nomlari t() orqali chiqadi: lug'atda uchala hudud ro'yxati bor", () => {
    for (const r of LAW_REGIONS) {
      const [ru, en] = DICT[r] ?? [];
      expect(ru?.trim(), r).toBeTruthy();
      expect(en?.trim(), r).toBeTruthy();
    }
  });

  it("foydalanish shartlari: hudud haqidagi gap maxfiylik bo'limida, rus va ingliz tarjimasi bilan", () => {
    const stored = TERMS_SECTIONS.find((s) => s.title.startsWith('5.'))!.items;
    const item = stored.find((x) => x.startsWith('Hududingizni tanlasangiz'));
    expect(item).toBe("Hududingizni tanlasangiz, u hisobingizda saqlanadi va advokatlarni tanlashda ishlatiladi; so'rovingizni olgan advokatlar uni so'rov bilan birga ko'radi.");
    const [ru, en] = DICT[item!];
    // «его/it» emas — kim nimani ko'rishi aniq: advokat so'rov bilan birga hududni ko'radi
    expect(ru).toMatch(/регион.*аккаунте.*адвокат.*видят регион вместе с ним/);
    expect(en).toMatch(/region.*account.*lawyers.*also see your region/);
  });
});
