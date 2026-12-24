// Jonli suhbat hisobi va /api/live himoyasi — haqiqiy modullar, xotiradagi baza bilan. Tarmoqqa hech narsa chiqmaydi.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

const h = vi.hoisted(() => {
  process.env.DAVO_NO_STATS = '1'; // hodisalar hech qayerga yozilmaydi
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  return { db: null as any, budgetOk: true, speakerOn: true, geminiDown: false, healthy: true, calls: { budget: [] as string[], speaker: 0 }, alerts: [] as string[] };
});
// getDb va adminlarga xabar almashtiriladi: qolgan funksiyalar haqiqiy (baza ulanmagan holatda ular jim o'tadi).
// dbHealthy — store.ts uzgichining holati («baza hozirgina javob bermadi»): sinovda qo'lda boshqariladi
vi.mock('../src/server/store.js', async (orig) => ({ ...(await orig<typeof import('../src/server/store')>()), getDb: async () => h.db, dbHealthy: () => h.healthy, alertAdmins: async (key: string) => void h.alerts.push(key) }));
vi.mock('../src/server/ratelimit.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/ratelimit')>()),
  // Haqiqiy withinBudgetAs limits.test.ts da sinalgan; bu yerda faqat kim nomidan so'ralgani. Admin hech qachon rad etilmaydi
  withinBudgetAs: async (name: string, who: string) => (h.calls.budget.push(`${name}:${who}`), who === 'admin' || h.budgetOk),
}));
vi.mock('../src/server/live.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/live')>()),
  speakerEnabled: () => h.speakerOn,
  createLiveToken: async () => {
    if (h.geminiDown) throw new Error('live token: 503');
    return 'gemini-token';
  },
  createSpeakerToken: async () => (h.calls.speaker++, { token: 'amaki-token', voice: 'v', model: 'm' }),
}));

const V = await import('../src/server/voice-quota');
const { POST } = await import('../api/live');
const { makeSession } = await import('../src/server/telegram');
const { resetLimits } = await import('../src/server/ratelimit');

const Q = V.QUOTA;
const T0 = Date.UTC(2026, 11, 19, 6); // Toshkentda 11:00
const DAY = '2026-12-19';
const IP = 'a'.repeat(24);
const SID = '0f8fad5b-d9cb-469f-a165-70867728950e';
let ops = { reads: 0, writes: 0 };
const doc = (path: string) => h.db.docs.get(path);
const pass = (sec: number) => vi.setSystemTime(Date.now() + sec * 1000);
const guest = async (uid: string) => (await V.identify(null, uid))!;
const granted = (r: Awaited<ReturnType<typeof V.reserveVoice>>) => r as { ok: true; sid: string; granted: number; left: number };

/** Xotiradagi baza, o'qish va yozishlar sanaladi */
function countedDb() {
  const db = fakeDb();
  ops = { reads: 0, writes: 0 };
  return {
    ...db,
    doc: (path: string) => {
      const d = db.doc(path);
      return { ...d, get: async () => (ops.reads++, d.get()), set: async (data: Record<string, any>, o?: { merge?: boolean }) => (ops.writes++, d.set(data, o)) };
    },
    runTransaction: <T>(fn: (tx: any) => Promise<T>) =>
      db.runTransaction<T>((tx) => fn({ ...tx, get: (ref: { path: string }) => (ops.reads++, tx.get(ref)), set: (...a: [any, any, any]) => (ops.writes++, tx.set(...a)), update: (...a: [any, any]) => (ops.writes++, tx.update(...a)) })),
  };
}

beforeEach(() => {
  h.db = countedDb();
  Object.assign(h, { budgetOk: true, speakerOn: true, geminiDown: false, healthy: true, calls: { budget: [], speaker: 0 }, alerts: [] });
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('testda tarmoq yopiq'))));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.ADMIN_TG_ID;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.GEMINI_API_KEY;
  delete process.env.TELEGRAM_BOT_TOKEN;
});

