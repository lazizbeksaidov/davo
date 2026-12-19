// Nutq: ElevenLabs ishlamasa nutqni Gemini taniydi; to'lovli xizmat pul yoki kalit sababli rad etsa adminlarga xabar boradi.
// Tarmoq o'rnida soxta fetch, Telegram va baza o'rnida xotiradagi nusxalar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sent: [] as { id: number; text: string }[], hits: new Map<string, number>(), dbDown: false }));
vi.mock('../src/server/store.js', () => ({
  incrementWindow: async (key: string) => {
    if (h.dbDown) return null;
    h.hits.set(key, (h.hits.get(key) || 0) + 1);
    return h.hits.get(key)!;
  },
}));
vi.mock('../src/server/billing.js', () => ({ adminIds: async () => [900, 901] }));
vi.mock('../src/server/telegram.js', () => ({ tg: async (_m: string, body: { chat_id: number; text: string }) => (h.sent.push({ id: body.chat_id, text: body.text }), { ok: true }) }));

const S = await import('../src/server/speech');
const H = await import('../src/server/provider-health');

type Reply = { status: number; json?: unknown; text?: string; fail?: string };
let eleven: Reply[] = [];
let gemini: Reply[] = [];
const calls: { host: string; model?: string; body?: any }[] = [];
const respond = (r: Reply) => {
  if (r.fail) throw new Error(r.fail);
  return new Response(r.json !== undefined ? JSON.stringify(r.json) : (r.text ?? ''), { status: r.status });
};
const said = (text: string): Reply => ({ status: 200, json: { candidates: [{ content: { parts: [{ text }] } }] } });
const AUDIO = new Uint8Array([1, 2, 3, 4, 5]);

