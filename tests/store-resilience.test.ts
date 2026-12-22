// Baza osilib qolsa yoki kunlik kvotasi tugasa ham so'rovlar qaytishi kerak: muddat, uzgich, egasiga xabar, tashrif yozuvlari soni.
// Haqiqiy store.ts ishlaydi; uning ostidagi firebase-admin o'rnida boshqariladigan soxta baza (osiladi, rad etadi yoki kechikadi).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

type Mode = 'ok' | 'hang' | 'quota' | 'unavailable' | 'slow' | 'exists';
const h = vi.hoisted(() => ({
  db: null as any,
  mode: 'ok' as Mode,
  delay: 0,
  /** Bazaga har bir murojaat (yo'li bilan) */
  touched: [] as string[],
  reads: 0,
  writes: [] as string[],
  sent: [] as { id: number; text: string }[],
}));
vi.mock('firebase-admin/app', () => ({ initializeApp: () => ({}), cert: (x: unknown) => x, getApps: () => [] }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => h.db, FieldValue: { increment: (n: number) => ({ operand: n }) } }));
vi.mock('../src/server/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/telegram')>()),
  tg: async (_m: string, body: { chat_id: number; text: string }) => (h.sent.push({ id: body.chat_id, text: body.text }), { ok: true }),
}));

const real = fakeDb();
/** Soxta baza oldidagi eshik: haqiqiy SDK kvota tugaganda yozuvni daqiqalab qayta urinadi (bu yerda — hech qachon tugamaydigan va'da) */
async function gate<T>(path: string, run: () => Promise<T>): Promise<T> {
  h.touched.push(path);
  if (h.mode === 'hang') return new Promise<T>(() => {});
  if (h.mode === 'quota') throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });
  if (h.mode === 'unavailable') throw Object.assign(new Error('14 UNAVAILABLE: no connection'), { code: 14 });
  if (h.mode === 'exists') throw Object.assign(new Error('6 ALREADY_EXISTS'), { code: 6 });
  if (h.mode === 'slow') {
    h.mode = 'ok'; // faqat birinchi murojaat sekin: yangi server ulanishni o'rnatyapti
    await new Promise((r) => setTimeout(r, h.delay));
  }
  return run();
}
const direct = (col: string) => [...real.docs.keys()].filter((p) => p.startsWith(`${col}/`) && p.split('/').length === col.split('/').length + 1);
h.db = {
  doc: (path: string) => {
    const d = real.doc(path);
    return {
      ...d,
      get: () => gate(path, () => (h.reads++, d.get())),
      set: (data: Record<string, unknown>, opts?: { merge?: boolean }) => gate(path, () => (h.writes.push(path), d.set(data, opts))),
    };
  },
  collection: (name: string) => ({
    count: () => ({ get: async () => ({ data: () => ({ count: direct(name).length }) }) }),
    get: async () => ({ docs: direct(name).map((p) => ({ data: () => real.docs.get(p) })) }),
    orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }),
  }),
  runTransaction: (fn: (tx: any) => Promise<unknown>) =>
    gate('tx', () =>
      real.runTransaction((tx: any) => fn({ ...tx, get: (ref: { path: string }) => (h.reads++, tx.get(ref)), set: (ref: { path: string }, data: unknown, opts: unknown) => (h.writes.push(ref.path), tx.set(ref, data, opts)) })),
    ),
};

/** Kun hisoblari: asosiy hujjat va bo'laklari (daily/<kun>/shards/*) qo'shilgan holda */
function dayTotal(dt: string): Record<string, any> | undefined {
  const parts = [real.docs.get(`daily/${dt}`), ...direct(`daily/${dt}/shards`).map((p) => real.docs.get(p))].filter(Boolean) as Record<string, any>[];
  if (!parts.length) return undefined;
  const add = (into: Record<string, any>, from: Record<string, any>) => {
    for (const [k, v] of Object.entries(from)) {
      if (typeof v === 'number') into[k] = (into[k] ?? 0) + v;
      else if (v && typeof v === 'object') into[k] = add(into[k] ?? {}, v);
      else into[k] = v;
    }
    return into;
  };
  return parts.reduce((acc, x) => add(acc, x), {} as Record<string, any>);
}