describe('sof hisob', () => {
  it('kelishilgan sonlar', () => {
    expect(Q).toMatchObject({ guestSec: 60, userSec: 60, minChargeSec: 20, sessionMaxSec: 240, adminSessionMaxSec: 480, startsPerDay: { guest: 6, user: 8, pro: 20, gift: 8 }, dayIssuedSec: { guest: 480, user: 600, pro: 1920, gift: 960 }, ipGuestIssuedSec: 9000, globalIssuedSec: 36_000, guestPoolShare: 0.6 });
  });
  it("har boshlash kamida 20 soniya turadi: darhol tugatilsa ham vaqt deyarli to'liq qaytmaydi", () => {
    expect(V.computeRefund(120, T0, T0 + 500)).toBe(100);
    expect(V.computeRefund(120, T0, T0 + 20_000)).toBe(100);
    expect(V.computeRefund(120, T0, T0 + 45_000)).toBe(75);
    expect(V.computeRefund(120, T0, T0 + 500_000)).toBe(0);
    expect(V.computeRefund(15, T0, T0 + 1000)).toBe(0); // 20 soniyadan kichik ulush to'liq yechiladi
  });
  it("berilgan soniyalar chegarasi: qolgan joygacha qisqartiradi, mehmonga ulush va IP ham qo'llanadi, admin mustasno", () => {
    const q = { ...Q, globalIssuedSec: 1000, ipGuestIssuedSec: 300, guestPoolShare: 0.6, minGrantSec: 15 };
    const cap = (n: number, who: { tier: 'guest' | 'user' | 'pro'; admin?: boolean }, global: number, ip: number | null = null) => V.capByIssued(n, who, { global, ip }, q);
    expect(cap(120, { tier: 'user' }, 0)).toEqual({ granted: 120 });
    expect(cap(120, { tier: 'user' }, 950)).toEqual({ granted: 50 });
    expect(cap(120, { tier: 'user' }, 990)).toEqual({ granted: 0, reason: 'busy' });
    expect(cap(120, { tier: 'guest' }, 0, 200)).toEqual({ granted: 100 });
    expect(cap(120, { tier: 'guest' }, 0, 290)).toEqual({ granted: 0, reason: 'guest' });
    expect(cap(120, { tier: 'guest' }, 560, 0)).toEqual({ granted: 40 }); // mehmonlar ulushi: 600
    expect(cap(120, { tier: 'guest' }, 590, 0)).toEqual({ granted: 0, reason: 'guest' });
    expect(cap(120, { tier: 'user' }, 590)).toEqual({ granted: 120 }); // kirgan foydalanuvchiga ulush taalluqli emas
    expect(cap(480, { tier: 'pro', admin: true }, 5000)).toEqual({ granted: 480 });
  });
  it("egasining kalitlari bazasiz aniqlanadi; noto'g'ri ID kalit bermaydi", () => {
    expect(V.ownerKeys(42, 'browser-id-1')).toEqual(['tg_42', 'anon_browser-id-1']);
    expect(V.ownerKeys(null, 'browser-id-1')).toEqual(['anon_browser-id-1']);
    expect(V.ownerKeys(null, 'x')).toEqual([]);
    expect(V.ownerKeys(null, undefined)).toEqual([]);
  });
});

describe("«boshladi — darhol tugatdi» aylanasi chegaradan o'tmaydi", () => {
  it("bitta IP: mehmonlar ID almashtirib ham kuniga 9000 soniyadan ortiq token ololmaydi", async () => {
    let issued = 0;
    let tokens = 0;
    const refused = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = await V.reserveVoice(await guest(`loop-guest-${i}`), IP);
      if (!r.ok) {
        refused.add(r.reason);
        continue;
      }
      issued += r.granted;
      tokens++;
      await V.releaseVoice(r.sid, V.ownerKeys(null, `loop-guest-${i}`)); // darhol "tugatdim"
    }
    expect([issued, tokens]).toEqual([Q.ipGuestIssuedSec, 150]);
    expect([...refused]).toEqual(['guest']);
    // Daftarda esa oz ko'rinadi (har biri 20 soniya): eski chegaralar shunga qarab bu aylanani to'xtata olmasdi
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 150 * 20, voiceIssued: 9000 });
    expect(doc(`voice/ip_${IP}_${DAY}`)).toMatchObject({ used: 150 * 20, issued: 9000, starts: 150 });
  });

  it("bitta mehmon: har boshlash kamida 20 soniya yechadi — bepul daqiqa uch boshlashda tugaydi", async () => {
    const id = await guest('same-guest-1');
    const grants: number[] = [];
    let last = '';
    for (let i = 0; i < 9; i++) {
      const r = await V.reserveVoice(id, IP);
      if (!r.ok) {
        last = r.reason;
        break;
      }
      grants.push(r.granted);
      await V.releaseVoice(r.sid, id.who);
    }
    expect(grants).toEqual([60, 40, 20]);
    expect(last).toBe('limit');
    expect(doc('voice/anon_same-guest-1')).toMatchObject({ used: 60, starts: 3 });
  });

  it("ko'p IP: mehmonlar berilgan vaqtning 60 foizida, hamma 36000 soniyada to'xtaydi; admin baribir gaplasha oladi", async () => {
    let guests = 0;
    let users = 0;
    const why = { guest: new Set<string>(), user: new Set<string>() };
    for (let i = 0; i < 450; i++) {
      const id = await guest(`many-ip-guest-${i}`);
      const r = await V.reserveVoice(id, i.toString(16).padStart(24, '0'));
      if (!r.ok) {
        why.guest.add(r.reason);
        continue;
      }
      guests += r.granted;
      await V.releaseVoice(r.sid, id.who);
    }
    expect(guests).toBe(Q.globalIssuedSec * Q.guestPoolShare);
    expect([...why.guest]).toEqual(['guest']);
    for (let i = 0; i < 300; i++) {
      const r = await V.reserveVoice((await V.identify(5000 + i, undefined))!);
      if (!r.ok) {
        why.user.add(r.reason);
        continue;
      }
      users += r.granted;
      await V.releaseVoice(r.sid, `tg_${5000 + i}`);
    }
    expect(guests + users).toBe(Q.globalIssuedSec);
    expect([...why.user]).toEqual(['busy']);
    expect(doc(`daily/${DAY}`).voiceSec).toBeLessThan(Q.globalDailySec); // haqiqiy sarf bo'yicha eski chegaraga yetilmagan
    await h.db.doc('config/admin').set({ tgIds: [900] });
    expect(await V.reserveVoice((await V.identify(900, undefined))!)).toMatchObject({ ok: true, granted: Q.adminSessionMaxSec });
    expect(doc(`daily/${DAY}`).voiceIssued).toBe(Q.globalIssuedSec); // admin tokeni umumiy "berilgan" hisobiga qo'shilmaydi
  });
});

