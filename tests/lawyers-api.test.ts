// /api/lawyers (ochiq ro'yxat, kabinet, so'rov yuborish va qabul qilish) hamda /api/auth dagi advokat holati:
// haqiqiy modullar, xotiradagi baza va soxta Telegram bilan — so'rovdan javobgacha.
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import { asLawyerState, type LawyerState } from '../src/account';
import { applyTake, asDirectory, cabinetOutcome, LEAD_TAKE_DAILY, needBody, needOutcome, takeOutcome, type NeedDraft } from '../src/components/cabinet/logic';
import type { Lang } from '../src/domain/lang';
import { LAW_REGIONS } from '../src/domain/lawyers';
import type { LawyerStatus } from '../src/server/lawyers';

const h = vi.hoisted(() => ({
  db: null as any,
  sent: [] as { method: string; body: Record<string, any> }[],
  events: [] as [string, string | undefined][],
  /** Advokatlar to'plami necha marta o'qilgani: ochiq ro'yxat keshi shu son bilan tekshiriladi */
  lawyerReads: 0,
  /** Berilgan bo'lsa, advokatlar to'plamini o'qish shu va'da tugaguncha kutadi; va'da rad etilsa — baza xatosi */
  hold: null as Promise<void> | null,
  /** Berilgan bo'lsa, qabul qilish natijasi sifatida shu qaytadi (ma'lumot qatlamiga bormasdan); null — haqiqiy oqim */
  accept: null as null | (() => Promise<{ result: string }>),
  /** Hudud necha marta bazaga yozilgani (rad etilgan so'rov yozmasligi kerak) */
  regionWrites: 0,
  /** true — baza hudud yozuvini tasdiqlamaydi (rad etdi yoki 3 soniyada ulgurmadi: store.ts, keepWrite) */
  regionFails: false,
}));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => h.db,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
  incrementWindow: async () => null,
  recordEvent: async (type: string, opts: { detail?: string } = {}) => void h.events.push([type, opts.detail]),
  // Haqiqiy store.ts dagidek: saqlangan hudud (bo'lsa) hisob yozilayotganda o'qilgan hujjatdan qaytadi — kirishga alohida o'qish qo'shilmaydi
  upsertAccount: async (u: { id: number; first_name?: string; last_name?: string; username?: string }) => {
    await h.db.doc(`accounts/${u.id}`).set({ id: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(' '), username: u.username || null }, { merge: true });
    const region = h.db.docs.get(`accounts/${u.id}`).region;
    return { isNew: false, stored: true, ...(typeof region === 'string' ? { region } : {}) };
  },
  // Hisob hujjatining `region` maydoni; null — tanlov olib tashlanadi. Natija — yozuv tasdiqlandimi (haqiqiy yozuv
  // tests/store-resilience.test.ts da tekshiriladi)
  setAccountRegion: async (tgId: number, region: string | null) => {
    h.regionWrites++;
    if (h.regionFails) return false;
    await h.db.doc(`accounts/${tgId}`).set({ region }, { merge: true });
    return true;
  },
}));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    return { ok: true };
  },
}));
vi.mock('../src/server/lead-flow.js', async (orig) => {
  const real = await orig<typeof import('../src/server/lead-flow')>();
  return { ...real, acceptLead: (id: string, lawyerId: number) => (h.accept ? h.accept() : real.acceptLead(id, lawyerId)) };
});

const api = await import('../api/lawyers');
const auth = await import('../api/auth');
const { makeSession } = await import('../src/server/telegram');

/** helpers/fake-db ga kabinet so'rovi uchun `array-contains` qo'shiladi; ikki shartli so'rov (murakkab indeks) — xato */
function leadsDb() {
  const base = fakeDb();
  const query = (col: string, filter?: [string, string, unknown], max = Infinity): any => ({
    where: (field: string, op: string, value: unknown) => {
      if (filter) throw new Error('murakkab indeks kerak');
      return query(col, [field, op, value], max);
    },
    limit: (n: number) => query(col, filter, n),
    get: async () => {
      if (col === 'lawyers') {
        h.lawyerReads++;
        if (h.hold) await h.hold;
      }
      const hit = (d: Record<string, any>) => !filter || (filter[1] === '==' ? d[filter[0]] === filter[2] : filter[1] === 'array-contains' && Array.isArray(d[filter[0]]) && d[filter[0]].includes(filter[2]));
      const docs = [...base.docs].filter(([p, d]) => p.startsWith(`${col}/`) && p.split('/').length === 2 && hit(d)).slice(0, max);
      return { empty: !docs.length, size: docs.length, docs: docs.map(([, d]) => ({ data: () => ({ ...d }) })) };
    },
  });
  return { ...base, collection: (name: string) => query(name) };
}

const TOKEN = '1:test-token';
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 19, 6);
/** Fuqaro: ID'si boshqa hech qayerda (vaqt, tartib raqami) uchramaydigan son */
const CLIENT = 77550011;
const SECRETS = ['Nodira', 'Karimova', 'nodira_k', String(CLIENT), 'client'];
const lawyer = (tgId: number, extra: Record<string, unknown> = {}) => ({ tgId, name: `Advokat ${String(tgId).replace(/\d/g, (d) => 'JABCDEFGHI'[Number(d)])}`, username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra }); // ism raqamsiz: «Advokat 1» yashirin (showable)
const leads = (): Record<string, any>[] => [...h.db.docs].filter(([p]: [string]) => p.startsWith('leads/')).map(([, d]: [string, Record<string, any>]) => d);
const to = (chatId: number) => h.sent.filter((m) => m.body.chat_id === chatId).map((m) => m.body);

// Har sinov o'z manzilidan va o'z soatida keladi: xotiradagi cheklov hisoblagichlari va ro'yxat keshi sinovlar orasida aralashmaydi
let ip = '';
let n = 0;
const request = (path: string, o: { session?: string; body?: unknown; type?: string; uid?: string } = {}) =>
  new Request(`https://example.test${path}`, {
    method: o.body === undefined ? 'GET' : 'POST',
    headers: { 'x-forwarded-for': ip, ...(o.session ? { 'x-davo-session': o.session } : {}), ...(o.uid ? { 'x-davo-uid': o.uid } : {}), ...(o.body === undefined ? {} : { 'content-type': o.type ?? 'application/json' }) },
    body: o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body),
  });
