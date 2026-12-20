// Davo ichidagi yozishma (src/server/lead-chat.ts va /api/lawyers dagi yo'llari): kim o'qiy va yoza oladi, xabarlar tartibi va `after`,
// Telegram eslatmasi (minutiga bittadan ko'p emas), yozishmalar ro'yxati, AI xulosasi bilan so'rov. Xotiradagi baza, soxta Telegram va model.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_TEXT_MAX } from '../src/domain/chat';
import { fakeDb } from './helpers/fake-db';

const h = vi.hoisted(() => ({ db: null as any, sent: [] as { method: string; body: Record<string, any> }[], tgFail: false }));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => h.db,
  dbHealthy: () => true,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
  incrementWindow: async () => null,
  recordEvent: async () => {},
}));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (method: string, body: Record<string, any>) => {
    if (h.tgFail) throw new Error('telegram down');
    h.sent.push({ method, body });
    return { ok: true };
  },
}));
vi.mock('../src/server/billing.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/billing')>()),
  adminIds: async () => [],
  getAccount: async (id: number) => h.db?.docs.get(`accounts/${id}`),
}));

const C = await import('../src/server/lead-chat');
const api = await import('../api/lawyers');
const { makeSession } = await import('../src/server/telegram');
const { resetLimits } = await import('../src/server/ratelimit');
const { chatUrl } = await import('../src/server/lead-flow');

const CLIENT = 77550011;
const LAWYER = 1;
const OTHER = 2;
const TAKEN = 'aaaaaaaaaa';
const OPEN = 'bbbbbbbbbb';
const T0 = Date.UTC(2026, 11, 20, 6);

