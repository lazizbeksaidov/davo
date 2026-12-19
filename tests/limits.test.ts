// Kunlik umumiy chegaralar va to'lovli xizmat manzillari: avval tekshiruv, keyin hisob; yaroqsiz so'rov hech kimning chegarasini yemaydi;
// baza javob bermasa ham chegara «cheksiz» bo'lmaydi; obunachi va admin to'xtatilmaydi; katta hujjat va uzun javob pulga aylanmaydi.
// Baza o'rnida xotiradagi hisoblagich, tarmoq o'rnida soxta fetch (haqiqiy xizmatlarga so'rov ketmaydi).
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetName } from '../src/server/ratelimit';

const h = vi.hoisted(() => ({
  hits: new Map<string, number>(),
  down: false,
  /** Umumiy hisoblagichga murojaatlar soni (har biri — bazaga bitta yozuv) */
  touches: 0,
  events: [] as string[],
  alerts: [] as string[],
  accounts: new Map<number, { plan?: string; proUntil?: number }>(),
  admins: [] as number[],
  reports: [] as unknown[][],
  guides: 0,
  /** Hisobdagi «oxirgi faollik» yozuvlari (touchAccount): har biri — bazaga bitta yozuv */
  accountTouches: 0,
}));
vi.mock('../src/server/store.js', async (orig) => ({
  ...(await orig<typeof import('../src/server/store')>()),
  incrementWindow: async (key: string, _windowSec: number, by = 1) => {
    if (h.down) return null;
    h.touches++;
    h.hits.set(key, (h.hits.get(key) || 0) + by);
    return h.hits.get(key)!;
  },
  recordEvent: async (type: string, opts: { detail?: string; uid?: string } = {}) => void h.events.push([type, opts.detail ?? opts.uid].filter(Boolean).join(':')),
  touchAccount: async () => void h.accountTouches++,
  setAccountRole: async () => {},
  alertAdmins: async (key: string) => void h.alerts.push(key),
}));
vi.mock('../src/server/billing.js', async (orig) => ({ ...(await orig<typeof import('../src/server/billing')>()), getAccount: async (id: number) => h.accounts.get(id), adminIds: async () => h.admins }));
vi.mock('../src/server/telegram.js', async (orig) => ({ ...(await orig<typeof import('../src/server/telegram')>()), tg: async () => ({ ok: true }) }));
vi.mock('../src/server/provider-health.js', () => ({ reportFailure: async (...a: unknown[]) => void h.reports.push(a) }));
vi.mock('../src/server/guide.js', () => ({ researchGuide: async () => (h.guides++, { summary: 'Xulosa', steps: [{ title: 'Qadam', detail: 'Tafsilot' }], documents: [], basis: [], sources: [] }) }));

process.env.TELEGRAM_BOT_TOKEN = '1:test-token';
const R = await import('../src/server/ratelimit');
const A = await import('../src/server/analyze');
const { answer, cleanTurns } = await import('../src/server/answer');
const { provider } = await import('../src/server/llm');
const { makeSession } = await import('../src/server/telegram');
const api = { agent: await import('../api/agent'), tts: await import('../api/tts'), stt: await import('../api/stt'), analyze: await import('../api/analyze'), guide: await import('../api/guide'), event: await import('../api/event'), sendDoc: await import('../api/send-doc') };

const T0 = Date.UTC(2026, 11, 19, 6); // 19.12.2026, Toshkentda 11:00
const DAY = '2026-12-19';
const spent = (name: string) => h.hits.get(`budget:${name}:${DAY}`) ?? 0;
const fill = (name: BudgetName) => h.hits.set(`budget:${name}:${DAY}`, R.DAILY_BUDGET[name]);
const charged = () => [...h.hits.keys()].filter((k) => k.startsWith('budget:'));

// ---------- soxta tarmoq ----------
type Reply = () => Response;
const said = (text: string): Reply => () => Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });
const called = (name: string, args: unknown): Reply => () => Response.json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] } }] });
const refused = (status: number): Reply => () => new Response('{"error":"quota"}', { status });
const net = { gemini: [] as any[], tts: 0, stt: 0, openai: [] as any[], queue: [] as Reply[], rest: said('Javob') };
const paidCalls = () => net.gemini.length + net.tts + net.stt + net.openai.length + h.guides;