beforeEach(() => {
  eleven = [];
  gemini = [];
  calls.length = 0;
  h.sent.length = 0;
  h.hits.clear();
  h.dbDown = false;
  H.resetAlerts();
  process.env.ELEVENLABS_API_KEY = 'el-tts';
  process.env.ELEVENLABS_STT_KEY = 'el-stt';
  process.env.GEMINI_API_KEY = 'gm';
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    const u = String(url);
    if (u.includes('elevenlabs.io')) {
      calls.push({ host: 'eleven' });
      return respond(eleven.shift() ?? { status: 500, text: 'no more' });
    }
    const model = /models\/([^:]+):/.exec(u)?.[1];
    calls.push({ host: 'gemini', model, body: JSON.parse(init.body) });
    return respond(gemini.shift() ?? { status: 500, text: 'no more' });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('nutqni tanish', () => {
  it('ElevenLabs ishlasa — shu javob, Gemini chaqirilmaydi', async () => {
    eleven = [{ status: 200, json: { text: '  Assalomu alaykum ' } }];
    expect(await S.transcribe(AUDIO, 'audio/ogg')).toEqual({ text: 'Assalomu alaykum' });
    expect(calls.map((c) => c.host)).toEqual(['eleven']);
    expect(h.sent).toHaveLength(0);
  });

  it('ElevenLabs krediti tugagan: nutqni Gemini taniydi, adminlarga bir marta xabar boradi', async () => {
    eleven = [{ status: 401, text: '{"detail":{"status":"quota_exceeded"}}' }];
    gemini = [said('Oyligimni berishmayapti')];
    expect(await S.transcribe(AUDIO, 'audio/webm;codecs=opus', 'uz')).toEqual({ text: 'Oyligimni berishmayapti' });
    expect(calls.map((c) => c.host)).toEqual(['eleven', 'gemini']); // 4xx qayta urinilmaydi — darhol zaxiraga
    const part = calls[1].body.contents[0].parts[1].inlineData;
    expect(part).toEqual({ mimeType: 'audio/webm', data: Buffer.from(AUDIO).toString('base64') }); // kodek qo'shimchasi olib tashlangan
    expect(calls[1].body.contents[0].parts[0].text).toContain("o'zbek");
    expect(h.sent.map((m) => m.id)).toEqual([900, 901]);
    expect(h.sent[0].text).toContain('ElevenLabs (nutqni tanish) xato beryapti</b> (401)');
    expect(h.sent[0].text).toContain('Gemini orqali tanib turibdi');
    // Ikkinchi xato shu yarim soat ichida — yangi xabar yo'q
    eleven = [{ status: 401, text: 'quota' }];
    gemini = [said('Yana')];
    await S.transcribe(AUDIO, 'audio/ogg');
    expect(h.sent).toHaveLength(2);
  });

  it('ElevenLabs vaqtincha xato bersa bir marta qayta uriniladi, keyin zaxira; tilga mos ko‘rsatma', async () => {
    eleven = [{ status: 503, text: 'busy' }, { status: 503, text: 'busy' }];
    gemini = [{ status: 503, text: 'overloaded' }, said('Привет')];
    expect(await S.transcribe(AUDIO, 'audio/ogg', 'ru')).toEqual({ text: 'Привет' });
    expect(calls.map((c) => c.host + (c.model ? ':' + c.model : ''))).toEqual(['eleven', 'eleven', 'gemini:gemini-3.1-flash-lite', 'gemini:gemini-3.5-flash']);
    expect(calls[3].body.contents[0].parts[0].text).toContain('русский');
    expect(h.sent).toHaveLength(0); // vaqtinchalik xatolar haqida egasi bezovta qilinmaydi
  });

  it('ikkalasi ham ishlamasa — xato kodi qaytadi, istisno tashlanmaydi', async () => {
    eleven = [{ status: 402, text: 'payment required' }];
    gemini = [{ status: 403, text: 'billing disabled' }];
    expect(await S.transcribe(AUDIO, 'audio/ogg')).toEqual({ error: 'upstream_402' });
    expect(h.sent.map((m) => m.text.split('\n')[0])).toEqual(expect.arrayContaining([expect.stringContaining('ElevenLabs (nutqni tanish)'), expect.stringContaining('Gemini xato beryapti')]));
  });

  it('ElevenLabs kaliti umuman bo‘lmasa ham Gemini bilan ishlaydi', async () => {
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_STT_KEY;
    gemini = [said('Salom')];
    expect(await S.transcribe(AUDIO, '')).toEqual({ text: 'Salom' });
    delete process.env.GEMINI_API_KEY;
    expect(await S.transcribe(AUDIO, '')).toEqual({ error: 'not_configured' });
  });
});

describe('ovoz chiqarish', () => {
  it('kredit tugasa null qaytadi (javob matn bilan ko‘rsatiladi) va adminlarga xabar boradi', async () => {
    eleven = [{ status: 401, text: 'quota_exceeded' }];
    expect(await S.synthesize('Salom')).toBeNull();
    expect(h.sent[0].text).toContain('ElevenLabs (ovoz chiqarish) xato beryapti</b> (401)');
    eleven = [{ status: 200, text: 'audio-bytes' }];
    expect((await S.synthesize('Salom'))?.status).toBe(200);
  });
});

describe('egasiga ogohlantirish', () => {
  it('faqat pul, chegara yoki kalit xatolarida; teglar zararsizlantiriladi', async () => {
    for (const s of [500, 502, 503, 400, 404, 0]) await H.reportFailure('gemini', s, 'x');
    expect(h.sent).toHaveLength(0);
    await H.reportFailure('gemini', 429, 'You exceeded your <b>current</b> quota');
    expect(h.sent).toHaveLength(2);
    expect(h.sent[0].text).toContain('&lt;b&gt;current');
    expect(h.sent[0].text).toContain('aistudio.google.com/billing');
  });

  it('har xizmat alohida, 30 daqiqada bir marta; baza ishlamasa ham takrorlanmaydi', async () => {
    const t0 = 1_800_000_000_000;
    await H.reportFailure('gemini', 403, 'a', t0);
    await H.reportFailure('gemini', 403, 'a', t0 + 60_000);
    await H.reportFailure('elevenlabs_tts', 401, 'b', t0 + 60_000);
    expect(h.sent).toHaveLength(4); // 2 admin × 2 xizmat
    await H.reportFailure('gemini', 403, 'a', t0 + 31 * 60_000);
    expect(h.sent).toHaveLength(6);
    h.dbDown = true;
    await H.reportFailure('elevenlabs_stt', 401, 'c', t0);
    await H.reportFailure('elevenlabs_stt', 401, 'c', t0 + 1000);
    expect(h.sent).toHaveLength(8);
  });
});
