// Admin panel: login-parol, sessiya, kirish huquqi va hisobot sonlari. Baza o'rnida xotiradagi hisoblagich.
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ hits: new Map<string, number>(), storeDown: false, admins: [900] as number[] }));
vi.mock('../src/server/store.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/store')>()),
  incrementWindow: async (key: string) => {
    if (h.storeDown) return null;
    h.hits.set(key, (h.hits.get(key) || 0) + 1);
    return h.hits.get(key)!;
  },
  readStats: async () => ({ enabled: true, totalUsers: 5, days: [], tools: {}, registered: 2, accounts: [{ id: 1, name: 'Ali', username: null, source: 'bot', firstSeen: 1, lastSeen: 2, events: 3, wantsPro: false, plan: null }] }),
}));
vi.mock('../src/server/billing.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/billing')>()),
  adminIds: async () => h.admins,
  billingSummary: async () => ({ pending: 0, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 2, recent: [{ id: 'p1', tgId: 1, name: 'Ali', username: null, amount: 29000, status: 'approved', fileId: 'SECRET_FILE', isPhoto: true, createdAt: 5 }] }),
}));
vi.mock('../src/server/admin-stats.js', async (orig) => ({ ...(await orig<typeof import('../src/server/admin-stats')>()), adminReport: async () => ({ at: 1, marker: 'report' }) }));

const A = await import('../src/server/admin-auth');
const S = await vi.importActual<typeof import('../src/server/admin-stats')>('../src/server/admin-stats');
const { makeSession } = await import('../src/server/telegram');
const api = await import('../api/stats');

