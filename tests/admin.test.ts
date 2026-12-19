// Admin panel: login-parol, Telegram orqali kirish, sessiya, cheklovlar va hisobot sonlari. Baza o'rnida xotiradagi hisoblagich.
import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  hits: new Map<string, number>(),
  storeDown: false,
  admins: [900] as number[],
  sent: [] as { method: string; body: Record<string, unknown> }[],
  reads: [] as (number | undefined)[],
}));
vi.mock('../src/server/store.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/store')>()),
  incrementWindow: async (key: string) => {
    if (h.storeDown) return null;
    h.hits.set(key, (h.hits.get(key) || 0) + 1);
    return h.hits.get(key)!;
  },
  readStats: async (_days?: number, opts?: { accounts?: number }) => {
    h.reads.push(opts?.accounts);
    return {
      enabled: true,
      totalUsers: 5,
      days: [{ date: '2026-12-19', newUsers: 1, activeUsers: 2, voiceSec: 60, events: { message_text: 3, message_voice: 2, tool_open: 4 }, liveVoice: 1 }],
      tools: {},
      registered: 2,
      accounts: opts?.accounts === 0 ? [] : [{ id: 77001, name: 'Ali Valiyev', username: 'ali_v', source: 'bot', firstSeen: 1, lastSeen: 2, events: 3, wantsPro: false, plan: null }],
    };
  },
}));
vi.mock('../src/server/billing.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/billing')>()),
  adminIds: async () => h.admins,
  billingSummary: async () => ({ pending: 0, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 2, recent: [{ id: 'pay_abcd1234', tgId: 77001, name: 'Ali Valiyev', username: 'ali_v', amount: 29000, status: 'approved', fileId: 'SECRET_FILE', isPhoto: true, createdAt: 5 }] }),
}));
vi.mock('../src/server/admin-stats.js', async (orig) => ({ ...(await orig<typeof import('../src/server/admin-stats')>()), adminReport: async () => ({ at: 1, marker: 'report' }) }));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (method: string, body: Record<string, unknown>) => {
    h.sent.push({ method, body });
    return { ok: true };
  },
}));

const A = await import('../src/server/admin-auth');
const S = await vi.importActual<typeof import('../src/server/admin-stats')>('../src/server/admin-stats');
const { makeSession } = await import('../src/server/telegram');
const api = await import('../api/stats');

const TOKEN = '1:test-token';
const PASSWORD = 'to‘g‘ri-ot-batareya-9';
const setPassword = (password = PASSWORD, login = 'Laziz') => {
  const salt = randomBytes(16);
  process.env.ADMIN_LOGIN = login;
  process.env.ADMIN_PASS = `scrypt:${salt.toString('base64url')}:${A.hashPassword(password, salt).toString('base64url')}`;
  return salt;
};
/** Telegram Mini App beradigan imzolangan ma'lumot (bot tokeni bilan) */
const signInit = (user: Record<string, unknown>, authDateSec: number, token = TOKEN) => {
  const p = new URLSearchParams({ auth_date: String(authDateSec), query_id: 'AAE', user: JSON.stringify(user) });
  const check = [...p.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  p.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(token).digest()).update(check).digest('hex'));
  return p.toString();
};