let ip = '';
let n = 0;
const req = (path: string, o: { body?: unknown; raw?: BodyInit; ip?: string; uid?: string | null; tg?: number; type?: string; site?: string } = {}) => {
  const headers: Record<string, string> = { 'x-forwarded-for': o.ip ?? ip, 'content-type': o.type ?? 'application/json' };
  if (o.uid !== null) headers['x-davo-uid'] = o.uid ?? 'browser-aaaa-0001';
  if (o.tg) headers['x-davo-session'] = makeSession(o.tg);
  if (o.site) headers['sec-fetch-site'] = o.site;
  return new Request(`https://example.test${path}`, { method: 'POST', headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
};
const ask = (text: string, lang = 'uz') => ({ messages: [{ role: 'user', text }], lang });
const QUESTION = ask('Qo‘shnim devorimni buzib qo‘ydi, nima qilay?');
const GUIDE = { question: 'Ishdan asossiz bo‘shatishdi, nima qilaman?', lang: 'uz' };
const audio = (bytes: number, mp4 = false) => {
  const b = new Uint8Array(bytes);
  if (mp4) b.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]); // ....ftyp
  return b;
};
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(300).fill(1)]);
const ANALYSIS = said('{"is_document":true,"doc_type":"Ijara shartnomasi","summary":"Uy ijarasi haqida shartnoma.","facts":[],"risks":[],"missing":[],"advice":[]}');
/** To'g'ri so'rovlar: har biri bitta to'lovli chaqiruvga olib boradi */
const valid: Record<string, () => Promise<Response>> = {
  agent: () => api.agent.POST(req('/api/agent', { body: QUESTION })),
  tts: () => api.tts.POST(req('/api/tts', { body: { text: 'Salom, bu sinov.', lang: 'uz' } })),
  stt: () => api.stt.POST(req('/api/stt?lang=uz', { raw: audio(5000), type: 'audio/webm' })),
  guide: () => api.guide.POST(req('/api/guide', { body: GUIDE })),
  analyze: () => (net.queue.push(ANALYSIS), api.analyze.POST(req('/api/analyze?lang=uz', { raw: png(), type: 'image/png' }))),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  Object.assign(h, { down: false, touches: 0, guides: 0, admins: [], accountTouches: 0 });
  h.hits.clear();
  h.accounts.clear();
  h.events.length = h.alerts.length = h.reports.length = 0;
  Object.assign(net, { tts: 0, stt: 0, rest: said('Javob') });
  net.gemini.length = net.openai.length = net.queue.length = 0;
  R.resetLimits();
  api.event.resetVisits();
  ip = `10.7.${Math.floor(n / 200)}.${(n++ % 200) + 1}`;
  Object.assign(process.env, { GEMINI_API_KEY: 'test-gemini', ELEVENLABS_API_KEY: 'test-eleven' });
  for (const k of ['OPENAI_API_KEY', 'LLM_PROVIDER', 'ADMIN_TG_ID', 'ELEVENLABS_STT_KEY', 'GEMINI_MODEL', 'GEMINI_ANALYZE_MODEL']) delete process.env[k];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) return net.gemini.push(JSON.parse(init.body)), (net.queue.shift() ?? net.rest)();
    if (u.includes('/v1/text-to-speech/')) return net.tts++, new Response('mp3-bytes');
    if (u.includes('/v1/speech-to-text')) return net.stt++, Response.json({ text: 'salom' });
    if (u.includes('api.openai.com')) return net.openai.push(JSON.parse(init.body)), refused(429)();
    throw new Error(`kutilmagan so'rov: ${u}`);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('kunlik umumiy chegara (withinBudget)', () => {
  it("miqdor bo'yicha sanaydi; tugagach bazaga yozmaydi va egasiga bir marta xabar beradi; ertasi kuni qayta ochiladi", async () => {
    h.hits.set(`budget:ttsChars:${DAY}`, 119_400);
    expect(await R.withinBudget('ttsChars', 600, T0)).toBe(true);
    expect(await R.withinBudget('ttsChars', 1, T0)).toBe(false);
    const writes = h.touches;
    for (let i = 0; i < 20; i++) expect(await R.withinBudget('ttsChars', 300, T0)).toBe(false);
    expect(h.touches).toBe(writes); // rad etilgan so'rovlar kunlik yozuv kvotasini yemaydi
    expect(h.alerts).toEqual([`budget:ttsChars:${DAY}`]);
    expect(await R.withinBudget('speaker', 1, T0)).toBe(true); // boshqa chegaralarga ta'sir qilmaydi
    expect(await R.withinBudget('ttsChars', 0, T0)).toBe(true); // sarf yo'q — hisob ham yo'q
    expect(await R.withinBudget('ttsChars', 600, T0 + 86_400_000)).toBe(true);
    expect(R.DAILY_BUDGET).toMatchObject({ agent: 3000, guide: 400, tts: 600, stt: 800, analyze: 300, ttsChars: 120_000, speaker: 300 });
  });

  it("baza javob bermasa shu server o'zi sanaydi: chorak chegaragacha, hech qachon «cheksiz» emas", async () => {
    h.down = true;
    for (let i = 0; i < 100; i++) expect(await R.withinBudget('guide', 1, T0)).toBe(true);
    expect(await R.withinBudget('guide', 1, T0)).toBe(false);
    expect(await R.withinBudget('ttsChars', 30_000, T0)).toBe(true);
    expect(await R.withinBudget('ttsChars', 1, T0)).toBe(false);
    expect(h.alerts.sort()).toEqual([`budget:guide:${DAY}`, `budget:ttsChars:${DAY}`]);
  });

  it("baza yo'qolsa hisob oxirgi ma'lum umumiy qiymatdan davom etadi", async () => {
    h.hits.set(`budget:guide:${DAY}`, 394);
    expect(await R.withinBudget('guide', 1, T0)).toBe(true); // 395 — bazadan
    h.down = true;
    for (let i = 0; i < 5; i++) expect(await R.withinBudget('guide', 1, T0)).toBe(true); // 400 gacha — xotirada
    expect(await R.withinBudget('guide', 1, T0)).toBe(false);
  });
});

