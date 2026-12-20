// Advokat uchun AI xulosasi (src/server/lead-summary.ts): modelga shaxsiy raqam va kontakt ketmaydi, javob ham yashiriladi va kesiladi,
// xato yoki 8 soniyalik kechikish — null (so'rov xulosasiz ketadi). Model — soxta fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUMMARY_MAX, SUMMARY_TURN_CHARS, SUMMARY_TURNS_MAX } from '../src/domain/chat';
import { fakeDb } from './helpers/fake-db';

const h = vi.hoisted(() => ({ db: null as any, healthy: true }));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => h.db,
  dbHealthy: () => h.healthy,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
}));

const { asTurns, botTurns, summarizeCase, SUMMARY_TIMEOUT_MS } = await import('../src/server/lead-summary');
const { draftLead, toCabinetLead } = await import('../src/server/leads');

const calls: { url: string; body: any }[] = [];
const reply = (text: string, status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });
let answer: (url: string) => Promise<Response>;

beforeEach(() => {
  calls.length = 0;
  h.db = fakeDb();
  h.healthy = true;
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.GEMINI_SUMMARY_MODEL = 'm1,m2';
  answer = async () => reply('Muammo: ish haqi berilmagan.\nFaktlar: 3 oy, 15 000 000 so\'m.\nIstaydi: pulini olish.');
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return answer(url);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete process.env.GEMINI_SUMMARY_MODEL;
});

const sentText = () => JSON.stringify(calls.map((c) => c.body.contents));