process.env.FIREBASE_SERVICE_ACCOUNT = '{}';
delete process.env.DAVO_NO_STATS;
const S = await import('../src/server/store');

const T0 = Date.UTC(2026, 11, 19, 6); // 19.12.2026, Toshkentda 11:00
const TODAY = '2026-12-19';
const counters = () => h.touched.filter((p) => p.startsWith('ratelimit/')).length;
/** Kutmasdan yuborilgan ishlar (ogohlantirish, orqadagi yozuv) davom etishi uchun: soxta soat surilmaydi */
const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(0);
    await new Promise((r) => setImmediate(r));
  }
};
/** Soxta bazaga murojaat yetib kelguncha kutadi (soxta soatni surmasdan): yuklangan modul importi og'ir yuklamada kechikishi mumkin */
const reached = async (n = 1) => {
  for (let i = 0; i < 500 && h.touched.length < n; i++) await new Promise((r) => setImmediate(r));
};
/** Va'da hozirgacha tugadimi (soxta soatni surmasdan) */
const state = async (p: Promise<unknown>) => {
  let s = 'pending';
  p.then(() => (s = 'done'), () => (s = 'failed'));
  await settle();
  return s;
};

beforeAll(async () => void (await S.getDb())); // modul yuklanishi haqiqiy soatda: keyin har murojaat faqat soxta soatga bog'liq
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(T0);
  real.docs.clear();
  Object.assign(h, { mode: 'ok', delay: 0, reads: 0 });
  h.touched.length = h.writes.length = h.sent.length = 0;
  S.resetDbGuard();
  process.env.TELEGRAM_BOT_TOKEN = '1:test-token';
  process.env.ADMIN_TG_ID = '900';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('hisoblagich (incrementWindow)', () => {
  it("javobdan keyin server muzlatilsa: kech ishlagan taymer «baza javob bermadi» deb olinmaydi, uzgich ochilmaydi", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1000);
    vi.setSystemTime(Date.now() + 5 * 60_000); // server 5 daqiqa muzlatildi: soat o'tdi, taymer esa kutib turdi
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toBeNull();
    expect(S.dbHealthy()).toBe(true);
    h.mode = 'ok';
    expect(await S.incrementWindow('b', 600)).toBe(1); // keyingi odam bazasiz qolmaydi
  });

  it("orqadagi yozuv Vercel'ga aytiladi (waitUntil): funksiya u tugaguncha muzlatilmaydi; kontekst buzuq bo'lsa ham yozuv o'tadi", async () => {
    const key = Symbol.for('@vercel/request-context');
    const g = globalThis as Record<symbol, unknown>;
    const held: Promise<unknown>[] = [];
    try {
      g[key] = { get: () => ({ waitUntil: (p: Promise<unknown>) => void held.push(p) }) };
      void S.recordEvent('bot_text'); // chaqiruvchi kutmaydi
      expect(held).toHaveLength(1);
      await held[0];
      expect(dayTotal(TODAY)).toMatchObject({ events: { bot_text: 1 } });
      g[key] = { get: () => { throw new Error('buzuq'); } };
      await S.recordEvent('bot_text');
      expect(dayTotal(TODAY)).toMatchObject({ events: { bot_text: 2 } });
    } finally {
      delete g[key];
    }
  });

  it("sog' baza: sanaydi, `by` miqdorini qo'shadi, manfiy miqdorni qaytaradi", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    expect(await S.incrementWindow('a', 600)).toBe(2);
    expect(await S.incrementWindow('chars', 86_400, 240)).toBe(240);
    expect(await S.incrementWindow('chars', 86_400, 360)).toBe(600);
    expect(await S.incrementWindow('a', 600, -1)).toBe(1); // bot ishlatilmagan limitni shu yo'l bilan qaytaradi
    expect(S.dbHealthy()).toBe(true);
  });

  it("baza osilib qolsa: so'rov 1,5 soniyada (2 soniyadan oldin) null bilan qaytadi, keyingi 30 soniyada bazaga tegilmaydi", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1); // server isigan
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1499);
    expect(await state(p)).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBeNull();
    expect(S.dbHealthy()).toBe(false);
    const before = h.touched.length;
    // Uzgich ochiq: hamma narsa darhol zaxira yo'ldan ketadi — hisoblagich, hodisa, tashrif, hisob yozuvlari
    expect(await S.incrementWindow('a', 600)).toBeNull();
    expect(await S.incrementWindow('budget:agent:x', 86_400, 5)).toBeNull();
    await S.recordEvent('agent_request');
    await S.recordEvent('visit', { uid: 'browser-aaaa-0001' });
    await S.touchAccount(5);
    expect(await S.upsertAccount({ id: 5, first_name: 'Ali' }, 'miniapp')).toEqual({ isNew: false, stored: false }); // chaqiruvchi «yozilmadi»ni biladi
    await vi.advanceTimersByTimeAsync(28_000);
    expect(await S.incrementWindow('a', 600)).toBeNull();
    expect(h.touched.length).toBe(before);
    // Toifa va advokat belgisi yo'qolmasligi kerak: uzgich ochiq bo'lsa ham yozishga urinadi, lekin 3 soniyadan ortiq kutmaydi
    const role = S.setAccountRole(5, 'citizen');
    await vi.advanceTimersByTimeAsync(3000);
    await role;
    expect(h.touched.slice(before)).toEqual(['accounts/5']);
  });

  it("30 soniyadan keyin bitta so'rov qayta sinaydi: baza tuzalgan bo'lsa hammasi avvalgidek ishlaydi", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await p).toBeNull();
    h.mode = 'ok';
    await vi.advanceTimersByTimeAsync(29_000);
    expect(await S.incrementWindow('a', 600)).toBeNull(); // tanaffus hali tugamagan
    await vi.advanceTimersByTimeAsync(1100);
    expect(await S.incrementWindow('a', 600)).toBe(2);
    expect(S.dbHealthy()).toBe(true);
    expect(await S.incrementWindow('a', 600)).toBe(3);
  });

  it('sinov paytida boshqa so‘rovlar bazani kutmaydi; sinov ham javobsiz qolsa — yana 30 soniya', async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    let p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1500);
    await p;
    await vi.advanceTimersByTimeAsync(30_000);
    const n = counters();
    p = S.incrementWindow('a', 600); // sinov
    expect(await S.incrementWindow('b', 600)).toBeNull(); // shu paytda kelgan boshqa so'rov kutmaydi
    await settle();
    expect(counters()).toBe(n + 1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await p).toBeNull();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await S.incrementWindow('a', 600)).toBeNull();
    expect(counters()).toBe(n + 1);
  });

  it("kvota tugagan (RESOURCE_EXHAUSTED) yoki xizmat ishlamayapti (UNAVAILABLE): darhol null, uzgich ochiladi", async () => {
    for (const mode of ['quota', 'unavailable'] as const) {
      S.resetDbGuard();
      h.touched.length = 0;
      h.mode = mode;
      expect(await S.incrementWindow('a', 600)).toBeNull();
      expect(S.dbHealthy()).toBe(false);
      await settle();
      const n = counters();
      expect(await S.incrementWindow('a', 600)).toBeNull();
      await S.recordEvent('guide');
      expect(counters()).toBe(n);
      expect(h.touched.filter((p) => p.startsWith('daily/'))).toEqual([]);
    }
  });

  it("mantiqiy xato (kvota yoki uzilish emas) uzgichni ochmaydi; hisoblagich baribir xato tashlamaydi", async () => {
    h.mode = 'exists';
    expect(await S.incrementWindow('a', 600)).toBeNull();
    expect(S.dbHealthy()).toBe(true);
    await expect(S.upsertAccount({ id: 5 }, 'bot')).rejects.toThrow(/ALREADY_EXISTS/); // hisob yozuvi xatosi avvalgidek chaqiruvchiga boradi
    await S.recordEvent('guide'); // statistika hech qachon xato tashlamaydi
    h.mode = 'ok';
    expect(await S.incrementWindow('a', 600)).toBe(1);
  });
});