describe("to'lovli chaqiruv oldidan (spend)", () => {
  it("kirmaganlar: bitta manzil kunlik chegaraning chorak qismidan oshmaydi; kirganlar (zaldagi Mini App) bunga kirmaydi", async () => {
    const from = (uid: string, tg?: number) => R.spend(req('/api/guide', { uid, tg }), { guide: 1 });
    for (let i = 0; i < 100; i++) expect(await from(`browser-${1000 + i}`)).toBe('ok'); // ID almashtirish yordam bermaydi
    const writes = h.touches;
    expect(await from('browser-9999')).toBe('address');
    expect(h.touches).toBe(writes);
    expect(await R.spend(req('/api/guide', { ip: '10.99.0.1' }), { guide: 1 })).toBe('ok'); // boshqa manzil o'z hisobida
    for (let i = 0; i < 150; i++) expect(await from('browser-aaaa-0001', 7000 + i)).toBe('ok'); // shu manzildan kirgan 150 kishi
    expect(spent('guide')).toBe(251);
  });

  it("chegara tugagach: oddiy foydalanuvchi bazaga yozilmasdan to'xtatiladi; obunachi va admin o'tadi va sanaladi", async () => {
    fill('agent');
    h.accounts.set(11, { plan: 'pro', proUntil: T0 + 86_400_000 });
    h.accounts.set(12, { plan: 'pro', proUntil: T0 - 1000 }); // obunasi tugagan
    h.admins = [13];
    process.env.ADMIN_TG_ID = '14';
    expect(await R.spend(req('/api/agent'), { agent: 1 })).toBe('daily');
    expect(h.alerts).toEqual([`budget:agent:${DAY}`]);
    const writes = h.touches;
    expect(await R.spend(req('/api/agent'), { agent: 1 })).toBe('daily');
    expect(await R.spend(req('/api/agent', { tg: 12 }), { agent: 1 })).toBe('daily');
    expect(await R.spend(req('/api/agent', { tg: 99 }), { agent: 1 })).toBe('daily');
    expect(h.touches).toBe(writes);
    for (const tg of [11, 13, 14]) expect(await R.spend(req('/api/agent', { tg }), { agent: 1 })).toBe('ok');
    expect(spent('agent')).toBe(R.DAILY_BUDGET.agent + 1 + 3);
    h.down = true; // baza ham to'xtadi: muhitdagi admin bazasiz taniladi
    R.resetLimits();
    for (let i = 0; i < 800; i++) await R.withinBudget('agent', 1, T0);
    expect(await R.spend(req('/api/agent', { tg: 14 }), { agent: 1 })).toBe('ok');
    expect(await R.spend(req('/api/agent', { tg: 99 }), { agent: 1 })).toBe('daily');
  });

  it("kirgan foydalanuvchi hisobi bo'yicha sanaladi: brauzer ID'sini almashtirish yordam bermaydi, manzil chegarasi esa unga qo'llanmaydi", async () => {
    const limits = [{ name: 't-10m', max: 2, windowSec: 600 }, { name: 't-day', max: 4, windowSec: 86_400 }];
    const hit = (uid: string, tg?: number) => R.allowUser(req('/x', { uid, tg }), limits, T0);
    expect([await hit('browser-0001', 50), await hit('browser-0002', 50), await hit('browser-0003', 50)]).toEqual([true, true, false]);
    for (let i = 0; i < 60; i++) expect(await hit('browser-0001', 100 + i)).toBe(true); // bitta Wi-Fi'dagi 60 kishi bir-birini to'smaydi
    const anon = [];
    for (let i = 0; i < 22; i++) anon.push(await hit(`browser-${2000 + i}`));
    expect(anon.filter(Boolean)).toHaveLength(20); // kirmaganlar uchun manzil chegarasi (10 baravar) joyida
    // Bazada faqat kunlik oyna sanaladi (server almashsa ham kunlik hisob saqlanadi); 10 daqiqalik oyna — xotirada
    expect([...h.hits.keys()].every((k) => k.startsWith('t-day:'))).toBe(true);
    expect(h.hits.get(`t-day:tg_50:${Math.floor(T0 / 86_400_000)}`)).toBe(2);
    // Server almashdi (xotira bo'sh): 10 daqiqalik oyna noldan, kunlik hisob esa bazadan davom etadi
    R.resetLimits();
    expect([await hit('browser-0001', 50), await hit('browser-0001', 50), await hit('browser-0001', 50)]).toEqual([true, true, false]);
  });
});