describe('summarizeCase', () => {
  it("modelga pasport, JShShIR, karta, telefon, @nom va pochta ketmaydi; xulosa fuqaro tilida so'raladi", async () => {
    const turns = [
      { role: 'user' as const, text: 'Pasportim AA1234567, JShShIR 12345678901234, karta 8600 1234 5678 9012. Tel +998 90 123 45 67, @nodira_k, n@mail.uz' },
      { role: 'assistant' as const, text: "Hisobladim: 15 000 000 so'm. Talabnoma tayyor." },
    ];
    const out = await summarizeCase(turns, 'Ish beruvchi 3 oy oylik bermadi, 90 123 45 67 ga qo‘ng‘iroq qiling', 'ru');
    expect(out).toBe("Muammo: ish haqi berilmagan.\nFaktlar: 3 oy, 15 000 000 so'm.\nIstaydi: pulini olish.");
    const sent = sentText();
    for (const secret of ['AA1234567', '12345678901234', '8600 1234', '+998 90', '90 123 45 67', 'nodira_k', 'n@mail.uz']) expect(sent).not.toContain(secret);
    expect(sent).toContain("15 000 000 so'm"); // summa yashirilmaydi
    expect(calls[0].body.systemInstruction.parts[0].text).toContain('rus tilida');
    expect(calls[0].url).toContain('/models/m1:generateContent');
  });

  it("modeldan kelgan javob ham yashiriladi, markdown va <> olib tashlanadi, SUMMARY_MAX gacha kesiladi", async () => {
    answer = async () => reply(`**Muammo**: <b>qarz</b>. Tel: +998 90 123 45 67, @qarzdor_x, pasport AB1234567\n\n${'x'.repeat(2000)}`);
    const out = (await summarizeCase([{ role: 'user', text: 'qarz qaytmadi' }], '', 'uz'))!;
    expect(out.startsWith('Muammo: qarz. Tel: [telefon], [kontakt], pasport [PASPORT]\n')).toBe(true);
    expect(Array.from(out)).toHaveLength(SUMMARY_MAX);
    expect(out).not.toMatch(/[<>*]/);
  });

  it("xulosa qilinadigan narsa yo'q — model chaqirilmaydi", async () => {
    expect(await summarizeCase([], '', 'uz')).toBeNull();
    expect(await summarizeCase([{ role: 'user', text: '   ' }], '  ', 'uz')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('kalit yo\'q, model xatosi, bo\'sh javob — null; 5xx da keyingi model sinab ko\'riladi', async () => {
    delete process.env.GEMINI_API_KEY;
    expect(await summarizeCase([], 'savol', 'uz')).toBeNull();
    expect(calls).toEqual([]);
    process.env.GEMINI_API_KEY = 'test-key';

    answer = async (url) => (url.includes('m1') ? new Response('busy', { status: 503 }) : reply('Ikkinchi modeldan'));
    expect(await summarizeCase([], 'savol', 'uz')).toBe('Ikkinchi modeldan');
    expect(calls.map((c) => c.url.match(/models\/(\w+)/)![1])).toEqual(['m1', 'm2']);

    calls.length = 0;
    answer = async () => new Response('bad key', { status: 403 });
    expect(await summarizeCase([], 'savol', 'uz')).toBeNull();
    expect(calls).toHaveLength(1); // kalit xato — boshqa model ham shuni aytadi

    answer = async () => reply('   ');
    expect(await summarizeCase([], 'savol', 'uz')).toBeNull();
    answer = async () => {
      throw new Error('network');
    };
    expect(await summarizeCase([], 'savol', 'uz')).toBeNull();
  });

  it('model 8 soniyada javob bermasa — null, so\'rov kutib qolmaydi', async () => {
    vi.useFakeTimers();
    answer = () => new Promise<Response>(() => {});
    let out: string | null | undefined;
    void summarizeCase([], 'savol', 'uz').then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(SUMMARY_TIMEOUT_MS - 10);
    expect(out).toBeUndefined();
    await vi.advanceTimersByTimeAsync(20);
    expect(out).toBeNull();
  });
});

describe('asTurns va botTurns', () => {
  it("yaroqsiz navbatlar tashlanadi, oxirgi 12 tasi qoladi, har biri kesiladi", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `t${i}` }));
    expect(asTurns(many).map((t) => t.text)).toEqual(many.slice(-SUMMARY_TURNS_MAX).map((t) => t.text));
    expect(asTurns([null, 5, 'x', { role: 'system', text: 'a' }, { role: 'user', text: 7 }, { role: 'user', text: '  ' }, { role: 'user', text: ' ok ' }])).toEqual([{ role: 'user', text: 'ok' }]);
    expect(asTurns({ role: 'user', text: 'a' })).toEqual([]);
    expect(asTurns([{ role: 'user', text: 'y'.repeat(5000) }])[0].text).toHaveLength(SUMMARY_TURN_CHARS);
  });

  it("botdagi suhbat botChats dan o'qiladi; muddati o'tgan, yo'q yoki baza ishlamayotgan bo'lsa — bo'sh", async () => {
    await h.db.doc('botChats/5').set({ messages: [{ role: 'user', text: 'salom' }, { role: 'assistant', text: 'yordam' }], expireAt: new Date(Date.now() + 60_000) });
    expect(await botTurns(5)).toEqual([{ role: 'user', text: 'salom' }, { role: 'assistant', text: 'yordam' }]);
    await h.db.doc('botChats/6').set({ messages: [{ role: 'user', text: 'eski' }], expireAt: new Date(Date.now() - 1) });
    expect(await botTurns(6)).toEqual([]);
    expect(await botTurns(7)).toEqual([]);
    h.healthy = false;
    expect(await botTurns(5)).toEqual([]);
    h.healthy = true;
    h.db = null;
    expect(await botTurns(5)).toEqual([]);
  });
});

describe("so'rovdagi xulosa", () => {
  const base = { tgId: 9, name: 'Ali', username: 'ali_v', lang: 'uz' as const, text: 'savol' };
  it("draftLead xulosani yana yashiradi va kesadi; xulosa bo'lmasa kalit umuman yo'q", () => {
    const lead = draftLead({ ...base, summary: `Tel +998 90 123 45 67 <b> ${'z'.repeat(1200)}` });
    expect(lead.summary!.startsWith('Tel [telefon] b ')).toBe(true);
    expect(Array.from(lead.summary!)).toHaveLength(SUMMARY_MAX);
    expect('summary' in draftLead(base)).toBe(false);
    expect('summary' in draftLead({ ...base, summary: null })).toBe(false);
    expect('summary' in draftLead({ ...base, summary: '  ' })).toBe(false);
  });

  it('kabinetdagi so\'rovda xulosa bor bo\'lsa ko\'rinadi', () => {
    const lead = draftLead({ ...base, summary: 'Qisqa xulosa' });
    expect(toCabinetLead(lead, 1).summary).toBe('Qisqa xulosa');
    expect('summary' in toCabinetLead(draftLead(base), 1)).toBe(false);
  });
});