// Har sinov o'z manzilidan keladi: xotiradagi cheklov hisoblagichlari sinovlar orasida aralashmaydi
let ip = '';
let n = 0;
const req = (headers: Record<string, string> = {}, body?: unknown, query = '') =>
  new Request(`https://example.test/api/stats${query}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-forwarded-for': ip, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  ip = `203.0.113.${++n}`;
  h.hits.clear();
  h.storeDown = false;
  h.admins = [900];
  h.sent.length = 0;
  h.reads.length = 0;
  A.resetLoginBlocks();
  api.resetStatsCache();
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  delete process.env.ADMIN_LOGIN;
  delete process.env.ADMIN_PASS;
  delete process.env.ADMIN_TOKEN;
});
afterEach(() => vi.useRealTimers());

describe('admin: login va parol', () => {
  it("parol o'rnatilmagan bo'lsa parol bilan kirib bo'lmaydi", () => {
    expect(A.loginConfigured()).toBe(false);
    expect(A.checkLogin('laziz', PASSWORD)).toBe(false);
    expect(A.verifyAdminSession('a1.9999999999.' + 'a'.repeat(43))).toBe(false);
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(A.makeAdminSession()).toBeNull(); // bot tokenisiz sessiya umuman berilmaydi
  });

  it("to'g'ri juftlik o'tadi, bittasi xato bo'lsa ham o'tmaydi", () => {
    setPassword();
    expect(A.loginConfigured()).toBe(true);
    expect(A.checkLogin('laziz', PASSWORD)).toBe(true);
    expect(A.checkLogin('  LAZIZ ', PASSWORD)).toBe(true); // login katta-kichik harfga qaramaydi
    expect(A.checkLogin('laziz', PASSWORD + '1')).toBe(false);
    expect(A.checkLogin('admin', PASSWORD)).toBe(false);
    expect(A.checkLogin('laziz', '')).toBe(false);
    expect(A.checkLogin('laziz', 'x'.repeat(201))).toBe(false);
    expect(A.checkLogin(undefined, PASSWORD)).toBe(false);
    expect(A.checkLogin({ toString: () => 'laziz' }, PASSWORD)).toBe(false);
  });

  it('buzilgan yoki eski formatdagi xesh qabul qilinmaydi', () => {
    process.env.ADMIN_LOGIN = 'laziz';
    for (const bad of ['', 'scrypt:abc:def', PASSWORD, 'scrypt$' + 'a'.repeat(22) + '$' + 'b'.repeat(86), 'scrypt:' + 'a'.repeat(22) + ':' + 'b'.repeat(40)]) {
      process.env.ADMIN_PASS = bad;
      expect(A.loginConfigured()).toBe(false);
      expect(A.checkLogin('laziz', PASSWORD)).toBe(false);
    }
  });

  it('sessiya 12 soat yashaydi, soxtasi va eskirgani rad etiladi', () => {
    setPassword();
    const t0 = Date.UTC(2026, 11, 19, 6);
    const s = A.makeAdminSession(t0)!;
    expect(s.expiresAt - t0).toBeLessThanOrEqual(12 * 3_600_000);
    expect(A.verifyAdminSession(s.session, t0 + 11 * 3_600_000)).toBe(true);
    expect(A.verifyAdminSession(s.session, t0 + 12 * 3_600_000 + 1000)).toBe(false);
    const [v, exp, sig] = s.session.split('.');
    expect(A.verifyAdminSession(`${v}.${Number(exp) + 3600}.${sig}`, t0)).toBe(false); // muddatni uzaytirib bo'lmaydi
    expect(A.verifyAdminSession(`${v}.${exp}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`, t0)).toBe(false);
    expect(A.verifyAdminSession(null, t0)).toBe(false);
    expect(A.verifyAdminSession(makeSession(900, t0), t0)).toBe(false); // oddiy foydalanuvchi sessiyasi admin sessiyasi emas
  });

  it("parol o'rnatilsa yoki almashtirilsa, eski sessiyalar bekor bo'ladi", () => {
    const viaTelegram = A.makeAdminSession()!.session; // parolsiz ham (Telegram orqali) sessiya beriladi
    expect(A.verifyAdminSession(viaTelegram)).toBe(true);
    setPassword();
    expect(A.verifyAdminSession(viaTelegram)).toBe(false);
    const s = A.makeAdminSession()!.session;
    expect(A.verifyAdminSession(s)).toBe(true);
    setPassword('butunlay-boshqa-parol');
    expect(A.verifyAdminSession(s)).toBe(false);
  });

  it("faqat parol xeshini bilgan odam sessiya yasay olmaydi", () => {
    const salt = setPassword();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const key = createHmac('sha256', A.hashPassword(PASSWORD, salt)).update('davo-admin-session:v1').digest();
    expect(A.verifyAdminSession(`a1.${exp}.${createHmac('sha256', key).update(`a1.${exp}`).digest('base64url')}`)).toBe(false);
    // Uzoq muddatli sessiyani ham yasab bo'lmaydi: imzo to'g'ri bo'lsa-da 12 soatdan uzog'i qabul qilinmaydi
    const far = Math.floor(Date.now() / 1000) + 30 * 86_400;
    const real = A.makeAdminSession()!.session.split('.');
    expect(A.verifyAdminSession(`a1.${far}.${real[2]}`)).toBe(false);
  });

  it("parol terib ko'rish soni cheklangan; baza ishlamasa — xotirada torroq chegara (kirish butunlay yopilmaydi)", async () => {
    for (let i = 0; i < A.LOGIN_LIMIT.perIp10m; i++) expect(await A.loginAllowed(req())).toBe(true);
    expect(await A.loginAllowed(req())).toBe(false);
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.9' }))).toBe(true); // boshqa manzil alohida sanaladi
    h.storeDown = true;
    for (let i = 0; i < 5; i++) expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.10' }))).toBe(true);
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.10' }))).toBe(false);
  });

  it('hamma manzillardan jami urinishlar ham cheklangan', async () => {
    const now = Date.UTC(2026, 11, 19, 6);
    for (let i = 0; i < A.LOGIN_LIMIT.allPerHour; i++) expect(await A.loginAllowed(req({ 'x-forwarded-for': `10.0.${Math.floor(i / 250)}.${i % 250}` }), now)).toBe(true);
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '10.9.9.9' }), now)).toBe(false);
  });

  it("bitta manzil hammaga kirishni yopib qo'ya olmaydi va bazani yozuv bilan to'ldirmaydi", async () => {
    const now = Date.UTC(2026, 11, 19, 6);
    for (let i = 0; i < 500; i++) await A.loginAllowed(req({ 'x-forwarded-for': '203.0.113.250' }), now);
    const perIp = [...h.hits].find(([k]) => k.startsWith('adm-login:203.0.113.250:'))![1];
    const all = [...h.hits].find(([k]) => k.startsWith('adm-login-all:'))![1];
    expect(perIp).toBe(A.LOGIN_LIMIT.perIp10m + 1); // chegaradan keyingi urinishlar bazaga bormaydi
    expect(all).toBe(A.LOGIN_LIMIT.perIp10m); // rad etilgan urinishlar umumiy hisobga qo'shilmaydi
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.77' }), now)).toBe(true);
  });
});

describe('admin: Telegram orqali kirish', () => {
  const now = Date.UTC(2026, 11, 19, 6);
  const sec = Math.floor(now / 1000);

  it('yangi va haqiqiy ma’lumot faqat admin uchun o‘tadi', async () => {
    expect(await A.adminFromInitData(signInit({ id: 900, first_name: 'Admin' }, sec - 30), now)).toBe('ok');
    expect(await A.adminFromInitData(signInit({ id: 901, first_name: 'Mehmon' }, sec - 30), now)).toBe('not_admin');
    h.admins = [];
    expect(await A.adminFromInitData(signInit({ id: 900, first_name: 'Admin' }, sec - 30), now)).toBe('not_admin');
  });

  it('eskirgan, o‘zgartirilgan yoki boshqa bot imzolagan ma’lumot o‘tmaydi', async () => {
    expect(await A.adminFromInitData(signInit({ id: 900 }, sec - 2 * 3600), now)).toBe('stale');
    expect(await A.adminFromInitData(signInit({ id: 900 }, sec + 600), now)).toBe('stale'); // kelajakdagi vaqt
    const p = new URLSearchParams(signInit({ id: 901 }, sec - 30));
    p.set('user', JSON.stringify({ id: 900 }));
    expect(await A.adminFromInitData(p.toString(), now)).toBe('bad');
    expect(await A.adminFromInitData(signInit({ id: 900 }, sec - 30, '2:boshqa-bot'), now)).toBe('bad');
    for (const junk of [undefined, 42, '', 'auth_date=abc', 'hash=00']) expect(await A.adminFromInitData(junk, now)).toBe('bad');
  });
});

describe('/api/stats: kirish', () => {
  it("JSON bo'lmagan yoki boshqa saytdan kelgan so'rov hisobga ham olinmaydi", async () => {
    setPassword();
    const body = JSON.stringify({ login: 'laziz', password: PASSWORD });
    expect((await api.POST(req({ 'content-type': 'text/plain' }, body))).status).toBe(400);
    expect((await api.POST(req({ 'sec-fetch-site': 'cross-site' }, body))).status).toBe(400);
    expect((await api.POST(req({}, '{'))).status).toBe(400);
    expect((await api.POST(req({}, { login: 'laziz' }))).status).toBe(400);
    expect((await api.POST(req({}, { login: '', password: 'x' }))).status).toBe(400);
    expect(h.hits.size).toBe(0); // bunday so'rovlar bazaga yozuv qo'shmaydi
    expect((await api.POST(req({ 'sec-fetch-site': 'same-origin' }, body))).status).toBe(200);
  });

  it('parol sozlanmagan: 503, bazaga bormaydi', async () => {
    const res = await api.POST(req({}, { login: 'laziz', password: PASSWORD }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'not_configured' });
    expect(h.hits.size).toBe(0);
  });

  it("xato juftlik: 401, bir xil javob; to'g'risi: sessiya va adminlarga xabar", async () => {
    setPassword();
    const wrongPass = await api.POST(req({}, { login: 'laziz', password: 'xato-parol-123' }));
    const wrongLogin = await api.POST(req({}, { login: 'boshqa', password: PASSWORD }));
    expect([wrongPass.status, wrongLogin.status]).toEqual([401, 401]);
    expect(await wrongPass.json()).toEqual(await wrongLogin.json());
    expect(h.sent).toHaveLength(0);

    const ok = await api.POST(req({}, { login: 'laziz', password: PASSWORD }));
    expect(ok.status).toBe(200);
    const { session, expiresAt } = await ok.json();
    expect(A.verifyAdminSession(session)).toBe(true);
    expect(expiresAt).toBeGreaterThan(Date.now());
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ method: 'sendMessage', body: { chat_id: 900 } });
    expect(String(h.sent[0].body.text)).toContain('parol bilan kirildi');
    expect(String(h.sent[0].body.text)).not.toContain(PASSWORD);
  });

  it("ko'p urinishdan keyin to'g'ri parol ham vaqtincha qabul qilinmaydi", async () => {
    // Urinishlar 10 daqiqalik oynalarda sanaladi: soat oyna o'rtasiga mahkamlanadi — sinov oyna chegarasiga to'g'ri kelib (masalan,
    // 17:20:00 dan o'tib), hisob yangidan boshlanib qolmaydi
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 19, 6, 5));
    setPassword();
    for (let i = 0; i < A.LOGIN_LIMIT.perIp10m; i++) expect((await api.POST(req({}, { login: 'laziz', password: 'xato-parol-' + i }))).status).toBe(401);
    expect((await api.POST(req({}, { login: 'laziz', password: PASSWORD }))).status).toBe(429);
  });

  it('Telegram’dagi admin parolsiz kiradi; begona, eskirgan va soxta ma’lumot rad etiladi', async () => {
    const sec = Math.floor(Date.now() / 1000);
    const ok = await api.POST(req({}, { initData: signInit({ id: 900, first_name: 'Admin' }, sec - 5) }));
    expect(ok.status).toBe(200);
    const { session } = await ok.json();
    expect((await api.GET(req({ 'x-admin-session': session }))).status).toBe(200);
    expect(h.sent).toHaveLength(0); // Telegram orqali kirishda ogohlantirish yuborilmaydi

    const guest = await api.POST(req({}, { initData: signInit({ id: 555 }, sec - 5) }));
    expect([guest.status, await guest.json()]).toEqual([403, { error: 'not_admin' }]);
    const old = await api.POST(req({}, { initData: signInit({ id: 900 }, sec - 3 * 3600) }));
    expect([old.status, await old.json()]).toEqual([401, { error: 'stale' }]);
    const fake = await api.POST(req({}, { initData: 'auth_date=1&user=%7B%22id%22%3A900%7D&hash=abc' }));
    expect([fake.status, await fake.json()]).toEqual([401, { error: 'bad' }]);
    expect(h.hits.size).toBe(0);
  });
});

describe('/api/stats: panel ma’lumoti', () => {
  const session = () => A.makeAdminSession()!.session;

  it('faqat admin sessiyasi ochadi: sarlavhasiz, eski token yoki saytdagi oddiy Telegram sessiyasi bilan ochilmaydi', async () => {
    process.env.ADMIN_TOKEN = 'long-random-token';
    expect((await api.GET(req())).status).toBe(401);
    expect((await api.GET(req({ 'x-admin-token': 'long-random-token' }))).status).toBe(401);
    expect((await api.GET(req({ 'x-davo-session': makeSession(900) }))).status).toBe(401); // admin bo'lsa ham 30 kunlik sessiya panelni ochmaydi
    expect((await api.GET(req({ 'x-admin-session': session() + 'x' }))).status).toBe(401);
    expect(h.reads).toHaveLength(0); // rad etilgan so'rov bazaga bormaydi
    const res = await api.GET(req({ 'x-admin-session': session() }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('taqdimot rejimida ism va loginlar serverning o‘zida yashiriladi; ortiqcha maydonlar chiqmaydi', async () => {
    const masked = await (await api.GET(req({ 'x-admin-session': session() }))).json();
    expect(masked).toMatchObject({ registered: 2, report: { marker: 'report' } });
    expect(masked.accounts[0]).toMatchObject({ id: 1, name: 'A•••', username: null, source: 'bot' });
    expect(masked.billing.recent[0]).toEqual({ id: '…1234', name: 'A•••', username: null, amount: 29000, status: 'approved', createdAt: 5 });
    const text = JSON.stringify(masked);
    for (const secret of ['SECRET_FILE', 'Valiyev', 'ali_v', '77001', 'tgId']) expect(text).not.toContain(secret);

    const open = await (await api.GET(req({ 'x-admin-session': session() }, undefined, '?present=0'))).json();
    expect(open.accounts[0]).toMatchObject({ id: 77001, name: 'Ali Valiyev', username: 'ali_v' });
    expect(open.billing.recent[0]).toMatchObject({ id: 'pay_abcd1234', name: 'Ali Valiyev', username: 'ali_v' });
    expect(JSON.stringify(open)).not.toContain('SECRET_FILE'); // chek fayli ID'si hech qachon chiqmaydi
  });

  it('kunlik sonlar tayyor holda keladi: jonli suhbatni boshlash savol deb sanalmaydi', async () => {
    const body = await (await api.GET(req({ 'x-admin-session': session() }))).json();
    expect(body.days).toEqual([{ date: '2026-12-19', newUsers: 1, activeUsers: 2, voiceSec: 60, questions: 4, tools: 4 }]);
  });

  it('avtomatik yangilanish yengil: jadvallar o‘qilmaydi; javob 30 soniya saqlanadi', async () => {
    const headers = { 'x-admin-session': session() };
    const light = await (await api.GET(req(headers, undefined, '?rows=0'))).json();
    expect(light).toMatchObject({ registered: 2, report: { marker: 'report' } });
    expect('accounts' in light || 'billing' in light).toBe(false);
    expect(h.reads).toEqual([0]); // hisoblar ro'yxati so'ralmadi

    await api.GET(req(headers, undefined, '?rows=0'));
    expect(h.reads).toEqual([0]); // ikkinchi so'rov keshdan
    await api.GET(req(headers, undefined, '?rows=0&fresh=1'));
    expect(h.reads).toEqual([0, 0]); // «Yangilash» keshni chetlab o'tadi
    await api.GET(req(headers));
    expect(h.reads).toEqual([0, 0, 50]); // to'liq javob alohida saqlanadi
  });
});

describe('admin: hisobot sonlari', () => {
  const day = (date: string, events: Record<string, number>, extra: Partial<{ newUsers: number; activeUsers: number; voiceSec: number; liveVoice: number }> = {}) => ({ date, newUsers: 0, activeUsers: 0, voiceSec: 0, events, ...extra });
  const stats = {
    enabled: true,
    totalUsers: 83,
    registered: 12,
    accounts: [],
    tools: { aliment: 5, qarz_foiz: 4, analysis: 1, guide: 9, uy_joy: 3, 'g‘alati<id>': 2 },
    days: [
      day('2026-12-19', { message_text: 7, message_voice: 2, bot_text: 1, tool_open: 14, analyze: 7, live_start: 6, doc_print: 1 }, { newUsers: 49, activeUsers: 51, voiceSec: 446 }),
      day('2026-12-18', { message_text: 1, message_voice: 2, tool_open: 3, doc_download: 2, doc_telegram: 1 }, { newUsers: 33, activeUsers: 32 }),
      day('2026-12-17', {}),
    ],
  };
  const billing = { pending: 1, subscribers: 3, revenue14d: 58_000, paid14d: 2, registered: 12, recent: [] };
  const tally = { accToday: 4, accSinceYesterday: 9, bot: 7, miniapp: 4, site: 1, payers: 1, paidTotal: 2, lawApproved: 3, lawVerified: 2, lawPending: 1, lawRequests: 5, leads: 8, leadsTaken: 2, referrals: 6, budget: { agent: 55, guide: 16, tts: 11, stt: 3, analyze: 25 } };

  it('kun Toshkent vaqti bilan boshlanadi', () => expect(S.dayStart('2026-12-19')).toBe(Date.UTC(2026, 11, 18, 19)));

  it("bugun, kecha va 14 kun alohida sanaladi; to'laganlar va PRO alohida", () => {
    const r = S.buildReport(stats, billing, tally, 1_800_000_000_000);
    expect(r.users).toMatchObject({ telegram: 12, today: 4, yesterday: 5, bot: 7, miniapp: 4, site: 1, browsers: 83, browsersToday: 49, activeToday: 51 });
    expect(r.activity.today).toEqual({ questions: 10, tools: 14, documents: 1, analyses: 7, live: 6, voiceMin: 7 });
    expect(r.activity.yesterday).toEqual({ questions: 3, tools: 3, documents: 3, analyses: 0, live: 0, voiceMin: 0 });
    expect(r.activity.days14).toMatchObject({ questions: 13, tools: 17, documents: 4 });
    expect(r.money).toEqual({ payers: 1, proActive: 3, pending: 1, paid14d: 2, revenue14d: 58_000, paidTotal: 2 });
    expect(r.lawyers).toEqual({ approved: 3, verified: 2, pending: 1, requests: 8, taken: 2 }); // so'rovlar: eski va yangi hisobning kattasi
    // Bugungi to'lovli chaqiruvlar: botdagi javob ham qo'shiladi (55 + 1); 446 soniya = 7,4 daqiqa jonli suhbat
    expect(r.paid).toEqual({ answers: 56, guides: 16, analyses: 25, voice: 11, heard: 3, liveMin: 7.4, geminiUsd: 2.1 });
  });

  it("reyestr bo'yicha tasdiqlanganlar ro'yxatdagilardan ko'p ko'rsatilmaydi (zaxira sanoq chiqarilganlarni ham olishi mumkin)", () => {
    expect(S.buildReport(stats, billing, { ...tally, lawApproved: 4, lawVerified: 0 }).lawyers.verified).toBe(0);
    expect(S.buildReport(stats, billing, { ...tally, lawApproved: 4, lawVerified: 6 }).lawyers.verified).toBe(4);
  });

  it("eng ko'p ochilgan vositalar: nomi bor vositalargina, ko'pidan kamiga", () => {
    const r = S.buildReport(stats, billing, tally);
    expect(r.topTools.map((t) => t.id)).toEqual(['guide', 'aliment', 'qarz_foiz', 'analysis']); // vosita bo'lmagan identifikatorlar kirmaydi
    expect(r.topTools.map((t) => t.title)).toEqual(["Qo'llanma", 'Aliment kalkulyatori', expect.any(String), 'Hujjat tahlili']);
  });

  it('jonli suhbatni boshlash savollar soniga qo‘shilmaydi', () => {
    expect(S.questionsOf(day('2026-12-19', { message_text: 1, message_voice: 5, bot_voice: 2 }, { liveVoice: 2 }))).toBe(6);
    expect(S.questionsOf(day('2026-12-19', { message_voice: 1 }, { liveVoice: 4 }))).toBe(0); // manfiy bo'lib ketmaydi
    expect(S.questionsOf(undefined)).toBe(0);
  });

  it("bo'sh baza: nollar, xato emas", () => {
    const r = S.buildReport({ enabled: true, totalUsers: 0, registered: 0, accounts: [], tools: {}, days: [] }, { pending: 0, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 0, recent: [] }, { ...tally, accToday: 0, accSinceYesterday: 0 });
    expect(r.users).toMatchObject({ today: 0, yesterday: 0, browsersToday: 0 });
    expect(r.activity.today.questions).toBe(0);
    expect(S.statsText(r)).toContain("hali ma'lumot yo'q");
  });

  it('bot matni: asosiy sonlar bor', () => {
    const text = S.statsText(S.buildReport(stats, billing, tally, Date.UTC(2026, 11, 19, 5, 45, 12)));
    expect(text).toContain('19.12.2026, 10:45:12');
    expect(text).toContain('Telegram orqali kirganlar: <b>12</b> (bugun +4, kecha +5)');
    expect(text).toContain('Kirgan joyi: bot 7 · Mini App 4 · sayt 1');
    expect(text).toContain('Savollar: <b>10</b> · 3 · 13');
    expect(text).toContain("To'lagan foydalanuvchilar: <b>1</b>");
    expect(text).toContain("Tasdiqlangan to'lovlar: <b>2</b> ta (14 kunda 2 ta, 58 000 so'm)");
    expect(text).toContain('PRO faol: <b>3</b>');
    expect(text).toContain("Ro'yxatda: <b>3</b> · arizasi kutmoqda: <b>1</b> · reyestr bo'yicha tasdiqlangan: <b>2</b>");
    expect(text).toContain("Fuqarolardan advokat so'rovi: <b>8</b> · advokat qabul qilgan: <b>2</b>");
    expect(text).toContain("Javob 56 · qo'llanma 16 · hujjat tahlili 25 · ovoz 11 · nutqni tanish 3 · jonli suhbat 7,4 daq");
    expect(text).toContain('Gemini sarfi taxminan <b>2,1 $</b>');
    expect(text).toContain("Qo'llanma — 9");
    expect(text).not.toContain('g‘alati');
    expect(text.length).toBeLessThan(4000); // Telegram xabari chegarasi
  });
});