describe('obunachiga alohida limit (liveLimitSec)', () => {
  it("admin qo'ygan limit olinadi; yaroqsizi e'tiborsiz — odatdagi 15 daqiqa", async () => {
    const until = Date.now() + 30 * 86_400_000;
    await h.db.doc('accounts/7101').set({ plan: 'pro', proUntil: until, liveLimitSec: 1200 });
    await h.db.doc('accounts/7102').set({ plan: 'pro', proUntil: until });
    await h.db.doc('accounts/7103').set({ plan: 'pro', proUntil: until, liveLimitSec: 999_999 });
    await h.db.doc('accounts/7104').set({ liveLimitSec: 1200 }); // obunasiz: limit tegilmaydi
    expect((await V.identify(7101, undefined))!.limit).toBe(1200);
    expect((await V.identify(7102, undefined))!.limit).toBe(V.QUOTA.proPeriodSec);
    expect((await V.identify(7103, undefined))!.limit).toBe(V.QUOTA.proPeriodSec);
    expect((await V.identify(7104, undefined))!).toMatchObject({ tier: 'user', limit: V.QUOTA.userSec });
  });
});

describe('halol foydalanish', () => {
  it("mehmon o'zining 60 soniyasini to'liq oladi: bitta suhbatda ham, bo'lib-bo'lib ham", async () => {
    const a = await guest('honest-guest-a');
    const one = granted(await V.reserveVoice(a, IP));
    expect(one).toMatchObject({ ok: true, granted: 60, left: 60 });
    pass(60);
    await V.releaseVoice(one.sid, a.who);
    expect(doc('voice/anon_honest-guest-a').used).toBe(60);
    expect(await V.reserveVoice(a, IP)).toMatchObject({ ok: false, reason: 'limit', left: 0 });

    const b = await guest('honest-guest-b');
    const talked: number[] = [];
    for (const sec of [20, 25, 15]) {
      const r = granted(await V.reserveVoice(b, IP));
      expect(r.granted).toBe(60 - talked.reduce((x, y) => x + y, 0));
      pass(sec);
      await V.releaseVoice(r.sid, b.who);
      talked.push(sec);
    }
    expect(doc('voice/anon_honest-guest-b').used).toBe(60);
    expect(await V.reserveVoice(b, IP)).toMatchObject({ ok: false, reason: 'limit' });
  });

  it("kirish ikkinchi bepul daqiqani bermaydi: shu brauzerda mehmon bo'lib gaplashgani ham sanaladi; PRO'ga tegmaydi", async () => {
    const g = await guest('shared-browser-1');
    const one = granted(await V.reserveVoice(g, IP));
    pass(40);
    await V.releaseVoice(one.sid, g.who);
    // Kirdi: 60 dan 40 tasi ishlatilgan — 20 soniya qoldi
    const user = (await V.identify(7200, 'shared-browser-1'))!;
    const two = granted(await V.reserveVoice(user));
    expect(two).toMatchObject({ ok: true, granted: 20, left: 20 });
    pass(20);
    await V.releaseVoice(two.sid, user.who);
    expect(await V.reserveVoice(user)).toMatchObject({ ok: false, reason: 'limit', left: 0 });
    // Mehmon bo'lib gaplashmagan odam to'liq daqiqasini oladi; obuna olgan odamga mehmonlik vaqti ta'sir qilmaydi
    expect(await V.reserveVoice((await V.identify(7201, 'clean-browser-1'))!)).toMatchObject({ ok: true, granted: 60 });
    await h.db.doc('accounts/7200').set({ plan: 'pro', proUntil: Date.now() + 30 * 86_400_000 });
    expect(await V.reserveVoice((await V.identify(7200, 'shared-browser-1'))!)).toMatchObject({ ok: true, left: Q.proPeriodSec });
  });

  it("qaytarish: ishlatilmagan vaqt odamning o'z hisobiga qaytadi (20 soniyalik eng kam haq bilan), berilgani esa kamaymaydi", async () => {
    await h.db.doc('accounts/42').set({ plan: 'pro', proUntil: T0 + 30 * 86_400_000 });
    const pro = (await V.identify(42, undefined))!;
    expect(pro).toMatchObject({ tier: 'pro', limit: 900 });
    const first = granted(await V.reserveVoice(pro));
    expect(first.granted).toBe(240);
    pass(3);
    await V.releaseVoice(first.sid, V.ownerKeys(42, undefined)); // "end" egasini obuna davrini bilmasdan taniydi
    expect(doc(`voice/${pro.who}`).used).toBe(20); // 3 soniya gaplashdi: 20 yechildi, 220 qaytdi
    const second = granted(await V.reserveVoice(pro));
    pass(200);
    await V.releaseVoice(second.sid, 'tg_42');
    expect(doc(`voice/${pro.who}`).used).toBe(220);
    expect(doc(`voiceSessions/${second.sid}`)).toMatchObject({ ended: true, usedSec: 200 });
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 220, voiceIssued: 480 }); // statistika — haqiqiy sarf
    expect((await V.reserveVoice(pro)) as { granted: number }).toMatchObject({ ok: true, granted: 240, left: 680 });
  });

  it("zal: bitta Wi-Fi ortidagi 150 mehmon 60 soniyadan oladi; undan keyin ham kirgan foydalanuvchi to'siqsiz gaplashadi", async () => {
    for (let i = 0; i < 150; i++) {
      const id = await guest(`hall-guest-${i}`);
      const r = granted(await V.reserveVoice(id, IP));
      expect(r).toMatchObject({ ok: true, granted: 60 });
      pass(30);
      await V.releaseVoice(r.sid, id.who);
    }
    expect(await V.reserveVoice(await guest('hall-guest-151'), IP)).toMatchObject({ ok: false, reason: 'guest' }); // kirish taklif qilinadi
    expect(await V.reserveVoice((await V.identify(7001, undefined))!, IP)).toMatchObject({ ok: true, granted: 60 });
  });

  it("token berilmasa (Gemini javob bermadi) hech narsa yechilmaydi: vaqt, boshlash va berilgan hisoblagichlar ortga qaytadi", async () => {
    const id = await guest('unlucky-guest-1');
    for (let i = 0; i < 10; i++) await V.releaseVoice(granted(await V.reserveVoice(id, IP)).sid, id.who, true);
    expect(doc('voice/anon_unlucky-guest-1')).toMatchObject({ used: 0, starts: 0 });
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 0, voiceIssued: 0 });
    expect(doc(`voice/ip_${IP}_${DAY}`)).toMatchObject({ used: 0, issued: 0, starts: 0 });
    expect(await V.reserveVoice(id, IP)).toMatchObject({ ok: true, granted: 60 });
  });

  it("suhbatni faqat egasi tugatadi; ikkinchi «end» hech narsa qaytarmaydi", async () => {
    const id = await guest('owner-guest-1');
    const r = granted(await V.reserveVoice(id, IP));
    await V.releaseVoice(r.sid, 'anon_other-guest-9');
    await V.releaseVoice(r.sid, ['tg_77']);
    expect(doc('voice/anon_owner-guest-1').used).toBe(60);
    await V.releaseVoice(r.sid, V.ownerKeys(null, 'owner-guest-1'));
    await V.releaseVoice(r.sid, V.ownerKeys(null, 'owner-guest-1'));
    expect(doc('voice/anon_owner-guest-1').used).toBe(20);
    // tg_9 kaliti tg_90 ning suhbatiga mos kelmaydi
    const u = granted(await V.reserveVoice((await V.identify(90, undefined))!));
    await V.releaseVoice(u.sid, 'tg_9');
    expect(doc('voice/tg_90').used).toBe(60);
    await V.releaseVoice(u.sid, 'tg_90');
    expect(doc('voice/tg_90').used).toBe(20);
  });

  it("obunachi qisqa-qisqa gaplashsa ham kuni yopilmaydi: 20 soniyadan 20 marta (ilgari 8 martadan keyin «ertaga» chiqardi), berilgan soniyalar chegarasi esa o'sha", async () => {
    await h.db.doc('accounts/398').set({ plan: 'pro', proUntil: T0 + 30 * 86_400_000, liveLimitSec: 1200 });
    const id = (await V.identify(398, undefined))!;
    const grants: number[] = [];
    for (let i = 0; i < Q.startsPerDay.pro; i++) {
      const r = granted(await V.reserveVoice(id));
      grants.push(r.granted);
      pass(20);
      await V.releaseVoice(r.sid, 'tg_398', false, false, i ? 18 : 0);
      expect(doc(`voiceSessions/${r.sid}`)).toMatchObject({ usedSec: 20, heardSec: i ? 18 : 0 });
    }
    expect(grants).toEqual([...Array(4).fill(240), ...Array(16).fill(60)]);
    expect(grants.reduce((a, b) => a + b)).toBeLessThanOrEqual(Q.dayIssuedSec.pro);
    expect(await V.reserveVoice(id)).toMatchObject({ ok: false, reason: 'starts' });
  });

  it("bitta hisob kuniga cheklangan soniya oladi: bir necha PRO hisob umumiy chegarani tugatib, zalni «band» qila olmaydi", async () => {
    // Advokat sifatida ro'yxatdan o'tganga tasdiqsiz berilgan PRO (to'lanmagan) va to'lagan obunachi
    for (let i = 0; i < 4; i++) await h.db.doc(`accounts/${300 + i}`).set({ plan: 'pro', proUntil: T0 + 30 * 86_400_000, lawyerGift: true });
    await h.db.doc('accounts/399').set({ plan: 'pro', proUntil: T0 + 30 * 86_400_000, paidTotal: 49_000 });
    const issuedBy = async (tgId: number) => {
      const id = (await V.identify(tgId, undefined))!;
      let sum = 0;
      for (let i = 0; i < 30; i++) {
        const r = await V.reserveVoice(id);
        if (!r.ok) break;
        sum += r.granted;
        pass(1);
        await V.releaseVoice(r.sid, `tg_${tgId}`);
      }
      return sum;
    };
    for (let i = 0; i < 4; i++) expect(await issuedBy(300 + i)).toBeLessThanOrEqual(Q.dayIssuedSec.gift);
    expect(await issuedBy(399)).toBeLessThanOrEqual(Q.dayIssuedSec.pro);
    expect(doc(`daily/${DAY}`).voiceIssued).toBeLessThan(Q.globalIssuedSec / 6);
    // Halol foydalanuvchi baribir gaplashadi
    expect(await V.reserveVoice((await V.identify(7100, undefined))!)).toMatchObject({ ok: true, granted: 60 });
  });

  it("ulanmagan suhbat (connected: false, 20 soniya ichida): kuniga bir marta vaqt va boshlash to'liq qaytadi; berilgan hisob o'zgarmaydi", async () => {
    const id = await guest('mic-denied-guest');
    const a = granted(await V.reserveVoice(id, IP));
    pass(4);
    await V.releaseVoice(a.sid, id.who, false, true);
    expect(doc('voice/anon_mic-denied-guest')).toMatchObject({ used: 0, starts: 0 });
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceIssued: 60 });
    const b = granted(await V.reserveVoice(id, IP));
    pass(4);
    await V.releaseVoice(b.sid, id.who, false, true); // ikkinchisi — oddiy qaytarish (20 soniya yechiladi)
    expect(doc('voice/anon_mic-denied-guest')).toMatchObject({ used: 20, starts: 1 });
    const c = granted(await V.reserveVoice(id, IP));
    pass(60);
    await V.releaseVoice(c.sid, id.who, false, true); // 20 soniyadan keyin «ulanmadi» deyilsa ham — oddiy hisob
    expect(doc('voice/anon_mic-denied-guest')).toMatchObject({ used: 60, starts: 2 }); // qolgan 40 soniyaning hammasi
  });

  it("baza sozlangan, lekin ulanmagan bo'lsa token hisobsiz berilmaydi", async () => {
    h.db = null;
    process.env.FIREBASE_SERVICE_ACCOUNT = '{}';
    try {
      await expect(V.reserveVoice(await guest('no-store-guest'))).rejects.toThrow(/unavailable/);
    } finally {
      delete process.env.FIREBASE_SERVICE_ACCOUNT;
    }
    expect(await V.reserveVoice(await guest('no-store-guest'))).toMatchObject({ ok: true, sid: 'nostore' }); // mahalliy ishga tushirish
  });
});