describe("manzillar: avval tekshiruv, keyin hisob", () => {
  it("boshqa saytdan kelgan brauzer so'rovi (Sec-Fetch-Site: cross-site) rad etiladi va hech narsa sanalmaydi", async () => {
    const site = 'cross-site';
    const out = await Promise.all([
      api.agent.POST(req('/api/agent', { body: QUESTION, site })),
      api.tts.POST(req('/api/tts', { body: { text: 'Salom' }, site })),
      api.stt.POST(req('/api/stt', { raw: audio(5000), type: 'audio/webm', site })),
      api.guide.POST(req('/api/guide', { body: GUIDE, site })),
      api.analyze.POST(req('/api/analyze', { raw: png(), type: 'image/png', site })),
      api.event.POST(req('/api/event', { body: { uid: 'browser-aaaa-0001', type: 'visit' }, site })),
    ]);
    expect(out.map((r) => r.status)).toEqual([400, 400, 400, 400, 400, 400]);
    expect([h.touches, paidCalls(), h.events.length]).toEqual([0, 0, 0]);
    expect((await api.agent.POST(req('/api/agent', { body: QUESTION, site: 'same-origin' }))).status).toBe(200);
  });

  it("yaroqsiz so'rovlar kunlik umumiy chegarani yemaydi va to'lovli xizmatga bormaydi", async () => {
    const junk: [Promise<Response>, number][] = [
      [api.agent.POST(req('/api/agent', { raw: 'x' })), 400],
      [api.agent.POST(req('/api/agent', { body: [] })), 400],
      [api.agent.POST(req('/api/agent', { body: { messages: [{ role: 'assistant', text: 'salom' }] } })), 400],
      [api.guide.POST(req('/api/guide', { raw: '{' })), 400],
      [api.guide.POST(req('/api/guide', { body: { question: 'nima' } })), 400],
      [api.tts.POST(req('/api/tts', { body: { text: '' } })), 400],
      [api.tts.POST(req('/api/tts', { body: { text: 'a'.repeat(6001) } })), 400],
      [api.stt.POST(req('/api/stt', { raw: audio(100), type: 'audio/webm' })), 400],
      [api.stt.POST(req('/api/stt', { raw: audio(701 * 1024), type: 'audio/webm' })), 400],
      [api.stt.POST(req('/api/stt', { raw: audio(901 * 1024, true), type: 'audio/mp4' })), 400],
      [api.analyze.POST(req('/api/analyze', { raw: new Uint8Array(500), type: 'application/pdf' })), 415],
      [api.analyze.POST(req('/api/analyze', { raw: 'qisqa matn', type: 'text/plain' })), 400],
    ];
    for (const [res, status] of junk) expect((await res).status).toBe(status);
    expect(charged()).toEqual([]);
    expect(paidCalls()).toBe(0);
  });

  it("to'g'ri so'rov tekshiruvdan keyin sanaladi: ovoz — belgilar soni bo'yicha ham; iPhone yozuvi (MP4) 900 KB gacha", async () => {
    for (const k of Object.keys(valid)) expect([k, (await valid[k]()).status]).toEqual([k, 200]);
    expect((await api.tts.POST(req('/api/tts', { body: { text: 'b'.repeat(600) } }))).status).toBe(200);
    expect((await api.stt.POST(req('/api/stt', { raw: audio(880 * 1024, true), type: 'audio/mp4' }))).status).toBe(200);
    expect(Object.fromEntries(['agent', 'tts', 'ttsChars', 'stt', 'guide', 'analyze'].map((k) => [k, spent(k)]))).toEqual({ agent: 1, tts: 2, ttsChars: 16 + 600, stt: 2, guide: 1, analyze: 1 });
    expect([net.gemini.length, net.tts, net.stt, h.guides]).toEqual([2, 2, 2, 1]);
  });

  it("uzun ovozli javob rad etilmaydi: 600 belgigacha gap oxirida kesiladi va haq kesilgan uzunlik bo'yicha olinadi", async () => {
    const long = Array.from({ length: 20 }, (_, i) => `Bu ${i + 1}-gap, unda bir oz tushuntirish bor.`).join(' ');
    expect(long.length).toBeGreaterThan(600);
    const cut = api.tts.speakable(long);
    expect(cut.length).toBeLessThanOrEqual(600);
    expect(cut.endsWith('.')).toBe(true);
    expect(long.startsWith(cut)).toBe(true);
    expect((await api.tts.POST(req('/api/tts', { body: { text: long } }))).status).toBe(200);
    expect(spent('ttsChars')).toBe(cut.length);
    expect(api.tts.speakable('a'.repeat(700))).toHaveLength(600); // gap oxiri yo'q — qattiq kesiladi
    // Ro'yxat raqami («3.») gap oxiri emas: o'qiladigan matn «… 3.» bilan tugamaydi
    const steps = `${'Avval hujjatlarni yigʻing va nusxa oling. '.repeat(13)}1. Ariza yozing. 2. Sudga topshiring. 3. ${'Natijani kuting va javobni saqlab qoʻying. '.repeat(3)}`;
    const head = api.tts.speakable(steps);
    expect(head.length).toBeGreaterThan(540);
    expect(head.endsWith('2. Sudga topshiring.')).toBe(true);
    expect(api.tts.speakable(`${'Jarima miqdori oshadi. '.repeat(25)}Jami 500. ${'Yana gap. '.repeat(20)}`)).toMatch(/\.$/);
  });

  it("mehmonlar (tizimga kirmaganlar) jami kunlik chegaraning 60 foizidan oshmaydi: qolgani kirgan foydalanuvchilarga", async () => {
    h.hits.set(`budget-guest:guide:${DAY}`, Math.ceil(R.DAILY_BUDGET.guide * R.POOL_SHARE.guest));
    const g = await valid.guide();
    expect(g.status).toBe(429);
    expect(await g.json()).toMatchObject({ error: 'address', message: expect.stringMatching(/Telegram/) });
    expect((await api.guide.POST(req('/api/guide', { body: GUIDE, tg: 77 }))).status).toBe(200); // Mini App foydalanuvchisi
    expect(spent('guide')).toBe(1);
  });

  it("«Amaki» ovozi tokenlari: obunasizlar 300 dan 200 tasini oladi, obunachiga joy qoladi; admin hech qachon to'xtamaydi", async () => {
    for (let i = 0; i < 200; i++) expect(await R.withinBudgetAs('speaker', 'free', 1, T0)).toBe(true);
    expect(await R.withinBudgetAs('speaker', 'free', 1, T0)).toBe(false);
    for (let i = 0; i < 100; i++) expect(await R.withinBudgetAs('speaker', 'pro', 1, T0)).toBe(true);
    expect(await R.withinBudgetAs('speaker', 'pro', 1, T0)).toBe(false);
    expect(await R.withinBudgetAs('speaker', 'admin', 1, T0)).toBe(true);
    expect(spent('speaker')).toBe(302); // admin ham sanaladi
  });

  it("javoblar chegarasi tugasa sayt 429 emas, pulsiz zaxira javob qaytaradi; obunachiga model javob beradi", async () => {
    fill('agent');
    const body = async (r: Promise<Response>): Promise<Record<string, unknown>> => ({ status: (await r).status, ...((await (await r).json()) as Record<string, unknown>) });
    const tool = await body(api.agent.POST(req('/api/agent', { body: ask('Erim aliment bermayapti, 2 ta bolam bor, oyligi 6 million') })));
    expect(tool).toMatchObject({ status: 200, source: 'fallback', actions: [{ type: 'open_calculator', id: 'aliment' }] });
    expect(tool.unavailable).toBeUndefined();
    const texts = { uz: /Bugungi javoblar chegarasi tugadi/, ru: /Лимит ответов на сегодня исчерпан/, en: /answer limit is used up/ };
    for (const [lang, text] of [['uz', 'Qo‘shnim devorimni buzdi, nima qilay?'], ['ru', 'Сосед сломал мой забор, что мне делать?'], ['en', 'My neighbour broke my fence, what can I do?']] as const)
      expect(await body(api.agent.POST(req('/api/agent', { body: ask(text, lang) })))).toMatchObject({ status: 200, source: 'fallback', unavailable: true, actions: [], lang, reply: expect.stringMatching(texts[lang]) });
    expect(net.gemini).toHaveLength(0);
    h.accounts.set(11, { plan: 'pro', proUntil: T0 + 86_400_000 });
    expect(await body(api.agent.POST(req('/api/agent', { body: QUESTION, tg: 11 })))).toMatchObject({ status: 200, source: 'llm', reply: 'Javob' });
  });

  it("boshqa xizmatlarda chegara tugasa — halol javob: «ertaga», «bir necha daqiqadan keyin» emas; admin to'xtatilmaydi", async () => {
    for (const k of ['guide', 'ttsChars', 'stt', 'analyze'] as const) fill(k);
    h.admins = [13];
    for (const k of ['guide', 'tts', 'stt', 'analyze']) {
      const res = await valid[k]();
      expect([k, res.status, Number(res.headers.get('retry-after'))]).toEqual([k, 429, 13 * 3600]); // Toshkent yarim tunigacha
      expect(await res.json()).toEqual({ error: 'daily', message: expect.stringMatching(/Ertaga yana ishlaydi/) });
    }
    const ru = await api.guide.POST(req('/api/guide', { body: { question: 'Меня уволили без причины, что делать?', lang: 'ru' } }));
    expect(await ru.json()).toMatchObject({ error: 'daily', message: expect.stringMatching(/Завтра/) });
    expect(paidCalls()).toBe(0);
    expect((await api.guide.POST(req('/api/guide', { body: GUIDE, tg: 13 }))).status).toBe(200);
    expect((await api.tts.POST(req('/api/tts', { body: { text: 'Salom' }, tg: 13 }))).status).toBe(200);
  });

  it("limitdan oshgan so'rov bazaga hech narsa yozmaydi (na hodisa, na hisoblagich)", async () => {
    for (let i = 0; i < 25; i++) expect((await valid.agent()).status).toBe(200);
    const [writes, events] = [h.touches, h.events.length];
    for (let i = 0; i < 30; i++) expect((await valid.agent()).status).toBe(429);
    for (let i = 0; i < 13; i++) await valid.stt();
    expect((await valid.stt()).status).toBe(429);
    expect(h.touches - writes).toBe(12 * 3); // faqat qabul qilingan 12 ta nutq so'rovi: foydalanuvchi hisobi + mehmonlar ulushi + umumiy chegara
    expect(h.events.slice(events)).toEqual([]);
  });

  it("hodisalar: brauzer ID'si tanadan olinadi (sendBeacon sarlavha yubora olmaydi); bitta manzildan 10 daqiqada 60 ta yangi ID'li tashrif", async () => {
    const send = (body: unknown) => api.event.POST(req('/api/event', { body, uid: null })).then((r) => r.status);
    // Zal: Mini App orqali kirgan 300 kishi bitta manzildan hodisa yuboradi — hammasi qabul qilinadi (hisobi bo'yicha sanaladi)
    for (let i = 0; i < 300; i++) expect(await send({ uid: `browser-${3000 + i}`, type: 'tool_open', detail: 'aliment', session: makeSession(30_000 + i) })).toBe(204);
    expect(h.events.filter((e) => e === 'tool_open:aliment')).toHaveLength(300);
    for (let i = 0; i < 130; i++) await send({ uid: 'browser-3000', type: 'message_text', session: makeSession(30_000) });
    expect(h.events.filter((e) => e === 'message_text')).toHaveLength(119); // bitta hisob — 10 daqiqada 120 ta hodisa
    h.events.length = 0;
    // Kirmaganlar ID'ni almashtirib bazaning kunlik yozuv kvotasini tugata olmaydi: manzilga 10 daqiqada 150 ta
    for (let i = 0; i < 400; i++) expect(await send({ uid: `rotating-${5000 + i}`, type: 'tool_open', detail: 'aliment' })).toBe(204);
    expect(h.events).toHaveLength(150);
    h.events.length = 0;
    // Kirgan odamning tashrifi manzildagi «yangi ID» chegarasiga kirmaydi (zalda 60 tadan ko'p odam bo'lsa ham statistika to'liq)
    for (let i = 0; i < 80; i++) expect(await send({ uid: `app-visitor-${6000 + i}`, type: 'visit', session: makeSession(31_000 + i) })).toBe(204);
    expect(h.events).toHaveLength(80);
    h.events.length = 0;
    for (let i = 0; i < 70; i++) expect(await send({ uid: `visitor-${4000 + i}`, type: 'visit' })).toBe(204);
    expect(h.events).toHaveLength(60); // 61-yangi ID bazaga yozilmaydi (javob baribir 204)
    expect(await send({ uid: 'visitor-4000', type: 'visit' })).toBe(204);
    expect(h.events).toHaveLength(61); // ko'rilgan brauzer qayta kirsa — sanaladi
    vi.setSystemTime(T0 + 601_000);
    expect(await send({ uid: 'visitor-4069', type: 'visit' })).toBe(204);
    expect(h.events.at(-1)).toBe('visit:visitor-4069'); // keyingi oynada qabul qilinadi
    expect(await send({ type: 'unknown' })).toBe(400);
  });
});