describe('yangi ishga tushgan server (birinchi murojaat sekin)', () => {
  // Sog' bazada ham yangi serverning birinchi ulanishi 1–2,5 soniya: unga 4 soniya beriladi, keyingilariga — 1,5
  it("birinchi murojaat 2,5 soniya olsa ham natija keladi va uzgich ochilmaydi", async () => {
    Object.assign(h, { mode: 'slow', delay: 2500 });
    const p = S.incrementWindow('a', 600);
    await reached();
    await vi.advanceTimersByTimeAsync(2499);
    expect(await state(p)).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe(1);
    expect(S.dbHealthy()).toBe(true);
    expect(await S.incrementWindow('a', 600)).toBe(2);
    expect(h.sent).toEqual([]);
  });

  it("4 soniyadan ham kechiksa: so'rov kutmaydi, lekin kechikkan javob uzgichni yopadi (30 soniyalik statistika yo'qolmaydi)", async () => {
    Object.assign(h, { mode: 'slow', delay: 5000 });
    const p = S.incrementWindow('a', 600);
    await reached();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await p).toBeNull(); // so'rov 4 soniyada qaytdi
    expect(S.dbHealthy()).toBe(true); // baza «ishlamayapti» deb e'lon qilinmadi: server isinmoqda
    const n = counters();
    expect(await S.incrementWindow('b', 600)).toBeNull(); // isinguncha boshqa so'rovlar kutmaydi
    expect(counters()).toBe(n);
    await vi.advanceTimersByTimeAsync(1000); // birinchi yozuv orqada yetib bordi
    await settle();
    expect(await S.incrementWindow('a', 600)).toBe(2);
    expect(h.sent).toEqual([]);
  });

  it("6 soniyada ham javob kelmasa — baza ishlamayapti deb hisoblanadi", async () => {
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(3999);
    expect(await state(p)).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBeNull();
    expect(S.dbHealthy()).toBe(true);
    await vi.advanceTimersByTimeAsync(2100);
    expect(S.dbHealthy()).toBe(false);
    expect(await S.incrementWindow('a', 600)).toBeNull();
    expect(counters()).toBe(1);
  });
});