const answer = async (res: Response) => ({ status: res.status, body: await res.json(), cache: res.headers.get('cache-control') });
/** Kutib turgan va'dalar davom etishi uchun navbat bo'shatiladi (soxta soatda setTimeout ishlamaydi; bu yerda haqiqiy kutish yo'q) */
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
/** Advokatlar to'plamini o'qishni to'xtatib turadi: `open` davom ettiradi, `fail` baza xatosi bilan tugatadi */
const gate = () => {
  let open!: () => void;
  let fail!: () => void;
  h.hold = new Promise<void>((ok, no) => ((open = ok), (fail = () => no(new Error('quota exceeded')))));
  h.hold.catch(() => {});
  return { open, fail };
};
const post = async (tgId: number | undefined, body: unknown, extra: { type?: string; uid?: string } = {}) => answer(await api.POST(request('/api/lawyers', { session: tgId ? makeSession(tgId) : undefined, body, ...extra })));
const cabinet = async (session?: string) => answer(await api.GET(request('/api/lawyers?cabinet=1', { session })));

beforeEach(async () => {
  ip = `203.0.113.${++n}`;
  vi.useFakeTimers();
  vi.setSystemTime(T0 + n * HOUR);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.ADMIN_TG_ID = '900';
  h.db = leadsDb();
  h.sent.length = 0;
  h.events.length = 0;
  h.lawyerReads = 0;
  h.hold = null;
  h.accept = null;
  h.regionWrites = 0;
  h.regionFails = false;
  for (const l of [lawyer(1), lawyer(2), lawyer(4, { area: 'oila' }), lawyer(8, { status: 'pending' })]) await h.db.doc(`lawyers/${l.tgId}`).set(l);
  await h.db.doc(`accounts/${CLIENT}`).set({ id: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', lang: 'uz' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/api/lawyers: ochiq ro'yxat va kabinet", () => {
  it("ochiq ro'yxat: faqat tasdiqlanganlar, faqat to'rtta maydon, bir daqiqalik kesh", async () => {
    await h.db.doc('lawyers/1').set({ lastLeadAt: 5, leadsSent: 3, leadsTaken: 1 }, { merge: true });
    const res = await api.GET(request('/api/lawyers', { session: makeSession(1) }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
    const body = await res.json();
    expect(body).toEqual({ lawyers: [1, 2, 4].map((id) => ({ name: lawyer(id).name, username: `adv_${id}`, area: id === 4 ? 'oila' : 'mehnat', region: 'Toshkent shahri' })) });
    expect(asDirectory(res.status, body)).toEqual(body.lawyers); // ilova shu javobni o'zgarishsiz o'qiydi
  });

  it("kabinet: sessiyasiz 401, advokat bo'lmasa 403 (ariza holati bilan), advokatga 200 — hech biri keshlanmaydi", async () => {
    expect(await cabinet()).toEqual({ status: 401, body: { error: 'session' }, cache: 'no-store' });
    expect(await cabinet(`${makeSession(1)}x`)).toMatchObject({ status: 401, body: { error: 'session' } });
    expect(await cabinet(makeSession(1, Date.now() - 31 * 24 * HOUR))).toMatchObject({ status: 401 }); // muddati o'tgan
    expect(await cabinet(makeSession(CLIENT))).toEqual({ status: 403, body: { error: 'not_lawyer', status: null }, cache: 'no-store' });
    expect(await cabinet(makeSession(8))).toMatchObject({ status: 403, body: { error: 'not_lawyer', status: 'pending' } });
    expect(await cabinet(makeSession(1))).toEqual({
      status: 200,
      body: { profile: { name: 'Advokat A', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: false, hidden: false, review: false }, stats: { received: 0, taken: 0, open: 0 }, leads: [] },
      cache: 'no-store',
    });
    for (let i = 0; i < 19; i++) expect((await cabinet(makeSession(1))).status).toBe(200); // bitta advokat 10 daqiqada 20 marta ochadi (ilova o'zi — 5 marta)
    expect(await cabinet(makeSession(1))).toMatchObject({ status: 429, cache: 'no-store' }); // ortig'i bazani o'qimaydi: bepul rejadagi kunlik o'qishlar tejaladi
  });
});

// Bepul rejada baza kuniga 50 ming o'qish beradi, ro'yxatni bir marta o'qish esa har bir advokat uchun bitta o'qish:
// bir vaqtda kelgan yuzta so'rov yuz marta o'qimasligi kerak.
describe("/api/lawyers: ochiq ro'yxat keshi", () => {
  const list = (mod: Pick<typeof api, 'GET'> = api) => mod.GET(request('/api/lawyers'));
  const usernames = (r: { body: { lawyers: { username: string }[] } }) => r.body.lawyers.map((l) => l.username);
  /** Yangi ishga tushgan server: xotirada hali hech qanday ro'yxat yo'q */
  const coldStart = () => (vi.resetModules(), import('../api/lawyers'));

  it("bir vaqtda kelgan so'rovlar bazani bir marta o'qiydi (yangi server: hammasi shu bitta o'qishni kutadi)", async () => {
    const cold = await coldStart();
    const g = gate();
    let done = 0;
    const all = Promise.all(Array.from({ length: 8 }, () => list(cold).then((r) => (done++, r))));
    await settle();
    expect([h.lawyerReads, done]).toEqual([1, 0]); // sakkizta so'rov — bitta o'qish; javobsiz hech kim ketmadi
    g.open();
    const got = await Promise.all((await all).map(answer));
    expect(h.lawyerReads).toBe(1);
    for (const r of got) expect(r).toEqual({ status: 200, body: got[0].body, cache: 'public, max-age=0, s-maxage=60' });
    expect(usernames(got[0])).toEqual(['adv_1', 'adv_2', 'adv_4']);
  });

  it("ro'yxat bir daqiqa xotirada turadi; eskirganda bitta so'rov yangilaydi, qolganlari kutmasdan oldingisini oladi", async () => {
    const first = await answer(await list()); // har sinov boshqa soatda: oldingi sinovdan qolgan ro'yxat allaqachon eskirgan
    expect(usernames(first)).toEqual(['adv_1', 'adv_2', 'adv_4']);
    await h.db.doc('lawyers/5').set(lawyer(5));
    vi.setSystemTime(Date.now() + 59_000);
    expect(await answer(await list())).toEqual(first);
    expect(h.lawyerReads).toBe(1); // bir daqiqa ichida baza qayta o'qilmaydi

    vi.setSystemTime(Date.now() + 2_000);
    const g = gate();
    const refresher = list(); // eskirganini birinchi ko'rgan so'rov yangilaydi va o'zi kutadi
    await settle();
    const meanwhile = await Promise.all([list(), list(), list()].map(async (r) => answer(await r)));
    expect(h.lawyerReads).toBe(2);
    // Oldingi ro'yxat darhol beriladi, lekin CDN'ga qo'yilmaydi: eskisi yana bir daqiqa saqlanib qolmasin
    for (const r of meanwhile) expect(r).toEqual({ ...first, cache: 'no-store' });
    g.open();
    const fresh = await answer(await refresher);
    expect(fresh).toMatchObject({ status: 200, cache: 'public, max-age=0, s-maxage=60' });
    expect(usernames(fresh)).toEqual(['adv_1', 'adv_2', 'adv_4', 'adv_5']);
    expect(await answer(await list())).toEqual(fresh);
    expect(h.lawyerReads).toBe(2);
  });

  it("juda eski ro'yxat kutmasdan berilmaydi: ro'yxatdan chiqarilgan advokat uzoq ko'rinib qolmaydi", async () => {
    await list();
    await h.db.doc('lawyers/2').set({ status: 'rejected' }, { merge: true });
    vi.setSystemTime(Date.now() + 6 * 60_000);
    const g = gate();
    let done = 0;
    const both = Promise.all([list(), list()].map((r) => r.then((x) => (done++, x))));
    await settle();
    expect([h.lawyerReads, done]).toEqual([2, 0]); // ikkalasi ham yangi ro'yxatni kutadi — baribir bitta o'qish
    g.open();
    for (const r of await Promise.all((await both).map(answer))) expect(usernames(r)).toEqual(['adv_1', 'adv_4']);
    expect(h.lawyerReads).toBe(2);
  });

  it("baza javob bermasa: oldingi ro'yxat bo'lsa — o'sha, bo'lmasa — 503; bo'sh ro'yxat keshlanmaydi", async () => {
    const cold = await coldStart();
    gate().fail();
    const none = await answer(await list(cold));
    expect(none).toEqual({ status: 503, body: { error: 'unavailable' }, cache: 'no-store' });
    expect(asDirectory(none.status, none.body)).toBeNull(); // ilova «hali advokat yo'q» demaydi — «yuklab bo'lmadi» va «Qayta urinish»

    h.hold = null;
    const ok = await answer(await list(cold)); // keyingi so'rov qayta urinadi
    expect(ok).toMatchObject({ status: 200, cache: 'public, max-age=0, s-maxage=60' });
    expect(asDirectory(ok.status, ok.body)).toHaveLength(3);

    vi.setSystemTime(Date.now() + 61_000);
    gate().fail();
    expect(await answer(await list(cold))).toEqual({ ...ok, cache: 'no-store' });
    h.hold = null;
    expect(await answer(await list(cold))).toEqual(ok); // baza tiklangach yana o'qiladi va keshlanadi
    expect(h.lawyerReads).toBe(4);
  });
});

describe("/api/lawyers: fuqaro so'rovi", () => {
  it('faqat JSON va faqat kirgan foydalanuvchi', async () => {
    expect(await post(CLIENT, JSON.stringify({ action: 'need' }), { type: 'text/plain' })).toMatchObject({ status: 415 });
    expect(await post(undefined, { action: 'need' })).toMatchObject({ status: 401, body: { error: 'session' } });
    expect(await post(CLIENT, '{')).toMatchObject({ status: 400 });
    expect(await post(CLIENT, 'null')).toMatchObject({ status: 400 });
    expect(await post(CLIENT, { action: 'delete' })).toMatchObject({ status: 400, body: { error: 'action' } });
    expect(leads()).toEqual([]);
    expect(h.sent).toEqual([]);
  });

  it("kimligi so'rovdan emas, hisobdan olinadi; matn tozalanadi; takroriy so'rov — again", async () => {
    const r = await post(CLIENT, { action: 'need', area: 'mehnat', region: 'Toshkent shahri', text: 'Oylik berilmadi, karta 8600 1234 5678 9012', lang: 'ru', tgId: 1, name: 'Soxta Ism', username: 'soxta_user' });
    expect(r).toEqual({ status: 200, body: { ok: true, sent: 2, again: false }, cache: 'no-store' });
    const [lead] = leads();
    expect(lead).toMatchObject({ tgId: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', area: 'mehnat', region: 'Toshkent shahri', lang: 'ru', text: 'Oylik berilmadi, karta [KARTA]', status: 'open' });
    expect([...lead.sentTo].sort()).toEqual([1, 2]);
    expect(h.events).toEqual([['lawyer_request', 'mehnat']]);
    expect(to(900)).toHaveLength(1);

    h.sent.length = 0;
    expect((await post(CLIENT, { action: 'need', area: 'oila', text: 'Yana bir savol' })).body).toEqual({ ok: true, sent: 0, again: true });
    expect(leads()).toHaveLength(1);
    expect(h.events).toHaveLength(1);
    expect(h.sent).toEqual([]);
  });

  it("muammo sohasi yo'nalishga o'giriladi; yaroqsiz qiymatlar tashlab yuboriladi; til va ism bo'lmasa — odatdagisi", async () => {
    await Promise.all([h.db.doc('accounts/5002').set({ name: 'Sardor', username: null, langPick: 'en', lang: 'ru' }), h.db.doc('accounts/5003').set({ lang: 'ru' })]); // til so'rovda kelmasa — o'zi tanlagani (langPick); `lang` dagi eski qiymat (Telegram ilovasi tili) tanlov emas: 5003 o'zbekcha oladi
    expect((await post(5002, { action: 'need', area: 'qarz', region: 42, text: { a: 1 }, lang: 'xx' })).body).toEqual({ ok: true, sent: 3, again: false }); // fuqarolik bo'yicha advokat yo'q — qolganlarga
    expect(leads()[0]).toMatchObject({ tgId: 5002, name: 'Sardor', username: null, area: 'fuqarolik', region: null, text: '', lang: 'en' });
    expect((await post(5003, { action: 'need', area: 'kosmos', text: 'x'.repeat(9000) })).body).toMatchObject({ ok: true, again: false });
    expect(leads()[1]).toMatchObject({ tgId: 5003, name: 'Foydalanuvchi', username: null, area: null, lang: 'uz' });
    expect(leads()[1].text).toHaveLength(700);
    expect(h.events).toEqual([['lawyer_request', 'fuqarolik'], ['lawyer_request', 'boshqa']]);
  });

  it("hudud: region kaliti bor bo'lsa — aynan o'sha (null, '' va ro'yxatda yo'q qiymat — «farqi yo'q», hududsiz); kalit yo'q bo'lsa — hisobda saqlangani", async () => {
    // Buxorodagi advokat yaqinda so'rov olgan (navbatda oxirida turadi): hudud mos kelsa, baribir birinchi bo'lib oladi
    await h.db.doc('lawyers/5').set(lawyer(5, { region: 'Buxoro', lastLeadAt: Date.now() - 1000 }));
    const saved = [[6001, 'Buxoro'], [6002, 'Buxoro'], [6003, 'Buxoro'], [6004, 'Buxoro'], [6005, 'Buxoro'], [6006, 'Mars'], [6007, null], [6008, null]] as const;
    for (const [tgId, region] of saved) await h.db.doc(`accounts/${tgId}`).set({ id: tgId, name: 'Fuqaro', username: null, region });
    const of = (tgId: number) => leads().find((l) => l.tgId === tgId)!;
    const need = (tgId: number, extra: Record<string, unknown> = {}) => post(tgId, { action: 'need', area: 'mehnat', text: 'Oylik berilmadi', ...extra });
    const offerTo5 = (tgId: number) => to(5).find((m) => m.reply_markup?.inline_keyboard?.flat().some((b: { callback_data?: string }) => b.callback_data === `ld:t:${of(tgId).id}`))!.text as string;

    // Kalit yo'q (hudud yubormaydigan eski ilova): hisobda saqlangan hudud ishlatiladi
    expect(await need(6001)).toEqual({ status: 200, body: { ok: true, sent: 3, again: false }, cache: 'no-store' });
    expect([of(6001).region, of(6001).sentTo[0]]).toEqual(['Buxoro', 5]);
    // «Farqi yo'q»: null — hududi saqlangan odamning so'rovi ham hududsiz ketadi; bo'sh satr va ro'yxatda yo'q qiymat ham shunday
    for (const [tgId, region] of [[6002, null], [6003, ''], [6004, 'Mars']] as const) {
      expect((await need(tgId, { region })).body).toEqual({ ok: true, sent: 3, again: false });
      expect(of(tgId).region).toBeNull();
      expect(offerTo5(tgId)).not.toContain('Hudud:'); // advokat hududni ko'rmaydi
      expect(h.db.docs.get(`accounts/${tgId}`).region).toBe('Buxoro'); // saqlangan hudud o'zgarmaydi
    }
    expect(offerTo5(6001)).toContain('Hudud: Buxoro');
    // So'rovdagi yaroqli hudud ustun: fuqaro bu safar boshqa hududdan advokat so'rayapti — hisobdagisi o'zgarmaydi
    await need(6005, { region: 'Toshkent shahri' });
    expect([of(6005).region, of(6005).sentTo[2], h.db.docs.get('accounts/6005').region]).toEqual(['Toshkent shahri', 5, 'Buxoro']);
    // Kalit yo'q, hisobda ro'yxatda yo'q qiymat yoki null: so'rov hududsiz, lekin baribir yetib boradi
    expect([(await need(6006)).body, (await need(6007)).body]).toEqual(Array(2).fill({ ok: true, sent: 3, again: false }));
    expect([of(6006).region, of(6007).region]).toEqual([null, null]);
    // Hududi saqlanmagan odam so'rovda hudud yuboradi — o'sha bilan
    await need(6008, { region: 'Buxoro' });
    expect([of(6008).region, of(6008).sentTo[0]]).toEqual(['Buxoro', 5]);
    expect(h.regionWrites).toBe(0); // so'rov yuborish hisobdagi hududga tegmaydi
  });

  it("so'rovlar soni hisobga bog'langan: brauzer ID'sini almashtirib chegaradan o'tib bo'lmaydi", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post(CLIENT, { action: 'need' }, { uid: `browser-${i}-aaaa-bbbb` })).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 200, 429]);
    expect((await post(5002, { action: 'need' })).status).toBe(200); // shu manzildagi boshqa odam o'z hisobida
  });

  it("baza javob bermasa: so'rov adminlarga boradi; kabinet va qabul qilish — 503", async () => {
    const real = h.db;
    h.db = {
      ...real,
      doc: () => {
        throw new Error('quota exceeded');
      },
    };
    expect((await post(CLIENT, { action: 'need', text: 'Yordam kerak' })).body).toEqual({ ok: true, sent: 0, again: false });
    expect(to(900)[0].text).toMatch(new RegExp(`tg://user\\?id=${CLIENT}[\\s\\S]*Yordam kerak[\\s\\S]*bazaga yozilmadi`));
    expect(await cabinet(makeSession(1))).toMatchObject({ status: 503, body: { error: 'unavailable' }, cache: 'no-store' });
    expect(await post(1, { action: 'take', id: 'abcdefghij' })).toEqual({ status: 503, body: { error: 'unavailable' }, cache: 'no-store' });
  });
});

describe("/api/lawyers: so'rovni qabul qilish", () => {
  it("birinchi advokat kontaktni oladi; ololmagan advokat hech bir javobda mijozni ko'rmaydi", async () => {
    await post(CLIENT, { action: 'need', area: 'mehnat', text: 'Oylik berilmadi' });
    const [{ id }] = leads();
    const now = Date.now();
    const fresh = { id, area: 'mehnat', region: null, text: 'Oylik berilmadi', createdAt: now, state: 'new' };
    const before = [await cabinet(makeSession(1)), await cabinet(makeSession(2))];
    for (const c of before) expect(c.body).toMatchObject({ stats: { received: 1, taken: 0, open: 1 }, leads: [fresh] });

    const stranger = await post(5002, { action: 'take', id });
    expect(stranger).toEqual({ status: 403, body: { result: 'not_lawyer' }, cache: 'no-store' });
    expect(await post(8, { action: 'take', id })).toMatchObject({ status: 403, body: { result: 'not_lawyer' } }); // arizasi hali tasdiqlanmagan
    const other = await post(4, { action: 'take', id });
    expect(other).toMatchObject({ status: 403, body: { result: 'not_yours' } });
    // So'rov kelgandan keyin profili yashirin bo'lib qolgan advokat (ism to'liq emas, reyestrdan o'tmagan): «advokat emassiz» emas —
    // alohida javob: ilova kabinetni yopmaydi, tasdiqlash kerakligini aytadi (logic.ts: takeOutcome → 'hidden')
    await h.db.doc('lawyers/2').set({ name: 'A.C' }, { merge: true });
    const hidden = await post(2, { action: 'take', id });
    expect(hidden).toEqual({ status: 403, body: { result: 'hidden' }, cache: 'no-store' });
    expect(takeOutcome(hidden.status, hidden.body)).toEqual({ kind: 'hidden' });
    await h.db.doc('lawyers/2').set({ name: lawyer(2).name }, { merge: true });
    for (const bad of ['zzzzzzzzzz', '../accounts', undefined, { $ne: 1 }]) expect(await post(1, { action: 'take', id: bad })).toMatchObject({ status: 404, body: { result: 'gone' } });
    expect(leads()[0].status).toBe('open');

    // Botdagi taklif: qabul qilguncha ikkala advokat ham mijozni ko'rmaydi
    const offers = [to(1), to(2)];
    expect(offers.map((x) => x.length)).toEqual([1, 1]);
    h.sent.length = 0;
    const won = await post(1, { action: 'take', id });
    expect(won).toEqual({ status: 200, body: { result: 'ok', lead: { ...fresh, state: 'mine', takenAt: now, client: { name: 'Nodira Karimova', username: 'nodira_k', tgId: CLIENT } } }, cache: 'no-store' });
    const lost = await post(2, { action: 'take', id });
    expect(lost).toEqual({ status: 409, body: { result: 'taken' }, cache: 'no-store' });
    expect((await post(1, { action: 'take', id })).body).toEqual(won.body); // qayta bosish — o'sha javob, xabarlar takrorlanmaydi
    expect([to(CLIENT), to(1), to(900)].map((x) => x.length)).toEqual([1, 1, 1]);
    expect(to(1)[0].text).toContain(`tg://user?id=${CLIENT}`);
    expect(to(CLIENT)[0].reply_markup.inline_keyboard[0][0].web_app.url).toContain(`open=chat&lead=${id}`); // Davo ichidagi yozishma
    expect(to(CLIENT)[0].reply_markup.inline_keyboard).toHaveLength(1); // Telegram shaxsiy chatiga tugma yo'q

    const after = await cabinet(makeSession(2));
    expect(after.body).toEqual({ profile: expect.any(Object), stats: { received: 1, taken: 0, open: 0 }, leads: [{ ...fresh, state: 'taken', takenAt: now }] });
    expect((await cabinet(makeSession(1))).body).toMatchObject({ stats: { received: 1, taken: 1, open: 0 }, leads: [{ state: 'mine', client: { tgId: CLIENT } }] });

    // Qabul qilmagan advokat va begonalar ko'rgan hamma narsa: javoblar va botdan kelgan xabar
    const shown = JSON.stringify([before, offers, stranger, other, lost, after, to(2), to(4), to(8)]).replaceAll(id, '');
    for (const secret of SECRETS) expect(shown).not.toContain(secret);
  });
});

describe("/api/lawyers: kunlik qabul qilish chegarasi", () => {
  it("ma'lumot qatlami `limit` desa: 429 va `result: 'limit'`, mijoz haqida hech narsa yo'q; ilova uni «tez-tez bosildi»dan ajratadi", async () => {
    h.accept = async () => ({ result: 'limit' });
    const r = await post(1, { action: 'take', id: 'abcdefghij' });
    expect(r).toEqual({ status: 429, body: { result: 'limit' }, cache: 'no-store' });
    expect(takeOutcome(r.status, r.body)).toEqual({ kind: 'limit' });
    // So'rovlar cheklovi (10 daqiqada 30 ta bosish) ham 429 qaytaradi, lekin `result`siz: ilova uni «birozdan keyin urinib ko'ring» deb o'qiydi
    h.accept = async () => ({ result: 'ok' });
    for (let i = 0; i < 29; i++) expect((await post(1, { action: 'take', id: 'abcdefghij' })).status).toBe(200);
    const busy = await post(1, { action: 'take', id: 'abcdefghij' });
    expect(busy).toMatchObject({ status: 429, body: { error: expect.any(String) }, cache: 'no-store' });
    expect(busy.body.result).toBeUndefined();
    expect(takeOutcome(busy.status, busy.body)).toEqual({ kind: 'busy' });
  });

  it("haqiqiy oqim: advokat bir kunda LEAD_TAKE_DAILY ta so'rov qabul qiladi; keyingisi — limit, so'rov ochiq qoladi", async () => {
    // Har xil fuqarolardan chegaradan bitta ko'p so'rov: hammasi mehnat bo'yicha ikkala advokatga (1 va 2) boradi
    for (let i = 0; i <= LEAD_TAKE_DAILY; i++) expect((await post(6000 + i, { action: 'need', area: 'mehnat', text: `Savol ${i}` })).body).toEqual({ ok: true, sent: 2, again: false });
    const ids = leads().map((l) => l.id as string);
    expect(ids).toHaveLength(LEAD_TAKE_DAILY + 1);
    const extra = ids.pop()!;
    for (const id of ids) expect((await post(1, { action: 'take', id })).body).toMatchObject({ result: 'ok', lead: { id, state: 'mine' } });

    h.sent.length = 0;
    const over = await post(1, { action: 'take', id: extra });
    expect(over).toEqual({ status: 429, body: { result: 'limit' }, cache: 'no-store' });
    expect(takeOutcome(over.status, over.body)).toEqual({ kind: 'limit' });
    expect(h.sent).toEqual([]); // hech kimga xabar ketmaydi: so'rov qabul qilinmadi
    // Ilova so'rovni ro'yxatda yangi holicha qoldiradi — serverda ham u ochiq, sonlar o'zgarmagan
    const mine = await cabinet(makeSession(1));
    const seen = cabinetOutcome(mine.status, mine.body);
    if (seen.kind !== 'ok') throw new Error('kabinet ochilmadi');
    expect(seen.cabinet.stats).toEqual({ received: LEAD_TAKE_DAILY + 1, taken: LEAD_TAKE_DAILY, open: 1 });
    expect(seen.cabinet.leads.find((l) => l.id === extra)).toMatchObject({ state: 'new' });
    expect(applyTake(seen.cabinet, extra, { kind: 'limit' })).toBe(seen.cabinet);

    // Ertasi kuni (Toshkent vaqti bilan) chegara yangilanadi: o'sha so'rovni endi qabul qilish mumkin
    vi.setSystemTime(Date.now() + 24 * HOUR);
    expect(await post(1, { action: 'take', id: extra })).toMatchObject({ status: 200, body: { result: 'ok', lead: { id: extra, state: 'mine' } } });
  });
});

// Ilova va server alohida yozilgan. Bu yerda ilovaning o'z funksiyalari (so'rov tanasini tuzish va javobni o'qish —
// src/components/cabinet/logic.ts) haqiqiy server javoblari bilan uchrashadi: maydon nomi yoki holat kodi bir tomonda o'zgarsa, shu sinov yiqiladi.
describe('ilova va server bir-birini tushunadi', () => {
  const need = async (tgId: number | undefined, draft: NeedDraft, lang: Lang = 'uz') => {
    const r = await post(tgId, needBody(draft, lang));
    return needOutcome(r.status, r.body);
  };
  const read = async (tgId?: number) => {
    const r = await cabinet(tgId ? makeSession(tgId) : undefined);
    return cabinetOutcome(r.status, r.body);
  };
  const take = async (tgId: number, id: string) => {
    const r = await post(tgId, { action: 'take', id });
    return takeOutcome(r.status, r.body);
  };

  it("so'rov yuborish: ilova tuzgan tana qabul qilinadi, har javob to'g'ri o'qiladi", async () => {
    expect(await need(CLIENT, { area: 'mehnat', region: 'Toshkent shahri', text: ' Oylik berilmadi.\r\nPasportim AB1234567 ' }, 'ru')).toEqual({ kind: 'sent', sent: 2 });
    expect(leads()[0]).toMatchObject({ tgId: CLIENT, area: 'mehnat', region: 'Toshkent shahri', lang: 'ru', text: 'Oylik berilmadi.\nPasportim [PASPORT]' });
    expect(await need(undefined, { text: 'Savol' })).toEqual({ kind: 'auth' });
    // Bitta hisobdan ketma-ket: birinchisi yuboriladi, keyingilari — «so'rovingiz bor», chegaradan keyin — «birozdan keyin»
    const kinds: string[] = [];
    for (let i = 0; i < 7; i++) kinds.push((await need(5002, { area: 'uy' })).kind); // uy-joy bo'yicha advokat yo'q — qolgan uchtasiga
    expect(kinds).toEqual(['sent', 'again', 'again', 'again', 'again', 'again', 'busy']);
    for (const id of [1, 2, 4]) await h.db.doc(`lawyers/${id}`).set({ status: 'rejected' }, { merge: true });
    expect(await need(5003, { text: 'Hech kim yo‘q paytdagi savol' })).toEqual({ kind: 'queued' });
    h.db = { ...h.db, runTransaction: async () => Promise.reject(new Error('quota exceeded')) };
    process.env.ADMIN_TG_ID = '';
    expect(await need(5004, { text: 'Baza ham, admin ham javob bermadi' })).toEqual({ kind: 'error' }); // ilova «qayta yuborish»ni ko'rsatadi
  });

  it("kabinet va qabul qilish: javoblar to'g'ri o'qiladi; ekrandagi darhol o'zgarish serverdagi holatga teng", async () => {
    await need(CLIENT, { area: 'mehnat', text: 'Oylik berilmadi' });
    const [{ id }] = leads();
    const now = Date.now();
    const fresh = { id, area: 'mehnat', region: null, text: 'Oylik berilmadi', createdAt: now, state: 'new' };
    const opened = (n: number) => ({ kind: 'ok', cabinet: { profile: { name: lawyer(n).name, username: `adv_${n}`, area: 'mehnat', region: 'Toshkent shahri', verified: false, hidden: false, review: false }, stats: { received: 1, taken: 0, open: 1 }, leads: [fresh] } });
    const [mine, theirs] = [await read(1), await read(2)];
    expect([mine, theirs]).toEqual([opened(1), opened(2)]);
    expect([await read(), await read(CLIENT), await read(8)]).toEqual([{ kind: 'auth' }, { kind: 'denied' }, { kind: 'denied' }]);

    expect([await take(5002, id), await take(4, id), await take(1, 'zzzzzzzzzz')]).toEqual([{ kind: 'not_lawyer' }, { kind: 'not_yours' }, { kind: 'gone' }]);
    const won = await take(1, id);
    expect(won).toEqual({ kind: 'ok', lead: { ...fresh, state: 'mine', takenAt: now, client: { name: 'Nodira Karimova', username: 'nodira_k', tgId: CLIENT } } });
    const lost = await take(2, id);
    expect(lost).toEqual({ kind: 'taken' });

    // Ilova javob kelishi bilan ekranni o'zi o'zgartiradi (applyTake): keyingi yangilanishda serverdan aynan shu holat keladi
    if (mine.kind !== 'ok' || theirs.kind !== 'ok') throw new Error('kabinet ochilmadi');
    expect(await read(1)).toEqual({ kind: 'ok', cabinet: applyTake(mine.cabinet, id, won) });
    const after = await read(2);
    expect(after).toMatchObject({ kind: 'ok', cabinet: applyTake(theirs.cabinet, id, lost) });
    // Ulgurmagan advokatning ilovasi o'qigan hamma narsada mijoz yo'q
    const seen = JSON.stringify([theirs, lost, after]).replaceAll(id, '');
    for (const secret of SECRETS) expect(seen).not.toContain(secret);
  });
});

/** Telegram Mini App beradigan imzolangan ma'lumot (bot tokeni bilan) */
const signInit = (user: Record<string, unknown>) => {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000) - 5), query_id: 'AAE', user: JSON.stringify(user) });
  const check = [...p.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  p.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update(check).digest('hex'));
  return p.toString();
};
const login = async (id: number) => answer(await auth.POST(request('/api/auth', { body: { initData: signInit({ id, first_name: 'Test' }) } })));
const me = async (id: number) => answer(await auth.POST(request('/api/auth', { body: { action: 'me', session: makeSession(id) } })));