const PASSWORD = 'to‘g‘ri-ot-batareya-9';
const setPassword = (password = PASSWORD, login = 'Laziz') => {
  const salt = randomBytes(16);
  process.env.ADMIN_LOGIN = login;
  process.env.ADMIN_PASS = `scrypt:${salt.toString('base64url')}:${A.hashPassword(password, salt).toString('base64url')}`;
};
const req = (headers: Record<string, string> = {}, body?: unknown) =>
  new Request('https://example.test/api/stats', { method: body === undefined ? 'GET' : 'POST', headers: { 'x-forwarded-for': '203.0.113.7', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => {
  h.hits.clear();
  h.storeDown = false;
  h.admins = [900];
  process.env.TELEGRAM_BOT_TOKEN = '1:test-token';
  delete process.env.ADMIN_LOGIN;
  delete process.env.ADMIN_PASS;
  delete process.env.ADMIN_TOKEN;
});
afterEach(() => vi.useRealTimers());

describe('admin: login va parol', () => {
  it("sozlanmagan bo'lsa hech kim kira olmaydi", () => {
    expect(A.loginConfigured()).toBe(false);
    expect(A.checkLogin('laziz', PASSWORD)).toBe(false);
    expect(A.makeAdminSession()).toBeNull();
    expect(A.verifyAdminSession('a1.9999999999.' + 'a'.repeat(43))).toBe(false);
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

  it("buzilgan yoki eski formatdagi xesh qabul qilinmaydi", () => {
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

  it("parol almashtirilsa, eski sessiyalar bekor bo'ladi", () => {
    setPassword();
    const s = A.makeAdminSession()!.session;
    expect(A.verifyAdminSession(s)).toBe(true);
    setPassword('butunlay-boshqa-parol');
    expect(A.verifyAdminSession(s)).toBe(false);
  });

  it("parol terib ko'rish soni cheklangan; baza ishlamasa kirish yopiq", async () => {
    for (let i = 0; i < A.LOGIN_LIMIT.perIp10m; i++) expect(await A.loginAllowed(req())).toBe(true);
    expect(await A.loginAllowed(req())).toBe(false);
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.9' }))).toBe(true); // boshqa manzil alohida sanaladi
    h.storeDown = true;
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '198.51.100.10' }))).toBe(false);
  });

  it('hamma manzillardan jami urinishlar ham cheklangan', async () => {
    const now = Date.UTC(2026, 11, 19, 6);
    for (let i = 0; i < A.LOGIN_LIMIT.allPerHour; i++) expect(await A.loginAllowed(req({ 'x-forwarded-for': `10.0.${Math.floor(i / 250)}.${i % 250}` }), now)).toBe(true);
    expect(await A.loginAllowed(req({ 'x-forwarded-for': '10.9.9.9' }), now)).toBe(false);
  });
});

describe('admin: kim panelni ko‘ra oladi', () => {
  it("sarlavhasiz so'rov rad etiladi, bo'sh ADMIN_TOKEN bo'sh sarlavhaga mos kelmaydi", async () => {
    expect(await A.isAdminRequest(req())).toBe(false);
    expect(await A.isAdminRequest(req({ 'x-admin-token': '' }))).toBe(false);
    process.env.ADMIN_TOKEN = 'long-random-token';
    expect(await A.isAdminRequest(req({ 'x-admin-token': 'long-random-tokem' }))).toBe(false);
    expect(await A.isAdminRequest(req({ 'x-admin-token': 'long-random-token' }))).toBe(true);
  });

  it("Telegram sessiyasi faqat admin ro'yxatidagi odam uchun o'tadi", async () => {
    expect(await A.isAdminRequest(req({ 'x-davo-session': makeSession(900) }))).toBe(true);
    expect(await A.isAdminRequest(req({ 'x-davo-session': makeSession(901) }))).toBe(false);
    expect(await A.isAdminRequest(req({ 'x-davo-session': 's1.900.9999999999.soxta' }))).toBe(false);
    h.admins = [];
    expect(await A.isAdminRequest(req({ 'x-davo-session': makeSession(900) }))).toBe(false);
  });
});

describe('/api/stats', () => {
  it('parol sozlanmagan: 503', async () => {
    expect((await api.POST(req({}, { login: 'laziz', password: PASSWORD }))).status).toBe(503);
  });

  it("xato juftlik: 401, bir xil javob; to'g'risi: sessiya; sessiya bilan statistika ochiladi", async () => {
    setPassword();
    const wrongPass = await api.POST(req({}, { login: 'laziz', password: 'xato-parol-123' }));
    const wrongLogin = await api.POST(req({}, { login: 'boshqa', password: PASSWORD }));
    expect([wrongPass.status, wrongLogin.status]).toEqual([401, 401]);
    expect(await wrongPass.json()).toEqual(await wrongLogin.json());
    expect((await api.POST(new Request('https://example.test/api/stats', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.7' }, body: '{' }))).status).toBe(400);

    const ok = await api.POST(req({}, { login: 'laziz', password: PASSWORD }));
    expect(ok.status).toBe(200);
    const { session } = await ok.json();
    expect((await api.GET(req())).status).toBe(401);
    expect((await api.GET(req({ 'x-admin-session': session + 'x' }))).status).toBe(401);
    const res = await api.GET(req({ 'x-admin-session': session }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ registered: 2, report: { marker: 'report' } });
    expect(JSON.stringify(body)).not.toContain('SECRET_FILE'); // chek fayli ID'si panelga chiqmaydi
  });

  it("ko'p urinishdan keyin to'g'ri parol ham vaqtincha qabul qilinmaydi", async () => {
    setPassword();
    for (let i = 0; i < A.LOGIN_LIMIT.perIp10m; i++) expect((await api.POST(req({}, { login: 'laziz', password: 'xato-parol-' + i }))).status).toBe(401);
    expect((await api.POST(req({}, { login: 'laziz', password: PASSWORD }))).status).toBe(429);
  });

  it('Telegram’dagi admin parolsiz ko‘radi, oddiy foydalanuvchi ko‘rmaydi', async () => {
    expect((await api.GET(req({ 'x-davo-session': makeSession(900) }))).status).toBe(200);
    expect((await api.GET(req({ 'x-davo-session': makeSession(555) }))).status).toBe(401);
  });
});

describe('admin: hisobot sonlari', () => {
  const day = (date: string, events: Record<string, number>, extra: Partial<{ newUsers: number; activeUsers: number; voiceSec: number }> = {}) => ({ date, newUsers: 0, activeUsers: 0, voiceSec: 0, events, ...extra });
  const stats = {
    enabled: true,
    totalUsers: 83,
    registered: 12,
    accounts: [],
    tools: { aliment: 5, qarz_foiz: 4, analysis: 1, 'g‘alati<id>': 2 },
    days: [
      day('2026-12-19', { message_text: 7, message_voice: 2, bot_text: 1, tool_open: 14, analyze: 7, live_start: 6, doc_print: 1 }, { newUsers: 49, activeUsers: 51, voiceSec: 446 }),
      day('2026-12-18', { message_text: 1, message_voice: 2, tool_open: 3, doc_download: 2, doc_telegram: 1 }, { newUsers: 33, activeUsers: 32 }),
      day('2026-12-17', {}),
    ],
  };
  const billing = { pending: 1, subscribers: 3, revenue14d: 58_000, paid14d: 2, registered: 12, recent: [] };
  const tally = { accToday: 4, accSinceYesterday: 9, bot: 7, miniapp: 4, site: 1, paidTotal: 2, lawApproved: 3, lawPending: 1, lawRequests: 5, referrals: 6 };

  it('kun Toshkent vaqti bilan boshlanadi', () => expect(S.dayStart('2026-12-19')).toBe(Date.UTC(2026, 11, 18, 19)));

  it("bugun, kecha va 14 kun alohida sanaladi; vositalar ko'pidan kamiga", () => {
    const r = S.buildReport(stats, billing, tally, 1_800_000_000_000);
    expect(r.users).toMatchObject({ telegram: 12, today: 4, yesterday: 5, bot: 7, miniapp: 4, site: 1, browsers: 83, browsersToday: 49, activeToday: 51 });
    expect(r.activity.today).toEqual({ questions: 10, tools: 14, documents: 1, analyses: 7, live: 6, voiceMin: 7 });
    expect(r.activity.yesterday).toEqual({ questions: 3, tools: 3, documents: 3, analyses: 0, live: 0, voiceMin: 0 });
    expect(r.activity.days14).toMatchObject({ questions: 13, tools: 17, documents: 4 });
    expect(r.money).toEqual({ subscribers: 3, pending: 1, paid14d: 2, revenue14d: 58_000, paidTotal: 2 });
    expect(r.lawyers).toEqual({ approved: 3, pending: 1, requests: 5 });
    expect(r.topTools.map((t) => t.id)).toEqual(['aliment', 'qarz_foiz', 'g‘alati<id>', 'analysis']);
    expect(r.topTools[0].title).toBe('Aliment kalkulyatori');
    expect(r.topTools[3].title).toBe('Hujjat tahlili');
  });

  it("bo'sh baza: nollar, xato emas", () => {
    const r = S.buildReport({ enabled: true, totalUsers: 0, registered: 0, accounts: [], tools: {}, days: [] }, { pending: 0, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 0, recent: [] }, { ...tally, accToday: 0, accSinceYesterday: 0 });
    expect(r.users).toMatchObject({ today: 0, yesterday: 0, browsersToday: 0 });
    expect(r.activity.today.questions).toBe(0);
    expect(S.statsText(r)).toContain("hali ma'lumot yo'q");
  });

  it('bot matni: asosiy sonlar bor, begona belgilar xavfsiz', () => {
    const text = S.statsText(S.buildReport(stats, billing, tally, Date.UTC(2026, 11, 19, 5, 45, 12)));
    expect(text).toContain('19.12.2026, 10:45:12');
    expect(text).toContain('Telegram orqali kirganlar: <b>12</b> (bugun +4, kecha +5)');
    expect(text).toContain('Savollar: <b>10</b> · 3 · 13');
    expect(text).toContain("Tasdiqlangan to'lovlar: <b>2</b> ta (14 kunda 2 ta, 58 000 so'm)");
    expect(text).toContain("Ro'yxatda: <b>3</b> · arizasi kutmoqda: <b>1</b>");
    expect(text).toContain('g‘alati&lt;id&gt; — 2');
    expect(text.length).toBeLessThan(4000); // Telegram xabari chegarasi
  });
});