describe('/api/live', () => {
  const ipKey = (ip: string) => createHash('sha256').update(ip).digest('hex').slice(0, 24);
  const post = (body: unknown, ip: string, headers: Record<string, string> = {}) =>
    POST(new Request('http://x/api/live', { method: 'POST', headers: { 'x-forwarded-for': ip, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  const start = async (who: { uid?: string; session?: string }, ip: string, headers: Record<string, string> = {}) => {
    const res = await post({ action: 'start', ...who }, ip, headers);
    return { status: res.status, ...((await res.json().catch(() => ({}))) as { sid?: string; tier?: string; seconds?: number; token?: string; tts?: unknown; error?: string }) };
  };

  it("«Amaki» ovozi tokeni: mehmonga berilmaydi; kirgan foydalanuvchiga faqat kunlik chegara ichida", async () => {
    expect(await start({ uid: 'guest-no-voice' }, '10.1.0.1')).toMatchObject({ status: 200, token: 'gemini-token', tier: 'guest', seconds: 60, tts: null });
    expect(h.calls).toEqual({ budget: [], speaker: 0 }); // mehmon uchun kunlik hisob ham sarflanmaydi

    expect(await start({ session: makeSession(501), uid: 'user-browser-1' }, '10.1.0.1')).toMatchObject({ status: 200, tier: 'user', tts: { token: 'amaki-token' } });
    expect(h.calls).toEqual({ budget: ['speaker:free'], speaker: 1 });

    h.budgetOk = false; // kunlik chegara (yoki bepul ulush) to'ldi: suhbat boshlanadi, faqat Gemini ovozida
    expect(await start({ session: makeSession(502) }, '10.1.0.1')).toMatchObject({ status: 200, tier: 'user', token: 'gemini-token', tts: null });
    await h.db.doc('config/admin').set({ tgIds: [900] });
    // Namoyish: admin sanaladi, lekin «Amaki» ovozidan mahrum qilinmaydi
    expect(await start({ session: makeSession(900) }, '10.1.0.1')).toMatchObject({ status: 200, tier: 'pro', seconds: Q.adminSessionMaxSec, tts: { token: 'amaki-token' } });
    expect(h.calls.budget.at(-1)).toBe('speaker:admin');
    await h.db.doc('accounts/505').set({ plan: 'pro', proUntil: T0 + 86_400_000, paidTotal: 49_000 });
    await start({ session: makeSession(505) }, '10.1.0.1');
    expect(h.calls.budget.at(-1)).toBe('speaker:pro'); // to'lagan obunachi — umumiy chegara, bepul ulush emas
    expect(h.calls.speaker).toBe(2);

    h.budgetOk = true;
    h.speakerOn = false; // LIVE_VOICE=gemini yoki kalit yo'q: hisob so'ralmaydi ham
    expect(await start({ session: makeSession(503) }, '10.1.0.1')).toMatchObject({ status: 200, tts: null });
    expect(h.calls.budget).toHaveLength(4);
  });

  it("Gemini tokeni olinmasa «Amaki» tokeni ham olinmaydi va kunlik hisobdan birlik ketmaydi", async () => {
    h.geminiDown = true;
    expect(await start({ session: makeSession(510) }, '10.1.0.9')).toMatchObject({ status: 503 });
    expect(h.calls).toEqual({ budget: [], speaker: 0 });
  });

  it("baza javob bermasa «start» 3 soniyada 503 qaytaradi (osilib qolmaydi); band qilish osilsa — yana ko'pi bilan 1 soniya", async () => {
    const real = h.db;
    h.db = { ...real, doc: (p: string) => ({ ...real.doc(p), get: () => new Promise(() => {}) }), runTransaction: () => new Promise(() => {}) };
    const p = start({ session: makeSession(520) }, '10.1.0.10');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toMatchObject({ status: 503, error: 'unavailable' });
    const g = start({ uid: 'hang-guest-0001' }, '10.1.0.10'); // mehmon: hisob o'qilmaydi, lekin band qilish ham kutilmaydi
    // 3 soniyada «ishlamayapti» deb qaror qilinadi; kechikkan band qilish shu so'rov ichida qaytarilishi uchun yana 1 soniya beriladi
    await vi.advanceTimersByTimeAsync(4000);
    expect(await g).toMatchObject({ status: 503 });
  });

  it("band qilish 3 soniyadan keyin tugasa: 503 qaytadi va vaqt to'liq ortga qaytariladi — odam boshlanmagan suhbat uchun vaqtidan ayrilmaydi", async () => {
    const real = h.db;
    const sessions = () => [...real.docs].filter(([path]: [string]) => path.startsWith('voiceSessions/')).map(([, d]: [string, any]) => d.ended);
    /** Keyingi bitta tranzaksiya (band qilish) shuncha kechikadi; qolganlari odatdagidek */
    const slowOnce = (ms: number) => {
      let slow = true;
      h.db = { ...real, runTransaction: (fn: any) => (slow ? ((slow = false), new Promise((resolve, reject) => setTimeout(() => real.runTransaction(fn).then(resolve, reject), ms))) : real.runTransaction(fn)) };
    };
    const session = makeSession(42);
    const head = { 'x-davo-session': session };
    // 1) Band qilish 3,5 soniyada tugadi: javob 3 soniyada «ishlamayapti» deb qaror qilgan, lekin qaytarish tugashini (1 soniyagacha) kutadi —
    //    javobdan keyin server muzlatiladi, shuning uchun qaytarish javob ketguncha bajarilgan bo'lishi kerak
    slowOnce(3500);
    let answered = false;
    const p = start({ session }, '10.9.0.1', head).finally(() => (answered = true));
    await vi.advanceTimersByTimeAsync(3100);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toMatchObject({ status: 503, error: 'unavailable' });
    expect(doc('voice/tg_42')).toMatchObject({ used: 0, starts: 0, dayIssued: 0 });
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 0, voiceIssued: 0 });
    expect(sessions()).toEqual([true]);
    // 2) Juda kech (6 soniyada) tugasa: javob 4 soniyadan uzoq kutmaydi, qaytarish esa tranzaksiya tugagach baribir bajariladi
    slowOnce(6000);
    const q = start({ session }, '10.9.0.1', head);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await q).toMatchObject({ status: 503, error: 'unavailable' });
    expect(sessions()).toEqual([true]); // hali band qilinmagan
    await vi.advanceTimersByTimeAsync(2100);
    expect(doc('voice/tg_42')).toMatchObject({ used: 0, starts: 0, dayIssued: 0 });
    expect(sessions()).toEqual([true, true]);
    // Keyingi bosish «vaqtingiz tugadi» emas — odatdagi ruxsat
    h.db = real;
    expect(await start({ session }, '10.9.0.1', head)).toMatchObject({ status: 200, tier: 'user', seconds: 60 });
  });

  it("admin (namoyish va mashqlar) boshlashlar soni bilan cheklanmaydi: kuniga 20 tadan ham, 10 daqiqada 12 tadan ham ko'p boshlay oladi", async () => {
    resetLimits(); // adminlar ro'yxati keshi oldingi sinovdan qolmasin
    await h.db.doc('config/admin').set({ tgIds: [900] });
    const session = makeSession(900);
    const codes: number[] = [];
    for (let i = 0; i < 30; i++) {
      const r = await start({ session }, '10.9.0.2', { 'x-davo-session': session });
      codes.push(r.status);
      pass(1);
      if (r.sid) await post({ action: 'end', sid: r.sid, session }, '10.9.0.2');
    }
    expect(codes.every((c) => c === 200), codes.join(',')).toBe(true);
    // Adminning chegarasi — kunlik vaqti (har boshlash kamida 20 soniya): cheksiz emas
    expect(doc(`voice/tg_900_adm_${DAY}`)).toMatchObject({ used: 30 * Q.minChargeSec, starts: 30 });
    expect(Q.adminDaySec).toBe(3600);
    // Oddiy hisob uchun ikkala chegara ham joyida: 10 daqiqada 12 ta
    const user = makeSession(901);
    const mine: number[] = [];
    for (let i = 0; i < 14; i++) mine.push((await start({ session: user }, '10.9.0.2', { 'x-davo-session': user })).status);
    expect(mine.slice(12)).toEqual([429, 429]);
  });

  it("bugungi boshlashlar (yoki shu hisobga bugun berilgan vaqt) tugasa: 429 va `starts` kodi — ilova «birozdan keyin» emas, «ertaga» deydi", async () => {
    await h.db.doc('accounts/505').set({ plan: 'pro', proUntil: T0 + 30 * 86_400_000, paidTotal: 29_000 });
    const session = makeSession(505);
    const codes: (number | string | undefined)[] = [];
    for (let i = 0; i < 21; i++) {
      const r = await start({ session }, '10.9.0.3', { 'x-davo-session': session });
      codes.push(r.status === 200 ? 200 : r.error);
      pass(30);
      if (r.sid) await post({ action: 'end', sid: r.sid, session, heard: 12.4 }, '10.9.0.3');
      pass(60);
    }
    // To'lagan obunachi: kuniga 20 ta boshlash (jami 1920 soniyalik token: 4 × 240, keyin 60 dan) — yigirma birinchisida kunlik chegara
    expect(codes).toEqual([...Array(20).fill(200), 'starts']);
    const res = await post({ action: 'start', session }, '10.9.0.3', { 'x-davo-session': session });
    expect([res.status, await res.json()]).toEqual([429, { error: 'starts' }]);
  });

  it("baza «hozirgina javob bermadi» deb belgilangan bo'lsa ham boshlash rad etilmaydi: bitta sekin yozuv jonli suhbatni 30 soniyaga yopib qo'ymaydi", async () => {
    h.healthy = false;
    expect(await start({ uid: 'breaker-guest-01' }, '10.9.0.4')).toMatchObject({ status: 200, seconds: 60 });
    const session = makeSession(43);
    expect(await start({ session }, '10.9.0.4', { 'x-davo-session': session })).toMatchObject({ status: 200, tier: 'user' });
  });

  it("soxta sessiya bilan kelgan so'rov mehmon hisoblanadi va ovoz tokenini olmaydi", async () => {
    expect(await start({ session: 's1.501.9999999999.soxta', uid: 'forged-session-1' }, '10.1.0.2')).toMatchObject({ status: 200, tier: 'guest', tts: null });
    expect(await start({ session: 's1.501.9999999999.soxta' }, '10.1.0.2')).toMatchObject({ status: 400 });
    expect(h.calls.speaker).toBe(0);
  });

  it("to'liq yo'l: boshlash → 45 soniya → «end» → qolgani qaytadi; kun almashsa ham admin vaqti egasiga qaytadi", async () => {
    const g = await start({ uid: 'path-guest-01' }, '10.1.0.3');
    pass(45);
    expect((await post(JSON.stringify({ action: 'end', sid: g.sid, uid: 'path-guest-01' }), '10.1.0.3')).status).toBe(204); // sendBeacon: sarlavhasiz matn
    expect(doc('voice/anon_path-guest-01').used).toBe(45);
    expect(doc(`voice/ip_${ipKey('10.1.0.3')}_${DAY}`)).toMatchObject({ used: 45, issued: 60 });

    await h.db.doc('config/admin').set({ tgIds: [900] });
    vi.setSystemTime(Date.UTC(2026, 11, 19, 18, 59)); // Toshkentda 23:59
    const a = await start({ session: makeSession(900) }, '10.1.0.3');
    pass(180); // 00:02 — admin hisobi kaliti endi boshqa kun
    expect((await post({ action: 'end', sid: a.sid, session: makeSession(900) }, '10.1.0.3')).status).toBe(204);
    expect(doc(`voice/tg_900_adm_${DAY}`).used).toBe(180);
  });

  it("«end»: imzosiz, boshqa egasiga imzolangan yoki to'qib chiqarilgan raqam bazani o'qitmaydi", async () => {
    const g = await start({ uid: 'signed-guest-01' }, '10.1.0.4');
    expect(g.sid).toMatch(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{22}$/);
    const raw = g.sid!.split('.')[0];
    const before = { ...ops };
    for (const sid of [raw, `${raw}.AAAAAAAAAAAAAAAAAAAAAA`, V.signSid(raw, 'anon_other-guest-1'), V.signSid(SID, 'anon_signed-guest-01').replace(SID, raw.replace(/.$/, '0'))]) {
      expect((await post({ action: 'end', sid, uid: 'signed-guest-01' }, '10.1.0.4')).status).toBe(400);
    }
    expect(ops).toEqual(before);
    expect((await post({ action: 'end', sid: g.sid, uid: 'signed-guest-01', connected: false }, '10.1.0.4')).status).toBe(204);
    expect(doc('voice/anon_signed-guest-01')).toMatchObject({ used: 0, starts: 0 }); // ulanmadi: to'liq qaytdi
  });

  it("«end»: shakli noto'g'ri so'rov bazaga yetib bormaydi", async () => {
    const bad = ['{', 'null', '[]', { action: 'end' }, { action: 'end', sid: SID }, { action: 'end', sid: SID, uid: 'x' }, { action: 'end', sid: SID, session: 's1.1.9999999999.soxta' }, { action: 'end', uid: 'guest-abcdef' }, { action: 'end', uid: 'guest-abcdef', sid: 'not-a-sid' }, { action: 'end', uid: 'guest-abcdef', sid: 42 }];
    for (const body of bad) expect((await post(body, '10.2.0.1')).status, JSON.stringify(body)).toBe(400);
    expect(ops).toEqual({ reads: 0, writes: 0 });
  });

  it("«end» cheklovi: bitta chaqiruvchi 10 daqiqada 30 tadan ortiq o'tkazolmaydi; ortig'i bazani o'qimaydi", async () => {
    const codes: number[] = [];
    const sid = V.signSid(SID, 'anon_flood-guest-1');
    for (let i = 0; i < 45; i++) codes.push((await post({ action: 'end', uid: 'flood-guest-1', sid }, '10.2.0.2')).status);
    expect(codes.slice(0, 30).every((c) => c === 204)).toBe(true);
    expect(codes.slice(30).every((c) => c === 429)).toBe(true);
    expect(ops).toEqual({ reads: 30, writes: 0 });
    pass(601); // keyingi oynada yana ruxsat
    expect((await post({ action: 'end', uid: 'flood-guest-1', sid }, '10.2.0.2')).status).toBe(204);
  });

  it("ID almashtirib to'qib chiqarilgan «end» so'rovlari bazani umuman o'qitmaydi (o'qish kvotasi tugamaydi)", async () => {
    let passed = 0;
    for (let i = 0; i < 400; i++) if ((await post({ action: 'end', uid: `rotating-uid-${i}`, sid: SID }, '10.2.0.3')).status === 204) passed++;
    expect(passed).toBe(0);
    expect(ops.reads).toBe(0);
  });

  it("zal: bitta IP'dan yuzlab kirgan odam suhbatini tugatadi (sendBeacon sarlavha yubormaydi) — hech kim to'silmaydi, vaqt qaytadi", async () => {
    const sids: string[] = [];
    for (let i = 0; i < 100; i++) sids.push(granted(await V.reserveVoice((await V.identify(8000 + i, undefined))!)).sid);
    pass(30);
    for (let i = 0; i < 100; i++) expect((await post({ action: 'end', sid: V.signSid(sids[i], `tg_${8000 + i}`), session: makeSession(8000 + i), uid: `hall-browser-${i}` }, '10.2.0.4')).status).toBe(204);
    for (let i = 0; i < 100; i++) expect(doc(`voice/tg_${8000 + i}`).used).toBe(30);
    // Imzolangan hisobga IP chegarasi yo'q: shu manzildan yana 300 kishi — hammasi o'tadi
    for (let i = 100; i < 400; i++) expect((await post({ action: 'end', sid: V.signSid(SID, `tg_${8000 + i}`), session: makeSession(8000 + i) }, '10.2.0.4')).status).toBe(204);
  });

  it("Gemini token bermasa: 503 va band qilingan vaqt, boshlash, berilgan hisoblagichlar to'liq qaytadi", async () => {
    h.geminiDown = true;
    expect(await start({ uid: 'no-token-guest' }, '10.3.0.1')).toMatchObject({ status: 503, error: 'unavailable' });
    expect(doc('voice/anon_no-token-guest')).toMatchObject({ used: 0, starts: 0 });
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 0, voiceIssued: 0 });
    expect(doc(`voice/ip_${ipKey('10.3.0.1')}_${DAY}`)).toMatchObject({ used: 0, issued: 0, starts: 0 });
    h.geminiDown = false;
    expect(await start({ uid: 'no-token-guest' }, '10.3.0.1')).toMatchObject({ status: 200, seconds: 60 });
  });

  it("«start»: cheklovdan o'tmagan so'rov bazani o'qimaydi (kirgan foydalanuvchiniki ham)", async () => {
    const session = makeSession(777);
    const codes: number[] = [];
    for (let i = 0; i < 30; i++) codes.push((await start({ session }, '10.4.0.1')).status);
    expect(codes[0]).toBe(200);
    expect(codes.slice(1, 24).every((c) => c === 402)).toBe(true); // 60 soniyasi band: hisob o'qiladi va "limit" qaytadi
    expect(codes.slice(24).every((c) => c === 429)).toBe(true); // sarlavhasiz so'rovlar: bitta IP'dan 10 daqiqada 24 ta
    // Ilova sessiyani sarlavhada ham yuboradi: o'shanda hisob bo'yicha sanaladi — 10 daqiqada 12 ta
    const mine = makeSession(778);
    const viaApp: number[] = [];
    for (let i = 0; i < 16; i++) viaApp.push((await start({ session: mine }, '10.4.0.2', { 'x-davo-session': mine })).status);
    expect(viaApp).toEqual([200, ...Array(11).fill(402), ...Array(4).fill(429)]);
    const before = { ...ops };
    for (let i = 0; i < 20; i++) expect((await start({ session }, '10.4.0.1')).status).toBe(429);
    for (let i = 0; i < 20; i++) expect((await start({ session: mine }, '10.4.0.2', { 'x-davo-session': mine })).status).toBe(429);
    expect(ops).toEqual(before);
  });

  it("zal: bitta Wi-Fi'dan Mini App orqali kirgan 130 kishi 10 daqiqa ichida suhbat boshlaydi — hech kim to'silmaydi", async () => {
    for (let i = 0; i < 130; i++) {
      const session = makeSession(9000 + i);
      const r = await start({ session, uid: `hall-app-${i}` }, '10.4.0.3', { 'x-davo-session': session, 'x-davo-uid': `hall-app-${i}` });
      expect(r, String(i)).toMatchObject({ status: 200, tier: 'user', seconds: 60 });
      pass(1);
      expect((await post({ action: 'end', sid: r.sid, session }, '10.4.0.3')).status).toBe(204);
    }
    expect(doc(`daily/${DAY}`)).toMatchObject({ voiceSec: 130 * 20, voiceIssued: 130 * 60 });
  });

  it("kunlik umumiy chegara tugasa: kirgan foydalanuvchiga «band», mehmonga kirish taklifi, admin gaplashadi — egasiga xabar boradi", async () => {
    await h.db.doc(`daily/${DAY}`).set({ voiceIssued: Q.globalIssuedSec });
    await h.db.doc('config/admin').set({ tgIds: [900] });
    expect(await start({ session: makeSession(601) }, '10.6.0.1')).toMatchObject({ status: 402, error: 'busy', tier: 'user' });
    expect(await start({ uid: 'late-guest-01' }, '10.6.0.1')).toMatchObject({ status: 402, error: 'limit', tier: 'guest' });
    expect(await start({ session: makeSession(900) }, '10.6.0.1')).toMatchObject({ status: 200, seconds: Q.adminSessionMaxSec });
    expect(h.alerts).toEqual([`live-busy:${DAY}`]);
  });

  it("begona saytdagi sahifadan kelgan so'rov rad etiladi va bazaga tegmaydi", async () => {
    const foreign = { 'sec-fetch-site': 'cross-site' };
    expect((await start({ uid: 'cross-site-guest' }, '10.5.0.1', foreign)).status).toBe(400);
    expect((await post({ action: 'end', uid: 'cross-site-guest', sid: SID }, '10.5.0.1', foreign)).status).toBe(400);
    expect(ops).toEqual({ reads: 0, writes: 0 });
    expect((await start({ uid: 'cross-site-guest' }, '10.5.0.1', { 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });
});