describe("hodisalar kunlik yozuv kvotasini tugata olmaydi; halol foydalanuvchi va admin to'silmaydi", () => {
  const send = (body: unknown) => api.event.POST(req('/api/event', { body, uid: null })).then((r) => r.status);

  it("ko'rilgan brauzer ID'lari bilan qayta-qayta tashrif: manzilga 10 daqiqada 150 ta, kuniga 1500 ta — cheksiz emas", async () => {
    for (let i = 0; i < 10; i++) expect(await send({ uid: `repeat-${7000 + i}`, type: 'visit' })).toBe(204);
    expect(h.events).toHaveLength(10); // yangi brauzerlar
    h.events.length = 0;
    for (let round = 0; round < 40; round++) for (let i = 0; i < 10; i++) expect(await send({ uid: `repeat-${7000 + i}`, type: 'visit' })).toBe(204);
    expect(h.events).toHaveLength(150);
    // Tashriflar savol va vosita hodisalarining ulushini yemaydi: ularning hisobi alohida
    for (let i = 0; i < 5; i++) await send({ uid: `repeat-${7000 + i}`, type: 'tool_open', detail: 'aliment' });
    expect(h.events.filter((e) => e === 'tool_open:aliment')).toHaveLength(5);
    h.events.length = 0;
    // Kun davomida: har 10 daqiqada 150 tadan, jami 1500 tadan oshmaydi (avvalgi 150 ta shu kunga kiradi)
    for (let w = 1; w <= 14; w++) {
      vi.setSystemTime(T0 + w * 601_000);
      for (let k = 0; k < 20; k++) for (let i = 0; i < 10; i++) await send({ uid: `repeat-${7000 + i}`, type: 'visit' });
    }
    expect(h.events.filter((e) => e.startsWith('visit'))).toHaveLength(1350);
    // Boshqa manzildagi qaytgan mehmon bunga aloqasi yo'q
    const other = (body: unknown) => api.event.POST(req('/api/event', { body, uid: null, ip: '10.99.0.7' })).then((r) => r.status);
    h.events.length = 0;
    await other({ uid: 'elsewhere-0001', type: 'visit' });
    await other({ uid: 'elsewhere-0001', type: 'visit' });
    expect(h.events).toHaveLength(2);
  });

  it("kirgan hisob: 10 daqiqada 120 ta va kuniga 600 ta hodisa; «oxirgi faollik» daqiqada bir marta yoziladi (har hodisa ikki yozuv emas)", async () => {
    const session = makeSession(40_001);
    for (let i = 0; i < 50; i++) expect(await send({ uid: 'app-user-40001', type: 'message_text', session })).toBe(204);
    expect(h.events).toHaveLength(50);
    expect(h.accountTouches).toBe(1);
    vi.setSystemTime(T0 + 61_000);
    await send({ uid: 'app-user-40001', type: 'tool_open', detail: 'aliment', session });
    expect(h.accountTouches).toBe(2);
    for (let w = 1; w <= 8; w++) {
      vi.setSystemTime(T0 + w * 601_000);
      for (let i = 0; i < 130; i++) await send({ uid: 'app-user-40001', type: 'message_text', session });
    }
    expect(h.events).toHaveLength(600); // kunlik chegara: ortig'i jim tashlab yuboriladi (javob 204)
    expect(h.accountTouches).toBeLessThanOrEqual(2 + 8 * 11);
    // Toifa tanlovi hodisa emas — hisob yozuvi: chegara to'lgan bo'lsa ham yo'qolmaydi (javob baribir 204)
    expect(await send({ uid: 'app-user-40001', type: 'onboard', detail: 'lawyer', session })).not.toBe(400);
    // Boshqa hisob (shu manzildan) o'z hisobida
    h.events.length = 0;
    expect(await send({ uid: 'app-user-40002', type: 'message_text', session: makeSession(40_002) })).toBe(204);
    expect(h.events).toEqual(['message_text']);
  });

  it("admin (egasi) o'z limitiga urilib qolmaydi: namoyishda hujjat tahlili 10 daqiqada 4 tadan ko'p; oddiy hisob uchun chegara joyida", async () => {
    h.admins = [13];
    const check = (tg: number) => (net.queue.push(ANALYSIS), api.analyze.POST(req('/api/analyze?lang=uz', { raw: png(), type: 'image/png', tg })).then((r) => r.status));
    const admin: number[] = [];
    for (let i = 0; i < 7; i++) admin.push(await check(13));
    expect(admin).toEqual(Array(7).fill(200));
    const user: number[] = [];
    for (let i = 0; i < 6; i++) user.push(await check(14));
    expect(user).toEqual([200, 200, 200, 200, 429, 429]);
  });

  it("zal: bitta Wi-Fi'dan kirgan 130 kishi tayyor hujjatni Telegram'ga yuboradi — hech kim to'silmaydi; bitta hisob 10 daqiqada 10 ta", async () => {
    const sendDoc = (tg: number, uid: string) => {
      const session = makeSession(tg);
      return api.sendDoc.POST(new Request('https://example.test/api/send-doc', { method: 'POST', headers: { 'x-forwarded-for': ip, 'content-type': 'application/json', 'x-davo-uid': uid, 'x-davo-session': session }, body: JSON.stringify({ session, id: 'ish_haqi_talab', values: { employer: 'Namuna MChJ' } }) })).then((r) => r.status);
    };
    for (let i = 0; i < 130; i++) expect(await sendDoc(50_000 + i, `hall-doc-${i}`), String(i)).toBe(200);
    const one: number[] = [];
    for (let i = 0; i < 12; i++) one.push(await sendDoc(51_000, `changing-id-${i}`)); // brauzer ID'sini almashtirish yordam bermaydi
    expect(one).toEqual([...Array(10).fill(200), 429, 429]);
  });
});