describe('hisob yozuvlari va hodisalar', () => {
  it("kirish (upsertAccount) 3 soniya kutadi, keyin hisobsiz davom etadi; baza sog' bo'lsa yozadi", async () => {
    expect(await S.upsertAccount({ id: 7, first_name: 'Ali', last_name: 'Valiyev', username: 'ali' }, 'miniapp', 'browser-aaaa-0001')).toEqual({ isNew: true, stored: true });
    expect(real.docs.get('accounts/7')).toMatchObject({ id: 7, name: 'Ali Valiyev', username: 'ali', source: 'miniapp', uid: 'browser-aaaa-0001', seen: { miniapp: true } });
    expect(dayTotal(TODAY)).toMatchObject({ events: { signup: 1 } });
    expect(await S.upsertAccount({ id: 7, first_name: 'Ali' }, 'bot')).toEqual({ isNew: false, stored: true });
    h.mode = 'hang';
    const p = S.upsertAccount({ id: 8 }, 'bot');
    await vi.advanceTimersByTimeAsync(2900);
    expect(await state(p)).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toEqual({ isNew: false, stored: false });
  });

  it("breaker ochiq paytda advokat belgisi baza tuzalgach yetib boradi (jim tashlab yuborilmaydi)", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1500);
    await p;
    expect(S.dbHealthy()).toBe(false);
    h.mode = 'ok';
    await S.markLawyerLead(11);
    await S.setAccountRole(11, 'lawyer');
    expect(real.docs.get('accounts/11')).toMatchObject({ lawyerLead: true, role: 'lawyer' });
  });

  it("fuqaroning hududi: yoziladi, almashadi, null bilan olib tashlanadi; ro'yxatda yo'q qiymat bazaga tushmaydi; kirish uni alohida o'qishsiz qaytaradi", async () => {
    await S.upsertAccount({ id: 7, first_name: 'Ali' }, 'miniapp');
    await S.setAccountRegion(7, 'Samarqand');
    expect(real.docs.get('accounts/7')).toMatchObject({ id: 7, name: 'Ali', source: 'miniapp', region: 'Samarqand' }); // hisobning qolgan maydonlari joyida
    // Kirish: hudud hisob yozilayotgan tranzaksiya o'qigan hujjatdan olinadi — o'qishlar soni avvalgidek bitta
    const reads = h.reads;
    expect(await S.upsertAccount({ id: 7, first_name: 'Ali' }, 'miniapp')).toEqual({ isNew: false, stored: true, region: 'Samarqand' });
    expect(h.reads - reads).toBe(1);
    await S.setAccountRegion(7, "Farg'ona");
    expect(real.docs.get('accounts/7')).toMatchObject({ region: "Farg'ona" });
    for (const bad of ['Mars', 'samarqand', '']) {
      await S.setAccountRegion(7, 'Buxoro');
      await S.setAccountRegion(7, bad);
      expect(real.docs.get('accounts/7')).toMatchObject({ region: null });
    }
    await S.setAccountRegion(7, 'Buxoro');
    await S.setAccountRegion(7, null);
    expect(real.docs.get('accounts/7')).toMatchObject({ name: 'Ali', region: null });
    expect(await S.upsertAccount({ id: 7, first_name: 'Ali' }, 'bot')).toEqual({ isNew: false, stored: true }); // hudud yo'q — javobda maydon ham yo'q
    // Hisobi hali ochilmagan odam botda hududni tanladi: hujjat shu yozuv bilan paydo bo'ladi, keyingi kirish uni to'liq hisobga aylantiradi
    await S.setAccountRegion(8, 'Xorazm');
    expect(real.docs.get('accounts/8')).toEqual({ region: 'Xorazm' });
    expect(await S.upsertAccount({ id: 8, first_name: 'Vali' }, 'bot')).toEqual({ isNew: false, stored: true, region: 'Xorazm' });
    expect(real.docs.get('accounts/8')).toMatchObject({ name: 'Vali', source: 'bot', firstSeen: T0, region: 'Xorazm' });
  });

  it("hudud yozuvi jim tashlab yuborilmaydi va xato tashlamaydi: uzgich ochiq bo'lsa ham urinadi, osilgan bazani 3 soniyadan ortiq kutmaydi", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    const p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1500);
    await p;
    expect(S.dbHealthy()).toBe(false);
    // Baza hali osilgan: yozuv baribir yuboriladi, chaqiruvchi esa 3 soniyadan keyin davom etadi — «tasdiqlanmadi» degan javob bilan
    const before = h.touched.length;
    const slow = S.setAccountRegion(11, 'Buxoro');
    await vi.advanceTimersByTimeAsync(2900);
    expect(await state(slow)).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(await slow).toBe(false);
    expect(h.touched.slice(before)).toEqual(['accounts/11']);
    // Baza tuzaldi, uzgich hali ochiq: yozuv yetib boradi va tasdiqlanadi
    h.mode = 'ok';
    expect(S.dbHealthy()).toBe(false);
    expect(await S.setAccountRegion(11, 'Buxoro')).toBe(true);
    expect(real.docs.get('accounts/11')).toEqual({ region: 'Buxoro' });
    // Baza rad etsa ham chaqiruvchiga xato chiqmaydi, lekin «saqlandi» ham demaydi; avvalgi qiymat joyida
    for (const mode of ['quota', 'unavailable'] as const) {
      h.mode = mode;
      await expect(S.setAccountRegion(11, 'Xorazm')).resolves.toBe(false);
      await expect(S.setAccountRegion(11, null)).resolves.toBe(false);
      expect(real.docs.get('accounts/11')).toEqual({ region: 'Buxoro' });
    }
    // Toifa va advokat belgisi yozuvlari avvalgidek hech narsa qaytarmaydi
    h.mode = 'ok';
    await expect(S.setAccountRole(11, 'citizen')).resolves.toBeUndefined();
    expect(real.docs.get('accounts/11')).toEqual({ region: 'Buxoro', role: 'citizen' });
  });

  it("hodisa bitta yozuv; tafsilot nomi tozalanadi", async () => {
    await S.recordEvent('tool_open', { detail: 'aliment' });
    await S.recordEvent('tool_open', { detail: 'a.b/c' });
    expect(h.writes).toHaveLength(2);
    expect(h.writes.every((p) => p.startsWith(`daily/${TODAY}/shards/`))).toBe(true);
    expect(dayTotal(TODAY)).toMatchObject({ date: TODAY, events: { tool_open: 2 }, details: { tool_open: { aliment: 1, a_b_c: 1 } } });
  });

  it("yangi brauzer ID'li tashrif: bitta o'qish va ikkita yozuv (oldin beshta edi); shu kuni qayta kirsa — bitta", async () => {
    await S.recordEvent('visit', { uid: 'browser-aaaa-0001' });
    expect([h.reads, h.writes.length]).toEqual([1, 2]);
    expect(dayTotal(TODAY)).toMatchObject({ events: { visit: 1 }, newUsers: 1, activeUsers: 1 });
    expect(real.docs.get('users/browser-aaaa-0001')).toMatchObject({ firstSeen: T0, firstDay: TODAY, lastDay: TODAY });
    await S.recordEvent('visit', { uid: 'browser-aaaa-0001' });
    expect([h.reads, h.writes.length]).toEqual([2, 3]);
    expect(dayTotal(TODAY)).toMatchObject({ events: { visit: 2 }, newUsers: 1, activeUsers: 1 });
    // Ertasi kuni: yangi foydalanuvchi emas, lekin o'sha kunning faol foydalanuvchisi
    vi.setSystemTime(T0 + 86_400_000);
    await S.recordVisit('browser-aaaa-0001');
    expect(h.writes.length).toBe(5);
    expect(dayTotal('2026-12-20')).toEqual({ date: '2026-12-20', events: { visit: 1 }, activeUsers: 1 });
    // ID'siz tashrif — faqat hodisa
    await S.recordEvent('visit');
    expect(dayTotal('2026-12-20')).toMatchObject({ events: { visit: 2 }, activeUsers: 1 });
  });

  it("eski tartibda bugun sanalgan brauzer ikkinchi marta faol deb sanalmaydi; statistika eski va yangi hisobni qo'shadi", async () => {
    // Yangilanishdan oldingi yozuvlar: foydalanuvchi hujjati (lastDay bilan) va kunlik `active` to'plami
    real.docs.set('users/browser-old-00001', { firstSeen: T0 - 5 * 86_400_000, firstDay: '2026-12-14', lastDay: TODAY });
    real.docs.set(`daily/${TODAY}/active/browser-old-00001`, { t: T0 });
    real.docs.set(`daily/${TODAY}`, { date: TODAY, newUsers: 4, events: { visit: 9 } });
    await S.recordVisit('browser-old-00001');
    await S.recordVisit('browser-new-00002');
    expect(dayTotal(TODAY)).toMatchObject({ newUsers: 5, activeUsers: 1, events: { visit: 11 } });
    const stats = await S.readStats(1, { accounts: 0 });
    expect(stats.days).toEqual([{ date: TODAY, newUsers: 5, activeUsers: 2, voiceSec: 0, events: { visit: 11 }, liveVoice: 0 }]);
    expect(stats.totalUsers).toBe(2);
  });
});