const lead = (id: string, extra: Record<string, unknown> = {}) => ({
  id, tgId: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', area: 'mehnat', region: 'Toshkent shahri', text: 'Oylik berilmadi', lang: 'uz',
  createdAt: T0 - 3_600_000, status: 'open', sentTo: [LAWYER, OTHER], rounds: 1, ...extra,
});

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.TELEGRAM_BOT_TOKEN = '1:test-token';
  resetLimits();
  C.resetChatCache();
  h.db = fakeDb();
  h.sent.length = 0;
  h.tgFail = false;
  await h.db.doc(`lawyers/${LAWYER}`).set({ tgId: LAWYER, name: 'KARIMOV ALISHER', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', status: 'approved', verified: true, createdAt: 1 });
  await h.db.doc(`lawyers/${OTHER}`).set({ tgId: OTHER, name: '⚖️ Advokat Bobur 24/7', username: 'adv_2', area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1 });
  await h.db.doc(`accounts/${LAWYER}`).set({ langPick: 'ru' });
  await h.db.doc(`leads/${TAKEN}`).set(lead(TAKEN, { status: 'taken', takenBy: LAWYER, takenAt: T0 - 1_800_000, summary: 'Muammo: oylik.' }));
  await h.db.doc(`leads/${OPEN}`).set(lead(OPEN, { createdAt: T0 - 60_000 }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sendChat va readChat', () => {
  it("begona — forbidden, qabul qilinmagan so'rov — not_taken, yo'q so'rov — gone, bo'sh matn — empty", async () => {
    expect(await C.sendChat(TAKEN, 999, 'salom')).toEqual({ error: 'forbidden' });
    expect(await C.sendChat(TAKEN, OTHER, 'salom')).toEqual({ error: 'forbidden' }); // so'rov unga ham yuborilgan, lekin boshqasi qabul qilgan
    expect(await C.sendChat(OPEN, CLIENT, 'salom')).toEqual({ error: 'not_taken' });
    expect(await C.sendChat(OPEN, LAWYER, 'salom')).toEqual({ error: 'forbidden' });
    expect(await C.sendChat('zzzzzzzzzz', CLIENT, 'salom')).toEqual({ error: 'gone' });
    expect(await C.sendChat('../x', CLIENT, 'salom')).toEqual({ error: 'gone' });
    expect(await C.sendChat(TAKEN, CLIENT, '  <>  ')).toEqual({ error: 'empty' });
    expect(await C.sendChat(TAKEN, CLIENT, 42)).toEqual({ error: 'empty' });
    expect(await C.readChat(TAKEN, 999)).toEqual({ error: 'forbidden' });
    expect(await C.readChat(TAKEN, OTHER)).toEqual({ error: 'forbidden' });
    expect(await C.readChat('zzzzzzzzzz', CLIENT)).toEqual({ error: 'gone' });
    expect([...h.db.docs.keys()].some((p: string) => p.includes('/messages/'))).toBe(false);
    expect(h.sent).toEqual([]);
  });

  it("matn tozalanadi: <> olib tashlanadi, pasport/JShShIR/karta yashiriladi, telefon qoladi, CHAT_TEXT_MAX gacha kesiladi", async () => {
    const r = (await C.sendChat(TAKEN, CLIENT, ' <b>Salom</b> AA1234567 12345678901234 8600 1234 5678 9012 +998 90 123 45 67 ')) as any;
    expect(r.message).toMatchObject({ from: 'client', text: 'bSalom/b [PASPORT] [JSHSHIR] [KARTA] +998 90 123 45 67', at: T0 });
    const long = (await C.sendChat(TAKEN, LAWYER, 'ж'.repeat(5000))) as any;
    expect(long.message.text).toHaveLength(CHAT_TEXT_MAX);
  });

  it("xabarlar vaqt tartibida, `after` dan keyingilari; bir millisoniyadagi xabarlar ham yo'qolmaydi; so'rovda oxirgi xabar belgisi", async () => {
    const a = (await C.sendChat(TAKEN, CLIENT, 'birinchi')) as any;
    const b = (await C.sendChat(TAKEN, LAWYER, 'ikkinchi')) as any; // soat to'xtagan: vaqt baribir o'sadi
    vi.setSystemTime(T0 + 5_000);
    const c = (await C.sendChat(TAKEN, CLIENT, 'uchinchi')) as any;
    expect([a.message.at, b.message.at, c.message.at]).toEqual([T0, T0 + 1, T0 + 5_000]);

    const all = (await C.readChat(TAKEN, LAWYER)) as any;
    expect(all.messages.map((m: any) => [m.from, m.text])).toEqual([['client', 'birinchi'], ['lawyer', 'ikkinchi'], ['client', 'uchinchi']]);
    expect(all.messages[0]).toEqual(a.message);
    expect(((await C.readChat(TAKEN, CLIENT, a.message.at)) as any).messages.map((m: any) => m.text)).toEqual(['ikkinchi', 'uchinchi']);
    expect(((await C.readChat(TAKEN, CLIENT, c.message.at)) as any).messages).toEqual([]);
    expect(h.db.docs.get(`leads/${TAKEN}`)).toMatchObject({ lastMsgAt: T0 + 5_000, lastFrom: 'client', status: 'taken', takenBy: LAWYER });
    expect(h.db.docs.get(`leads/${TAKEN}/messages/${a.message.id}`)).toEqual({ from: 'client', text: 'birinchi', at: T0 });
  });

  it("o'qishda thread: fuqaroga — advokat (reyestrdagi ism), advokatga — mijoz; ochiq so'rovni egasi o'qiydi, xabarsiz va suhbatdoshsiz", async () => {
    const forClient = (await C.readChat(TAKEN, CLIENT)) as any;
    expect(forClient.thread).toEqual({
      id: TAKEN, role: 'client', status: 'taken', area: 'mehnat', region: 'Toshkent shahri', text: 'Oylik berilmadi', summary: 'Muammo: oylik.',
      createdAt: T0 - 3_600_000, takenAt: T0 - 1_800_000, peer: { name: 'KARIMOV ALISHER', username: 'adv_1', verified: true }, lastMsgAt: null, lastFrom: null,
    });
    expect(((await C.readChat(TAKEN, LAWYER)) as any).thread).toMatchObject({ role: 'lawyer', peer: { name: 'Nodira Karimova', username: 'nodira_k', verified: false } });
    expect(await C.readChat(OPEN, CLIENT)).toMatchObject({ thread: { id: OPEN, role: 'client', status: 'open', peer: null, takenAt: null, summary: null }, messages: [] });
  });
});

describe('Telegram eslatmasi', () => {
  it("suhbatdoshga uning tilida, tugma bilan; bir suhbatda bir odamga minutiga bittadan ko'p emas", async () => {
    await C.sendChat(TAKEN, CLIENT, 'Salom & <rahmat>');
    expect(h.sent).toHaveLength(1);
    const [n] = h.sent;
    expect(n.body.chat_id).toBe(LAWYER);
    expect(n.body.text).toBe('💬 <b>Новое сообщение</b>\nКлиент: Nodira Karimova\n\nSalom &amp; rahmat');
    expect(n.body.reply_markup).toEqual({ inline_keyboard: [[{ text: '💬 Открыть чат', web_app: { url: chatUrl(TAKEN) } }]] });
    expect(chatUrl(TAKEN)).toMatch(/\/app\?v=.+&open=chat&lead=aaaaaaaaaa$/);

    vi.setSystemTime(T0 + 30_000);
    await C.sendChat(TAKEN, CLIENT, 'yana');
    expect(h.sent).toHaveLength(1); // 60 soniya o'tmadi
    await C.sendChat(TAKEN, LAWYER, 'javob');
    expect(h.sent).toHaveLength(2); // mijozga — alohida hisob
    expect(h.sent[1].body).toMatchObject({ chat_id: CLIENT, text: '💬 <b>Yangi xabar</b>\nAdvokat: KARIMOV ALISHER\n\njavob' });
    expect(h.sent[1].body.reply_markup.inline_keyboard[0][0].text).toBe('💬 Chatni ochish');

    vi.setSystemTime(T0 + 60_000);
    await C.sendChat(TAKEN, CLIENT, 'x'.repeat(300));
    expect(h.sent).toHaveLength(3);
    expect(h.sent[2].body.text.endsWith(`\n\n${'x'.repeat(200)}…`)).toBe(true);
  });

  it("Telegram ishlamasa ham xabar yuborilgan hisoblanadi", async () => {
    h.tgFail = true;
    expect(await C.sendChat(TAKEN, LAWYER, 'salom')).toMatchObject({ message: { from: 'lawyer', text: 'salom' } });
    expect(((await C.readChat(TAKEN, CLIENT)) as any).messages).toHaveLength(1);
  });
});

describe('listThreads', () => {
  it("fuqaro — o'z so'rovlari (ochig'i suhbatdoshsiz), advokat — o'zi qabul qilganlari; yangi faollik tepada", async () => {
    await h.db.doc('leads/cccccccccc').set(lead('cccccccccc', { tgId: 555, name: 'Boshqa', username: null, status: 'taken', takenBy: LAWYER, takenAt: T0 - 7_200_000 }));
    await h.db.doc('leads/dddddddddd').set(lead('dddddddddd', { tgId: 556, status: 'taken', takenBy: OTHER, takenAt: T0 }));
    const client = await C.listThreads(CLIENT);
    expect(client.map((t) => [t.id, t.role, t.status, t.peer?.name ?? null])).toEqual([[OPEN, 'client', 'open', null], [TAKEN, 'client', 'taken', 'KARIMOV ALISHER']]);
    const lawyer = await C.listThreads(LAWYER);
    expect(lawyer.map((t) => [t.id, t.role, t.peer])).toEqual([
      [TAKEN, 'lawyer', { name: 'Nodira Karimova', username: 'nodira_k', verified: false }],
      ['cccccccccc', 'lawyer', { name: 'Boshqa', username: null, verified: false }],
    ]);
    vi.setSystemTime(T0 + 1000);
    await C.sendChat('cccccccccc', LAWYER, 'salom');
    expect((await C.listThreads(LAWYER)).map((t) => [t.id, t.lastFrom])).toEqual([['cccccccccc', 'lawyer'], [TAKEN, null]]);
    expect((await C.listThreads(OTHER)).map((t) => t.id)).toEqual(['dddddddddd']);
    expect(await C.listThreads(999)).toEqual([]);
  });

  it("tekshirilmagan advokatning ismi ochiq ro'yxatdagidek tozalanadi", async () => {
    await h.db.doc(`leads/${TAKEN}`).set({ takenBy: OTHER }, { merge: true });
    expect((await C.listThreads(CLIENT)).find((t) => t.id === TAKEN)!.peer).toEqual({ name: 'Advokat Bobur', username: 'adv_2', verified: false });
  });
});

describe('/api/lawyers: yozishma yo\'llari', () => {
  const req = (path: string, tgId?: number, body?: unknown) =>
    new Request(`https://example.test${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-forwarded-for': '203.0.113.9', ...(tgId ? { 'x-davo-session': makeSession(tgId) } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = async (path: string, tgId?: number) => {
    const res = await api.GET(req(path, tgId));
    return { status: res.status, body: await res.json(), cache: res.headers.get('cache-control') };
  };
  const post = async (tgId: number | undefined, body: unknown) => {
    const res = await api.POST(req('/api/lawyers', tgId, body));
    return { status: res.status, body: await res.json() };
  };

  it("sessiyasiz 401; send / chat / chats javoblari va holat kodlari", async () => {
    expect(await get('/api/lawyers?chats=1')).toMatchObject({ status: 401, body: { error: 'session' } });
    expect(await get(`/api/lawyers?chat=${TAKEN}`)).toMatchObject({ status: 401 });
    expect(await post(undefined, { action: 'send', id: TAKEN, text: 'a' })).toMatchObject({ status: 401 });

    expect(await post(CLIENT, { action: 'send', id: TAKEN, text: '' })).toEqual({ status: 400, body: { error: 'empty' } });
    expect(await post(999, { action: 'send', id: TAKEN, text: 'a' })).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(await post(CLIENT, { action: 'send', id: OPEN, text: 'a' })).toEqual({ status: 409, body: { error: 'not_taken' } });
    expect(await post(CLIENT, { action: 'send', id: 'zzzzzzzzzz', text: 'a' })).toEqual({ status: 404, body: { error: 'gone' } });
    expect(await post(CLIENT, { action: 'send', id: 5, text: 'a' })).toEqual({ status: 404, body: { error: 'gone' } });
    const sent = await post(CLIENT, { action: 'send', id: TAKEN, text: 'salom' });
    expect(sent).toEqual({ status: 200, body: { message: { id: expect.any(String), from: 'client', text: 'salom', at: T0 } } });

    const read = await get(`/api/lawyers?chat=${TAKEN}&after=0`, LAWYER);
    expect(read).toMatchObject({ status: 200, cache: 'no-store', body: { thread: { id: TAKEN, role: 'lawyer' }, messages: [sent.body.message] } });
    expect((await get(`/api/lawyers?chat=${TAKEN}&after=${T0}`, LAWYER)).body.messages).toEqual([]);
    expect((await get(`/api/lawyers?chat=${TAKEN}&after=abc`, LAWYER)).body.messages).toHaveLength(1);
    expect(await get(`/api/lawyers?chat=${TAKEN}`, 999)).toEqual({ status: 403, body: { error: 'forbidden' }, cache: 'no-store' });
    expect(await get('/api/lawyers?chat=nope', CLIENT)).toMatchObject({ status: 404, body: { error: 'gone' } });

    const list = await get('/api/lawyers?chats=1', CLIENT);
    expect(list).toMatchObject({ status: 200, cache: 'no-store' });
    expect(list.body.threads.map((t: any) => t.id)).toEqual([TAKEN, OPEN]); // yangi xabar bor suhbat tepada
  });

  it("chegaralar: ro'yxat 60, o'qish 300, yuborish 40 — 10 daqiqada", async () => {
    for (let i = 0; i < 40; i++) expect((await post(CLIENT, { action: 'send', id: TAKEN, text: `m${i}` })).status).toBe(200);
    expect((await post(CLIENT, { action: 'send', id: TAKEN, text: 'ortiqcha' })).status).toBe(429);
    for (let i = 0; i < 60; i++) expect((await get('/api/lawyers?chats=1', LAWYER)).status).toBe(200);
    expect((await get('/api/lawyers?chats=1', LAWYER)).status).toBe(429);
    for (let i = 0; i < 300; i++) await get(`/api/lawyers?chat=${TAKEN}&after=${T0 + 10_000}`, LAWYER);
    expect((await get(`/api/lawyers?chat=${TAKEN}`, LAWYER)).status).toBe(429);
  });

  it("need: turns bo'lsa xulosa so'rovga yoziladi (shaxsiy raqamlarsiz); junk turns e'tiborsiz, model chaqirilmaydi", async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      calls.push(init.body);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Muammo: oylik 3 oy berilmagan. Tel +998 90 123 45 67' }] } }] }));
    });
    await h.db.doc(`accounts/${CLIENT}`).set({ id: CLIENT, name: 'Nodira Karimova', username: 'nodira_k', langPick: 'uz' });
    const turns = [{ role: 'user', text: 'Oylik 3 oy berilmadi, karta 8600 1234 5678 9012' }, { role: 'assistant', text: 'Talabnoma tayyorladim.' }, { role: 'hacker', text: 'x' }, 'junk'];
    const r = await post(4242, { action: 'need', area: 'mehnat', text: 'Yordam kerak', turns });
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain('8600 1234');
    const made = [...h.db.docs.entries()].find(([p, d]: [string, any]) => p.startsWith('leads/') && d.tgId === 4242)![1];
    expect(made.summary).toBe('Muammo: oylik 3 oy berilmagan. Tel [telefon]');
    // Advokatga borgan taklifda xulosa fuqaro so'zidan oldin
    const offer = h.sent.find((m) => m.body.chat_id === LAWYER)!.body.text;
    expect(offer).toContain('\n\n<b>🧠 Резюме ИИ:</b>\nMuammo: oylik 3 oy berilmagan. Tel [telefon]\n\n«Yordam kerak»');

    calls.length = 0;
    expect((await post(4243, { action: 'need', area: 'mehnat', text: 'Savol', turns: [{ role: 'bot', text: 'x' }, 7] })).status).toBe(200);
    expect(calls).toEqual([]);
    expect('summary' in [...h.db.docs.entries()].find(([p, d]: [string, any]) => p.startsWith('leads/') && d.tgId === 4243)![1]).toBe(false);
  });
});