describe('hujjat hajmi', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const page = (i: number) => `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n`;
  const tree = (pages: number, count: string) => `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${count} >>`;
  const plain = (pages: number, count = String(pages)) => enc(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n${tree(pages, count)}\nendobj\n${Array.from({ length: pages }, (_, i) => page(i)).join('')}%%EOF`);
  /** PDF 1.5+: sahifalar daraxti siqilgan obyekt oqimi ichida */
  const packed = (pages: number) => {
    const z = deflateSync(Buffer.from(`${tree(pages, String(pages))} ${Array.from({ length: pages }, () => '<</Type/Page/Parent 2 0 R>>').join(' ')}`));
    return new Uint8Array(Buffer.concat([enc(`%PDF-1.5\n9 0 obj\n<</Filter/FlateDecode/First 20/Length ${z.length}/N ${pages + 1}/Type/ObjStm>>\nstream\r\n`), z, enc('\r\nendstream\nendobj\n%%EOF')]));
  };

  it('sahifalar fayl baytlaridan sanaladi: oddiy, siqilgan va /Count havola bo‘lgan PDF', () => {
    expect(A.pdfPages(plain(3))).toBe(3);
    expect(A.pdfPages(plain(25))).toBe(25);
    expect(A.pdfPages(packed(40))).toBe(40);
    expect(A.pdfPages(plain(7, '99 0 R'))).toBe(7); // /Count boshqa obyektda: sahifa obyektlari sanaladi
    expect(A.pdfPages(enc('%PDF-1.4 buzilgan fayl'))).toBe(0);
  });

  it("PDF: 1,5 MB va 20 sahifagacha; rasm — 4 MB gacha", () => {
    expect(A.tooBig(plain(20), 'application/pdf')).toBeNull();
    expect(A.tooBig(plain(21), 'application/pdf')).toBe('pages');
    expect(A.tooBig(packed(200), 'application/pdf')).toBe('pages');
    const big = new Uint8Array(1.6 * 1024 * 1024);
    big.set(plain(2));
    expect(A.tooBig(big, 'application/pdf')).toBe('size');
    expect(A.tooBig(new Uint8Array(3 * 1024 * 1024), 'image/jpeg')).toBeNull();
    expect(A.tooBig(new Uint8Array(4 * 1024 * 1024 + 1), 'image/jpeg')).toBe('size');
  });

  it("katta PDF pullik chaqiruvdan va hisobdan oldin rad etiladi (sayt); tekshirishni unutgan chaqiruvchi ham modelga yubora olmaydi", async () => {
    const res = await api.analyze.POST(req('/api/analyze?lang=uz', { raw: plain(60), type: 'application/pdf' }));
    expect([res.status, await res.json()]).toEqual([413, { error: 'size', reason: 'pdf_pages' }]);
    expect(await A.analyzeDocument({ bytes: plain(60), mime: 'application/pdf' }, 'uz')).toBeNull(); // bot yo'li
    expect([charged(), net.gemini.length]).toEqual([[], 0]);
    net.queue.push(ANALYSIS);
    expect(await A.analyzeDocument({ bytes: plain(5), mime: 'application/pdf' }, 'uz')).toMatchObject({ docType: 'Ijara shartnomasi' });
  });
});

describe('javob (answer) va model chaqiruvi', () => {
  it("model javob bermasa va zaxira yo'l vosita ochmasa — foydalanuvchi tilidagi halol gap va `unavailable` belgisi", async () => {
    net.rest = refused(429);
    const texts = { uz: /^Hozir javob bera olmayapman\. Bir necha daqiqadan keyin qayta yozing/, ru: /^Сейчас я не могу ответить/, en: /^I cannot answer right now/ };
    for (const [lang, text] of [['uz', 'Qo‘shnim devorimni buzdi, nima qilay?'], ['ru', 'Мне два месяца не платят зарплату, что делать?'], ['en', 'My landlord does not return my deposit, what can I do?']] as const)
      expect(await answer(cleanTurns([{ role: 'user', text }]))).toEqual({ reply: expect.stringMatching(texts[lang]), actions: [], source: 'fallback', lang, unavailable: true });
    // Zaxira yo'l vosita ochgan bo'lsa — bu javob: belgi qo'yilmaydi
    const tool = await answer(cleanTurns([{ role: 'user', text: 'Qarzimni qaytarmayapti, 10 million' }]));
    expect(tool).toMatchObject({ source: 'fallback', actions: [{ type: 'open_calculator', id: 'qarz_foiz' }] });
    expect(tool.unavailable).toBeUndefined();
  });

  it("kalkulyator hisoblab bo'lgach keyingi model chaqiruvi yiqilsa, tayyor natija yo'qolmaydi", async () => {
    net.queue.push(called('open_calculator', { id: 'aliment', values: { income: '6000000', children: '2' } }));
    net.rest = refused(503);
    const out = await answer(cleanTurns([{ role: 'user', text: 'Муж не платит алименты, у нас двое детей, его зарплата 6 миллионов' }]));
    expect(out).toMatchObject({ source: 'llm', lang: 'ru', actions: [{ type: 'open_calculator', id: 'aliment' }], reply: expect.stringMatching(/2 000 000 so'm/) });
    expect(out.unavailable).toBeUndefined();
  });

  it("bitta so'rov hajmi cheklangan: 10 navbat, 1200 belgi, javobga 600 token", async () => {
    const turns = cleanTurns(Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', text: `${i} ${'x'.repeat(3000)}` })));
    expect(turns).toHaveLength(10);
    expect(turns.every((t) => t.text.length === 1200)).toBe(true);
    expect(turns.at(-1)).toMatchObject({ role: 'user', text: expect.stringMatching(/^29 /) });
    await answer(turns);
    expect(net.gemini[0].generationConfig).toMatchObject({ maxOutputTokens: 600 });
    expect(net.gemini[0].contents).toHaveLength(10);
  });

  it("Gemini kaliti bor bo'lsa — Gemini; OpenAI yo'li ham xato haqida egasiga xabar beradi", async () => {
    process.env.OPENAI_API_KEY = 'test-openai';
    expect(provider()).toBe('gemini'); // LLM_PROVIDER yo'q
    process.env.LLM_PROVIDER = 'Gemini ';
    expect(provider()).toBe('gemini'); // katta harf bilan yozilgan
    process.env.LLM_PROVIDER = 'gemeni';
    expect(provider()).toBe('gemini'); // xato yozilgan
    process.env.LLM_PROVIDER = 'openai';
    expect(provider()).toBe('openai'); // aniq tanlov
    const out = await answer(cleanTurns([{ role: 'user', text: 'Qo‘shnim devorimni buzdi, nima qilay?' }]));
    expect(out).toMatchObject({ source: 'fallback', unavailable: true });
    expect(net.openai[0]).toMatchObject({ max_completion_tokens: 600 });
    expect(h.reports).toEqual([['gemini', 429, expect.stringMatching(/^OpenAI \(gpt-4\.1-mini\): /)]]);
    delete process.env.GEMINI_API_KEY;
    process.env.LLM_PROVIDER = 'gemini';
    expect(provider()).toBe('openai'); // tanlangan xizmatning kaliti yo'q
    delete process.env.OPENAI_API_KEY;
    expect(provider()).toBe('none');
  });
});