describe('/api/auth: fuqaroning hududi', () => {
  /** { action: 'region', session, region }; `raw` — tanani o'zi beradi (maydon umuman yo'q holat uchun), `header` — sessiya sarlavhada */
  const setRegion = async (session: unknown, region: unknown, extra: { uid?: string; header?: string; raw?: Record<string, unknown> } = {}) =>
    answer(await auth.POST(request('/api/auth', { body: extra.raw ?? { action: 'region', session, region }, uid: extra.uid, session: extra.header })));
  const saved = (tgId: number) => h.db.docs.get(`accounts/${tgId}`)?.region;

  it("tanlangan hudud saqlanadi va `me` hamda kirish javobida qaytadi; null — tanlovni olib tashlaydi", async () => {
    expect((await me(CLIENT)).body.region).toBeNull();
    expect(await setRegion(makeSession(CLIENT), 'Samarqand')).toEqual({ status: 200, body: { ok: true, region: 'Samarqand' }, cache: 'no-store' });
    expect(h.db.docs.get(`accounts/${CLIENT}`)).toEqual({ id: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', lang: 'uz', region: 'Samarqand' }); // hisobning qolgan maydonlari joyida
    expect((await me(CLIENT)).body).toEqual({ pro: false, proUntil: null, admin: false, lawyer: null, region: 'Samarqand' });
    expect((await login(CLIENT)).body.user).toEqual({ id: CLIENT, name: 'Test', username: null, lawyer: null, region: 'Samarqand' });
    expect([(await me(5002)).body.region, saved(5002)]).toEqual([null, undefined]); // boshqa hisobga ta'sir qilmaydi

    expect((await setRegion(makeSession(CLIENT), "Qoraqalpog'iston")).body).toEqual({ ok: true, region: "Qoraqalpog'iston" });
    expect((await me(CLIENT)).body.region).toBe("Qoraqalpog'iston");
    expect(await setRegion(makeSession(CLIENT), null)).toEqual({ status: 200, body: { ok: true, region: null }, cache: 'no-store' });
    expect(saved(CLIENT)).toBeNull();
    expect([(await me(CLIENT)).body.region, (await login(CLIENT)).body.user.region]).toEqual([null, null]);
    // Bazada ro'yxatda yo'q qiymat turgan bo'lsa ham ilovaga chiqmaydi
    await h.db.doc('accounts/5002').set({ region: 'Mars' }, { merge: true });
    expect([(await me(5002)).body.region, (await login(5002)).body.user.region]).toEqual([null, null]);
  });

  it("ro'yxatda yo'q qiymat — 400: hech narsa yozilmaydi, avvalgi tanlov joyida qoladi", async () => {
    await setRegion(makeSession(CLIENT), 'Buxoro');
    for (const bad of ['Mars', '', 'buxoro', ' Buxoro', 'Buxoro viloyati', 3, 0, true, ['Buxoro'], { region: 'Buxoro' }]) {
      expect(await setRegion(makeSession(CLIENT), bad)).toMatchObject({ status: 400, body: { error: 'region' } });
    }
    // Maydonning o'zi yo'q: bu «tanlovni olib tashlash» emas (uning uchun aniq null yuboriladi)
    expect(await setRegion(null, null, { raw: { action: 'region', session: makeSession(CLIENT) } })).toMatchObject({ status: 400, body: { error: 'region' } });
    expect([h.regionWrites, saved(CLIENT)]).toEqual([1, 'Buxoro']);
  });

  it("sessiyasiz yoki yaroqsiz sessiya bilan — 401: hech kimning hisobiga yozilmaydi", async () => {
    for (const session of [undefined, null, '', 'soxta', 12345, `${makeSession(CLIENT)}x`, makeSession(CLIENT, Date.now() - 31 * 24 * HOUR)]) {
      expect(await setRegion(session, 'Buxoro')).toMatchObject({ status: 401, body: { error: 'session' } });
    }
    // `me` kabi: sessiya so'rov tanasida keladi — faqat sarlavhadagisi yetarli emas
    expect(await setRegion(undefined, 'Buxoro', { header: makeSession(CLIENT) })).toMatchObject({ status: 401, body: { error: 'session' } });
    expect([h.regionWrites, saved(CLIENT)]).toEqual([0, undefined]);
  });

  it("cheklov hisobga bog'langan: 10 daqiqada 20 marta, ortig'i bazaga yozilmaydi; brauzer ID'sini almashtirish yordam bermaydi", async () => {
    const session = makeSession(CLIENT);
    // Yaroqsiz so'rovlar sanalmaydi: ular bazaga yozmaydi va odamning chegarasini yemaydi
    for (let i = 0; i < 25; i++) expect((await setRegion(session, `Mars-${i}`)).status).toBe(400);
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await setRegion(session, LAW_REGIONS[i % LAW_REGIONS.length], { uid: `browser-${i}-aaaa-bbbb` })).status);
    expect([codes.slice(0, 20).every((c) => c === 200), codes.slice(20)]).toEqual([true, [429, 429]]);
    expect([h.regionWrites, saved(CLIENT)]).toEqual([20, LAW_REGIONS[19 % LAW_REGIONS.length]]);
    expect((await setRegion(makeSession(5002), 'Buxoro')).status).toBe(200); // shu manzildagi boshqa hisob o'z hisobida
    expect((await me(CLIENT)).status).toBe(200); // holat so'rovi alohida sanaladi
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect((await setRegion(session, null)).status).toBe(200); // 10 daqiqadan keyin yana ochiladi
  });

  it("hududni yozish bazadan hech narsa o'qimaydi: bitta yozuv", async () => {
    const real = h.db;
    let reads = 0;
    h.db = {
      ...real,
      doc: (path: string) => ({ ...real.doc(path), get: () => (reads++, real.doc(path).get()) }),
      collection: (name: string) => (reads++, real.collection(name)),
      runTransaction: (fn: (tx: unknown) => Promise<unknown>) => (reads++, real.runTransaction(fn)),
    };
    expect((await setRegion(makeSession(CLIENT), 'Xorazm')).status).toBe(200);
    expect([reads, h.regionWrites, saved(CLIENT)]).toEqual([0, 1, 'Xorazm']);
  });

  it("baza yozuvni tasdiqlamasa (rad etdi yoki 3 soniyada ulgurmadi) — 503: ilovaga «saqlandi» deyilmaydi, avvalgi tanlov joyida", async () => {
    expect((await setRegion(makeSession(CLIENT), 'Buxoro')).status).toBe(200);
    h.regionFails = true;
    for (const region of ['Xorazm', null]) expect(await setRegion(makeSession(CLIENT), region)).toEqual({ status: 503, body: { error: 'unavailable' }, cache: 'no-store' });
    h.regionFails = false;
    expect([saved(CLIENT), (await me(CLIENT)).body.region]).toEqual(['Buxoro', 'Buxoro']);
    // Baza tuzalgach xuddi shu so'rov o'tadi
    expect(await setRegion(makeSession(CLIENT), 'Xorazm')).toEqual({ status: 200, body: { ok: true, region: 'Xorazm' }, cache: 'no-store' });
  });
});

