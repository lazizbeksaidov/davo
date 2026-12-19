// /api/lawyers (ochiq ro'yxat, kabinet, so'rov yuborish va qabul qilish) hamda /api/auth dagi advokat holati:
// haqiqiy modullar, xotiradagi baza va soxta Telegram bilan — so'rovdan javobgacha.
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import { asLawyerState, type LawyerState } from '../src/account';
import { applyTake, cabinetOutcome, needBody, needOutcome, takeOutcome, type NeedDraft } from '../src/components/cabinet/logic';
import type { Lang } from '../src/domain/lang';
import type { LawyerStatus } from '../src/server/lawyers';

const h = vi.hoisted(() => ({
  db: null as any,
  sent: [] as { method: string; body: Record<string, any> }[],
  events: [] as [string, string | undefined][],
}));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => h.db,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
  incrementWindow: async () => null,
  recordEvent: async (type: string, opts: { detail?: string } = {}) => void h.events.push([type, opts.detail]),
  upsertAccount: async (u: { id: number; first_name?: string; last_name?: string; username?: string }) => {
    await h.db.doc(`accounts/${u.id}`).set({ id: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(' '), username: u.username || null }, { merge: true });
    return { isNew: false };
  },
}));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    return { ok: true };
  },
}));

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
const lawyer = (tgId: number, extra: Record<string, unknown> = {}) => ({ tgId, name: `Advokat ${tgId}`, username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra });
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
  for (const l of [lawyer(1), lawyer(2), lawyer(4, { area: 'oila' }), lawyer(8, { status: 'pending' })]) await h.db.doc(`lawyers/${l.tgId}`).set(l);
  await h.db.doc(`accounts/${CLIENT}`).set({ id: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', lang: 'uz' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/api/lawyers: ochiq ro'yxat va kabinet", () => {
  it("ochiq ro'yxat o'zgarmagan: faqat tasdiqlanganlar, faqat to'rtta maydon, qisqa kesh", async () => {
    await h.db.doc('lawyers/1').set({ lastLeadAt: 5, leadsSent: 3, leadsTaken: 1 }, { merge: true });
    const res = await api.GET(request('/api/lawyers', { session: makeSession(1) }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=15');
    expect(await res.json()).toEqual({ lawyers: [1, 2, 4].map((id) => ({ name: `Advokat ${id}`, username: `adv_${id}`, area: id === 4 ? 'oila' : 'mehnat', region: 'Toshkent shahri' })) });
  });

  it("kabinet: sessiyasiz 401, advokat bo'lmasa 403 (ariza holati bilan), advokatga 200 — hech biri keshlanmaydi", async () => {
    expect(await cabinet()).toEqual({ status: 401, body: { error: 'session' }, cache: 'no-store' });
    expect(await cabinet(`${makeSession(1)}x`)).toMatchObject({ status: 401, body: { error: 'session' } });
    expect(await cabinet(makeSession(1, Date.now() - 31 * 24 * HOUR))).toMatchObject({ status: 401 }); // muddati o'tgan
    expect(await cabinet(makeSession(CLIENT))).toEqual({ status: 403, body: { error: 'not_lawyer', status: null }, cache: 'no-store' });
    expect(await cabinet(makeSession(8))).toMatchObject({ status: 403, body: { error: 'not_lawyer', status: 'pending' } });
    expect(await cabinet(makeSession(1))).toEqual({
      status: 200,
      body: { profile: { name: 'Advokat 1', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri' }, stats: { received: 0, taken: 0, open: 0 }, leads: [] },
      cache: 'no-store',
    });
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
    await h.db.doc('accounts/5002').set({ name: 'Sardor', username: null, lang: 'en' });
    expect((await post(5002, { action: 'need', area: 'qarz', region: 42, text: { a: 1 }, lang: 'xx' })).body).toEqual({ ok: true, sent: 3, again: false }); // fuqarolik bo'yicha advokat yo'q — qolganlarga
    expect(leads()[0]).toMatchObject({ tgId: 5002, name: 'Sardor', username: null, area: 'fuqarolik', region: null, text: '', lang: 'en' });
    expect((await post(5003, { action: 'need', area: 'kosmos', text: 'x'.repeat(9000) })).body).toMatchObject({ ok: true, again: false });
    expect(leads()[1]).toMatchObject({ tgId: 5003, name: 'Foydalanuvchi', username: null, area: null, lang: 'uz' });
    expect(leads()[1].text).toHaveLength(700);
    expect(h.events).toEqual([['lawyer_request', 'fuqarolik'], ['lawyer_request', 'boshqa']]);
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
    expect(to(CLIENT)[0].reply_markup.inline_keyboard[0][0].url).toBe('https://t.me/adv_1');

    const after = await cabinet(makeSession(2));
    expect(after.body).toEqual({ profile: expect.any(Object), stats: { received: 1, taken: 0, open: 0 }, leads: [{ ...fresh, state: 'taken', takenAt: now }] });
    expect((await cabinet(makeSession(1))).body).toMatchObject({ stats: { received: 1, taken: 1, open: 0 }, leads: [{ state: 'mine', client: { tgId: CLIENT } }] });

    // Qabul qilmagan advokat va begonalar ko'rgan hamma narsa: javoblar va botdan kelgan xabar
    const shown = JSON.stringify([before, offers, stranger, other, lost, after, to(2), to(4), to(8)]).replaceAll(id, '');
    for (const secret of SECRETS) expect(shown).not.toContain(secret);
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
    const opened = (n: number) => ({ kind: 'ok', cabinet: { profile: { name: `Advokat ${n}`, username: `adv_${n}`, area: 'mehnat', region: 'Toshkent shahri' }, stats: { received: 1, taken: 0, open: 1 }, leads: [fresh] } });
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

describe('/api/auth: advokat holati', () => {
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

  it('kirish va `me` javobida holat bor: tasdiqlangan, kutayotgan yoki advokat emas', async () => {
    const approved = await login(1);
    expect(approved).toMatchObject({ status: 200, body: { user: { id: 1, name: 'Test', username: null, lawyer: 'approved' }, session: expect.any(String) } });
    expect((await login(8)).body.user.lawyer).toBe('pending');
    expect((await login(5002)).body.user).toEqual({ id: 5002, name: 'Test', username: null, lawyer: null });
    expect(await me(1)).toEqual({ status: 200, body: { pro: false, proUntil: null, admin: false, lawyer: 'approved' }, cache: 'no-store' });
    expect((await me(8)).body.lawyer).toBe('pending');
    expect((await me(900)).body).toEqual({ pro: true, proUntil: null, admin: true, lawyer: null });
    // Ilova shu qiymatlarni o'z funksiyasi bilan o'qiydi. Holat nomlari ikki tomonda alohida e'lon qilingan
    // (serverda LawyerStatus, ilovada LawyerState): biri o'zgarsa, quyidagi qatorda tsc xato beradi.
    const sameNames: [LawyerState] extends [LawyerStatus] ? ([LawyerStatus] extends [LawyerState] ? true : never) : never = true;
    expect(sameNames).toBe(true);
    expect([approved.body.user.lawyer, (await me(8)).body.lawyer, (await me(5002)).body.lawyer].map(asLawyerState)).toEqual(['approved', 'pending', null]);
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