describe('egasiga ogohlantirish', () => {
  const db = () => h.sent.filter((m) => /Firestore/.test(m.text));

  it("baza o'zi «kvota tugadi» desa — darhol bitta xabar; 30 daqiqa ichida qaytarilmaydi", async () => {
    h.mode = 'quota';
    expect(await S.incrementWindow('a', 600)).toBeNull();
    await settle();
    expect(db()).toHaveLength(1);
    expect(db()[0]).toMatchObject({ id: 900 });
    expect(db()[0].text).toMatch(/javob bermayapti/);
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(31_000);
      expect(await S.incrementWindow('a', 600)).toBeNull();
      await settle();
    }
    expect(db()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(await S.incrementWindow('a', 600)).toBeNull();
    await settle();
    expect(db()).toHaveLength(2);
  });

  it("osilib qolgan baza: qisqa kechikishlar uchun xabar yo'q, kechikish 3 daqiqa uzluksiz davom etsa — bitta xabar", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    h.mode = 'hang';
    let p = S.incrementWindow('a', 600);
    await vi.advanceTimersByTimeAsync(1500);
    await p;
    await vi.advanceTimersByTimeAsync(5000);
    expect(db()).toEqual([]);
    // Har 30 soniyalik tanaffusdan keyingi sinov ham javobsiz: uzilish tasdiqlangan, lekin 3 daqiqa o'tmaguncha xabar yo'q
    const probe = async () => {
      await vi.advanceTimersByTimeAsync(27_100); // tanaffus (30 s) tugagach — keyingi sinov
      p = S.incrementWindow('a', 600);
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      await vi.advanceTimersByTimeAsync(3000); // adminlar ro'yxatini o'qish ham osilgan: muhitdagi adminga baribir yetadi
    };
    await probe();
    expect(db()).toEqual([]);
    for (let i = 0; i < 6; i++) await probe();
    expect(db().map((m) => m.id)).toEqual([900]);
  });

  it("baza kechikib, keyin yana javob bersa — kechikish hisobi boshidan boshlanadi, xabar yo'q", async () => {
    expect(await S.incrementWindow('a', 600)).toBe(1);
    for (let round = 0; round < 3; round++) {
      h.mode = 'hang';
      let p = S.incrementWindow('a', 600);
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      await vi.advanceTimersByTimeAsync(30_100);
      p = S.incrementWindow('a', 600); // sinov ham javobsiz — tasdiqlangan kechikish
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      await vi.advanceTimersByTimeAsync(30_100);
      h.mode = 'ok';
      expect(await S.incrementWindow('a', 600)).not.toBeNull(); // baza tiklandi
      await vi.advanceTimersByTimeAsync(40_000);
    }
    await settle();
    expect(db()).toEqual([]);
  });

  it("bot tokeni yoki admin bo'lmasa hech narsa yuborilmaydi; bazadagi adminlar ham xabar oladi", async () => {
    real.docs.set('config/admin', { tgIds: [901, 900] });
    await S.alertAdmins('k1', 'matn');
    expect(h.sent.map((m) => m.id).sort()).toEqual([900, 901]);
    await S.alertAdmins('k1', 'matn'); // shu kalit bo'yicha 30 daqiqada bir marta
    expect(h.sent).toHaveLength(2);
    delete process.env.TELEGRAM_BOT_TOKEN;
    await S.alertAdmins('k2', 'matn');
    expect(h.sent).toHaveLength(2);
  });
});