describe('/api/auth: advokat holati', () => {
  it('kirish va `me` javobida holat bor: tasdiqlangan, kutayotgan yoki advokat emas', async () => {
    const approved = await login(1);
    expect(approved).toMatchObject({ status: 200, body: { user: { id: 1, name: 'Test', username: null, lawyer: 'approved' }, session: expect.any(String) } });
    expect((await login(8)).body.user.lawyer).toBe('pending');
    expect((await login(5002)).body.user).toEqual({ id: 5002, name: 'Test', username: null, lawyer: null, region: null });
    expect(await me(1)).toEqual({ status: 200, body: { pro: false, proUntil: null, admin: false, lawyer: 'approved', region: null }, cache: 'no-store' });
    expect((await me(8)).body.lawyer).toBe('pending');
    expect((await me(900)).body).toEqual({ pro: true, proUntil: null, admin: true, lawyer: null, region: null });
    // Ilova shu qiymatlarni o'z funksiyasi bilan o'qiydi. Holat nomlari ikki tomonda alohida e'lon qilingan
    // (serverda LawyerStatus, ilovada LawyerState): biri o'zgarsa, quyidagi qatorda tsc xato beradi.
    const sameNames: [LawyerState] extends [LawyerStatus] ? ([LawyerStatus] extends [LawyerState] ? true : never) : never = true;
    expect(sameNames).toBe(true);
    expect([approved.body.user.lawyer, (await me(8)).body.lawyer, (await me(5002)).body.lawyer].map(asLawyerState)).toEqual(['approved', 'pending', null]);
  });

  it("`me` cheklovi tasdiqlangan Telegram hisobiga bog'langan: brauzer ID'sini almashtirib o'tib bo'lmaydi", async () => {
    const meAs = async (session: string, i: number) => (await auth.POST(request('/api/auth', { body: { action: 'me', session }, uid: `browser-${i}-aaaa-bbbb` }))).status;
    // Yaroqsiz sessiya hech kimning hisobiga yozilmaydi: begona odam advokatning chegarasini to'ldirib qo'ya olmaydi
    for (let i = 0; i < 45; i++) expect(await meAs(`${makeSession(1)}x`, 1000 + i)).toBe(401);
    const codes: number[] = [];
    for (let i = 0; i < 42; i++) codes.push(await meAs(makeSession(1), i)); // har so'rov yangi brauzer ID bilan
    expect(codes.slice(0, 40).every((c) => c === 200)).toBe(true);
    expect(codes.slice(40)).toEqual([429, 429]);
    expect(await meAs(makeSession(2), 500)).toBe(200); // shu manzildagi boshqa hisob o'z hisobida
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect(await meAs(makeSession(1), 501)).toBe(200); // 10 daqiqadan keyin yana ochiladi
  });

  it("kirish cheklovi ham hisobga bog'langan: 10 daqiqada 12 marta, ortig'i bazaga yozilmaydi", async () => {
    const signIn = async (i: number, first_name: string) => answer(await auth.POST(request('/api/auth', { body: { initData: signInit({ id: 5002, first_name }) }, uid: `browser-${i}-aaaa-bbbb` })));
    for (let i = 0; i < 12; i++) expect((await signIn(i, 'Test')).status).toBe(200);
    const over = await signIn(12, 'Boshqa');
    expect(over).toMatchObject({ status: 429, cache: 'no-store' });
    expect(over.body.session).toBeUndefined();
    expect(h.db.docs.get('accounts/5002').name).toBe('Test'); // o'n uchinchi kirish hisobni o'zgartirmadi
    expect((await answer(await auth.POST(request('/api/auth', { body: { initData: signInit({ id: 5003, first_name: 'Test' }) }, uid: 'browser-0-aaaa-bbbb' })))).status).toBe(200); // boshqa hisob kira oladi
    // `me` va kirish alohida hisoblanadi: kirish chegarasi to'lgan hisobning obuna holati baribir yangilanadi
    expect((await me(5002)).status).toBe(200);
  });

  it("zal: bitta Wi-Fi manzilidan 200 kishi ilovani ochadi (har biri — kirish va uchta holat so'rovi) — hech kim jimgina mehmon bo'lib qolmaydi", async () => {
    const statuses = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const id = 60_000 + i;
      const uid = `hall-browser-${i}-aaaa`;
      // Birinchi ochilish: sessiya hali yo'q — kirish so'rovi manzil bo'yicha sanaladi
      const signed = await answer(await auth.POST(request('/api/auth', { body: { initData: signInit({ id, first_name: 'Zal' }) }, uid })));
      statuses.add(signed.status);
      // Keyingi so'rovlarni ilova sessiya sarlavhasi bilan yuboradi: ular hisobi bo'yicha sanaladi, manzil chegarasini yemaydi
      for (let k = 0; k < 3; k++) statuses.add((await auth.POST(request('/api/auth', { body: { action: 'me', session: signed.body.session }, session: signed.body.session, uid }))).status);
    }
    expect([...statuses]).toEqual([200]);
  });

  it("sessiyasiz (kimligi noma'lum) so'rovlar avvalgidek manzil va brauzer ID bo'yicha cheklanadi; sessiyali so'rovlar — hisobi bo'yicha", async () => {
    const anon = async (uid: string) => (await auth.POST(request('/api/auth', { body: { action: 'me', session: 'soxta' }, uid }))).status;
    const one: number[] = [];
    for (let i = 0; i < 62; i++) one.push(await anon('one-browser-aaaa-bbbb'));
    expect([one.slice(0, 60).every((c) => c === 401), one.slice(60)]).toEqual([true, [429, 429]]);
    let passed = 0;
    for (let i = 0; i < 700; i++) if ((await anon(`rotating-${i}-aaaa-bbbb`)) === 401) passed++;
    expect(passed).toBe(600 - 62); // manzilga 10 daqiqada 600 ta (yuqoridagi 62 ta shu manzildan)
    // Shu manzildagi kirgan odam bundan qat'i nazar o'z holatini oladi
    const session = makeSession(1);
    expect((await auth.POST(request('/api/auth', { body: { action: 'me', session }, session }))).status).toBe(200);
    // Sessiya sarlavhasi ham cheksiz emas: bitta hisobga 10 daqiqada 120 ta so'rov (yaroqsiz tana bilan ham)
    const mine = makeSession(2);
    const codes: number[] = [];
    for (let i = 0; i < 122; i++) codes.push((await auth.POST(request('/api/auth', { body: { action: 'widget-yoq' }, session: mine }))).status);
    expect([codes.slice(0, 119).every((c) => c === 401), codes.slice(120)]).toEqual([true, [429, 429]]);
  });

  it("advokatlar yozuvini o'qib bo'lmasa ham kirish to'xtamaydi — holat null", async () => {
    const real = h.db;
    h.db = {
      ...real,
      doc: (path: string) => {
        if (path.startsWith('lawyers/')) throw new Error('boom');
        return real.doc(path);
      },
    };
    expect(await login(1)).toMatchObject({ status: 200, body: { user: { id: 1, lawyer: null }, session: expect.any(String) } });
    expect(await me(1)).toMatchObject({ status: 200, body: { admin: false, lawyer: null } });
  });
});

describe('/api/auth me: hisob o\'qilmasa hudud maydoni yuborilmaydi', () => {
  it("baza xato bersa javobda region kaliti yo'q (ilova qurilmadagi tanlovni o'zgartirmaydi); hisob yo'q bo'lsa — null", async () => {
    const id = 7300;
    const orig = h.db.doc.bind(h.db);
    h.db.doc = ((p: string) => (p === `accounts/${id}` ? { ...orig(p), get: () => Promise.reject(Object.assign(new Error('14 UNAVAILABLE'), { code: 14 })) } : orig(p))) as typeof h.db.doc;
    try {
      const body = (await me(id)).body;
      expect(Object.hasOwn(body, 'region')).toBe(false);
    } finally {
      h.db.doc = orig;
    }
    expect((await me(id)).body.region).toBeNull();
  });
});
