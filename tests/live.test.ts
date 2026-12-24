import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeGrant, computeRefund, QUOTA } from '../src/server/voice-quota';
import { buildLiveSetup } from '../src/server/live';
import { LiveSession, resetLiveStarts, type LiveHandlers } from '../src/voice/live';
import { base64ToBytes, bytesToBase64, floatToPcm16, makeDownsampler, pcm16ToFloat } from '../src/voice/pcm';
import { speak, startRecording, stopSpeaking } from '../src/voice/voice';
import { useAgent } from '../src/agent/useAgent';

// useAgent bu yerda React'siz chaqiriladi: hook'lar oddiy funksiyaga aylanadi, ekran holati shu obyektda turadi
const ui = vi.hoisted(() => ({
  state: { status: 'idle', messages: [] as { role: string; text: string }[], workspace: undefined, error: undefined as string | undefined, live: undefined as { left: number } | undefined },
  effects: [] as (() => unknown)[],
}));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useCallback: (f: unknown) => f, useRef: (current: unknown) => ({ current }), useEffect: (f: () => unknown) => void ui.effects.push(f) }));
vi.mock('../src/store', () => ({
  useStore: () => [
    ui.state,
    // Haqiqiy reducer'ning ovozga tegishli qismi: 'error' holatni "idle"ga qaytaradi
    (a: { t: string; status?: string; error?: string; left?: number | null; role?: string; text?: string }) => {
      if (a.t === 'status') ui.state.status = a.status!;
      if (a.t === 'error') Object.assign(ui.state, { error: a.error, status: 'idle' });
      if (a.t === 'live') ui.state.live = a.left == null ? undefined : { left: a.left };
      if (a.t === 'msg') ui.state.messages.push({ role: a.role!, text: a.text! });
    },
  ],
}));

const Q = { ...QUOTA, guestSec: 180, userSec: 300, proPeriodSec: 1800, sessionMaxSec: 240, minGrantSec: 15, globalDailySec: 5400 };

describe('ovoz vaqti limiti', () => {
  it('mehmon: 3 daqiqa to\'liq beriladi', () => expect(computeGrant(180, 0, 0, Q)).toEqual({ granted: 180 }));
  it('qolgan vaqtgacha beriladi', () => expect(computeGrant(180, 140, 0, Q)).toEqual({ granted: 40 }));
  it('15 soniyadan kam qolsa — limit', () => expect(computeGrant(180, 170, 0, Q)).toEqual({ granted: 0, reason: 'limit' }));
  it('bitta suhbat 4 daqiqadan oshmaydi', () => expect(computeGrant(1800, 0, 0, Q).granted).toBe(240));
  it('umumiy kunlik chegara balansni himoya qiladi', () => {
    expect(computeGrant(300, 0, 5395, Q)).toEqual({ granted: 0, reason: 'busy' });
    expect(computeGrant(300, 0, 5340, Q).granted).toBe(60);
  });
  it('ishlatilmagan vaqt qaytariladi', () => expect(computeRefund(180, 1_000_000, 1_000_000 + 42_000)).toBe(138));
  it('kamida 20 soniya hisoblanadi (darhol tugatilsa ham)', () => expect(computeRefund(180, 1_000_000, 1_000_500)).toBe(160));
  it('berilgan vaqtdan ko\'p yechilmaydi', () => expect(computeRefund(60, 0, 999_000)).toBe(0));
});

describe('audio konvertatsiya', () => {
  it('48 kHz → 16 kHz: uzunlik 3 marta qisqaradi, qoldiq keyingi bo\'lakka o\'tadi', () => {
    const down = makeDownsampler(48_000);
    const a = down(new Float32Array(128).fill(0.5));
    const b = down(new Float32Array(128).fill(0.5));
    expect(a.length + b.length).toBe(Math.floor(256 / 3));
    expect(a[0]).toBeCloseTo(0.5);
  });
  it('44.1 kHz ham ishlaydi', () => {
    const down = makeDownsampler(44_100);
    let n = 0;
    for (let i = 0; i < 100; i++) n += down(new Float32Array(441)).length;
    expect(Math.abs(n - 16_000)).toBeLessThan(5);
  });
  it('16 kHz o\'zgarmaydi', () => expect(makeDownsampler(16_000)(new Float32Array(10)).length).toBe(10));
  it('float ↔ PCM16 va base64 aylanasi', () => {
    const pcm = floatToPcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2]));
    expect(Array.from(pcm)).toEqual([0, 16383, -16384, 32767, -32768, 32767]);
    const back = new Int16Array(base64ToBytes(bytesToBase64(new Uint8Array(pcm.buffer))).buffer);
    expect(Array.from(back)).toEqual(Array.from(pcm));
    expect(pcm16ToFloat(back)[2]).toBeCloseTo(-0.5);
  });
});

describe('Live sozlamasi', () => {
  const setup = buildLiveSetup('2026-12-18');
  it('ovozli javob va ikkala transkripsiya yoqilgan', () => {
    expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup).toHaveProperty('inputAudioTranscription');
    expect(setup).toHaveProperty('outputAudioTranscription');
  });
  it('6 ta vosita, turlari Gemini formatida (katta harf)', () => {
    const decls = setup.tools[0].functionDeclarations as { name: string; parameters: { type: string } }[];
    expect(decls.map((d) => d.name)).toEqual(['open_calculator', 'draft_document', 'open_service', 'show_guide', 'check_document', 'connect_lawyer']);
    expect(decls.every((d) => d.parameters.type === 'OBJECT')).toBe(true);
  });

  it('rus tilida: ruscha tanish va ruscha javob qoidasi', () => {
    const ru = buildLiveSetup('2026-12-19', 'ru');
    expect(ru.inputAudioTranscription).toEqual({ languageCodes: ['ru-RU'] });
    expect(ru.systemInstruction.parts[0].text).toContain('FAQAT rus tilida');
  });
  it('ko\'rsatmada bugungi sana va ogohlantirish bor', () => {
    const text = setup.systemInstruction.parts[0].text;
    expect(text).toContain('2026-12-18');
    expect(text).toContain('yuridik maslahat emas');
  });
});

import { makePcmDecoder } from '../src/voice/speaker';

describe('Amaki ovozi: PCM bo\'laklari', () => {
  it('toq baytda uzilgan bo\'lak keyingisi bilan to\'g\'ri ulanadi', () => {
    const pcm = new Int16Array([1000, -2000, 3000]);
    const bytes = new Uint8Array(pcm.buffer);
    const d = makePcmDecoder();
    const a = d.decode(bytes.subarray(0, 3)); // 1 ta to'liq namuna + 1 bayt
    const b = d.decode(bytes.subarray(3)); // qolgan 3 bayt
    expect(a.length).toBe(1);
    expect(b.length).toBe(2);
    expect([...a, ...b].map((v) => Math.round(v * 0x8000))).toEqual([1000, -2000, 3000]);
  });
  it('reset qoldiq baytni tashlaydi', () => {
    const d = makePcmDecoder();
    d.decode(new Uint8Array([1, 2, 3]));
    d.reset();
    expect(d.decode(new Uint8Array([0, 0])).length).toBe(1);
  });
});

// ---------- Brauzerdagi ovoz holati: haqiqiy LiveSession, voice.ts va useAgent — soxta brauzer bilan (tarmoq va mikrofon yo'q) ----------

class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  binaryType = '';
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(public url: string) {
    env.sockets.push(this);
  }
  send = (data: string) => void this.sent.push(JSON.parse(data));
  close = () => void (this.readyState = 3);
  // Server tomoni: ulanish ochildi, xabar keldi, aloqa uzildi
  open = () => ((this.readyState = 1), this.onopen?.());
  say = (msg: unknown) => this.onmessage?.({ data: JSON.stringify(msg) });
  drop = () => ((this.readyState = 3), this.onerror?.(), this.onclose?.());
}

const reply = (status: number, body: unknown = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => new Blob(['ovoz']) }) as unknown as Response;
const grant = (sid: string, tts = false) => reply(200, { token: 'gemini-token', model: 'live-model', sid, seconds: 120, remaining: 0, tts: tts ? { token: 'amaki-token', voice: 'v', model: 'm' } : null });
const defer = <T>() => {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>((r) => (resolve = r)), resolve: (v: T) => resolve(v) };
};
const tick = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

const stream = { getTracks: () => [env.track] };
/** Soxta brauzerning holati; har testda yangidan boshlanadi */
const fresh = () => ({
  sockets: [] as FakeSocket[],
  beacons: [] as { action: string; sid: string }[],
  recorders: [] as { state: string }[],
  audio: [] as { paused: boolean }[],
  contexts: [] as { state: string; onstatechange: (() => void) | null }[],
  played: [] as { onended: (() => void) | null }[],
  resumes: 0,
  listeners: {} as Record<string, (() => void)[]>,
  track: { stop: vi.fn() },
  visibility: 'visible',
  micLevel: 128, // 128 — jimlik
  brokenWorklet: false,
  mic: (): Promise<unknown> => Promise.resolve(stream),
  /** navigator.permissions: 'granted' — mikrofon va token birga so'raladi; boshqasi — avval mikrofon */
  micPermission: 'granted',
  token: (): Promise<Response> => Promise.resolve(grant('sid-1')),
  stt: (): Promise<Response> => Promise.resolve(reply(200, { text: 'Ishdan bo\'shatishdi' })),
  ttsAudio: (): Promise<Response> => Promise.resolve(reply(200)),
});
const env = fresh();
const fire = (type: string) => env.listeners[type]?.forEach((f) => f());
const gemini = () => env.sockets.find((s) => s.url.includes('generativelanguage'))!;
const amaki = () => env.sockets.find((s) => s.url.includes('elevenlabs'))!;
const connectGemini = async () => {
  gemini().open();
  gemini().say({ setupComplete: {} });
  await tick();
};

function fakeBrowser() {
  Object.assign(env, fresh());
  class Ctx {
    state = 'running';
    currentTime = 0;
    destination = {};
    sampleRate: number;
    audioWorklet = { addModule: () => (env.brokenWorklet ? Promise.reject(new Error("AudioWorklet yo'q")) : Promise.resolve()) };
    constructor(o?: { sampleRate?: number }) {
      this.sampleRate = o?.sampleRate ?? 48_000;
      env.contexts.push(this);
    }
    resume = async () => void (env.resumes++, (this.state = 'running'));
    close = async () => void (this.state = 'closed');
    createMediaStreamSource = () => ({ connect() {} });
    onstatechange: (() => void) | null = null;
    createBuffer = (_: number, n: number, rate: number) => ({ duration: n / rate, copyToChannel() {} });
    createBufferSource = () => {
      const src = { buffer: null, connect() {}, start() {}, stop() {}, onended: null as (() => void) | null };
      env.played.push(src);
      return src;
    };
    createGain = () => ({ gain: { value: 1 }, connect: (x: unknown) => x });
    createAnalyser = () => ({ fftSize: 0, getByteTimeDomainData: (buf: Uint8Array) => buf.fill(env.micLevel) });
  }
  class Recorder {
    static isTypeSupported = () => true;
    state = 'inactive';
    mimeType = 'audio/webm';
    onstop: (() => void) | null = null;
    n = env.recorders.push(this);
    start = () => void (this.state = 'recording');
    stop = () => ((this.state = 'inactive'), this.onstop?.());
  }
  class Sound {
    paused = false;
    onpause: (() => void) | null = null;
    n = env.audio.push(this);
    play = async () => {};
    pause = () => ((this.paused = true), this.onpause?.());
  }
  const listen = (type: string, f: () => void) => void (env.listeners[type] ??= []).push(f);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('AudioContext', Ctx);
  vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; connect = (x: unknown) => x; });
  vi.stubGlobal('MediaRecorder', Recorder);
  vi.stubGlobal('Audio', Sound);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('window', { AudioContext: Ctx, addEventListener: listen, removeEventListener() {} });
  vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } }, addEventListener: listen, removeEventListener() {}, get visibilityState() { return env.visibility; } });
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: () => env.mic() },
    permissions: { query: async () => ({ state: env.micPermission }) },
    sendBeacon: (url: string, body: unknown) => (url === '/api/live' && typeof body === 'string' && env.beacons.push(JSON.parse(body)), true),
  });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = String(url).split('?')[0];
    if (path === '/api/live') return env.token();
    if (path === '/api/stt') return env.stt();
    if (path === '/api/agent') return Promise.resolve(reply(200, { reply: 'Tushunarli.', actions: [] }));
    if (path === '/api/tts') return env.ttsAudio();
    return Promise.reject(new Error(`kutilmagan so'rov: ${path} ${String(init?.method)}`));
  });
}

describe('brauzerdagi ovoz holati', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    fakeBrowser();
    resetLiveStarts(); // oldingi sinovdagi suhbatdan qolgan «kutish» bu sinovga o'tmaydi
  });
  afterEach(() => {
    stopSpeaking();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const watch = () => {
    const log: string[] = [];
    const handlers: LiveHandlers = { onStatus: (s) => void log.push(s), onUserText() {}, onModelText() {}, onTurnDone() {}, onToolCall: () => ({}), onTick() {}, onEnd: (r) => void log.push(`end:${r}`) };
    return { log, live: new LiveSession(handlers) };
  };
  const outcome = (p: Promise<void>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'xato');
  const ended = (sid: string) => expect.objectContaining({ action: 'end', sid });

  describe('LiveSession', () => {
    it("token ham, mikrofon ham kelmasidan to'xtatilsa: start() shu zahoti 'cancelled'; kech kelgan mikrofon o'chadi, band vaqt qaytariladi", async () => {
      const mic = defer<unknown>();
      const token = defer<Response>();
      env.mic = () => mic.promise;
      env.token = () => token.promise;
      const { log, live } = watch();
      const result = outcome(live.start());
      await tick(); // token so'rovi yuborildi, javobi hali yo'q
      live.stop('user');
      expect(await result).toBe('cancelled');
      expect(env.beacons).toEqual([]); // suhbat raqami hali noma'lum
      token.resolve(grant('sid-1'));
      mic.resolve(stream);
      await tick();
      expect(env.beacons).toEqual([ended('sid-1')]);
      expect(env.track.stop).toHaveBeenCalled();
      expect(env.sockets).toHaveLength(0); // Gemini'ga umuman ulanilmadi
      expect(env.contexts.every((c) => c.state === 'closed')).toBe(true);
      expect(log).toEqual(['connecting', 'end:user']);
    });
    it("so'rov yuborilmasidan to'xtatilgan boshlash serverdan vaqt band qilmaydi: token umuman so'ralmaydi", async () => {
      let asked = 0;
      env.token = () => (asked++, Promise.resolve(grant('sid-1')));
      const { live } = watch();
      const result = outcome(live.start());
      live.stop('user'); // sfera ketma-ket ikki marta bosildi
      expect(await result).toBe('cancelled');
      await tick();
      expect([asked, env.beacons.length]).toEqual([0, 0]);
    });
    it("hozirgina tugagan suhbatdan keyin: yangi boshlash «end» yetib borishini kutadi; baribir «vaqt tugadi» kelsa — bir marta qayta so'raydi", async () => {
      const first = watch();
      const a = outcome(first.live.start());
      await tick();
      await connectGemini();
      expect(await a).toBe('ok');
      first.live.stop('user');
      expect(env.beacons).toEqual([ended('sid-1')]);
      // Server «end»ni hali ishlamagan: birinchi javob — «vaqt tugadi» (402), ikkinchisi — odatdagi ruxsat
      env.sockets = [];
      const replies = [reply(402, { error: 'limit', tier: 'user', left: 0 }), grant('sid-2')];
      let asked = 0;
      env.token = () => Promise.resolve(replies[asked++]);
      const second = watch();
      const b = outcome(second.live.start());
      await tick();
      expect(asked).toBe(0); // darhol emas: «end» serverda ishlanishi uchun qisqa kutish
      await vi.advanceTimersByTimeAsync(700);
      expect(asked).toBe(1);
      await vi.advanceTimersByTimeAsync(1500);
      expect(asked).toBe(2);
      await tick();
      await connectGemini();
      expect(await b).toBe('ok'); // to'lov oynasi chiqmadi
      second.live.stop('user');
      // Haqiqatan tugagan vaqt: yaqinda «end» yuborilmagan bo'lsa qayta so'ralmaydi
      await vi.advanceTimersByTimeAsync(60_000);
      asked = 0;
      env.token = () => (asked++, Promise.resolve(reply(402, { error: 'limit', tier: 'guest', left: 0 })));
      const third = outcome(watch().live.start());
      await tick();
      expect(await third).toBe('limit');
      expect(asked).toBe(1);
    });
    it("429: «bugungi boshlashlar tugadi» (starts) va «juda tez-tez» alohida — biri ertaga, ikkinchisi bir necha daqiqadan keyin ochiladi", async () => {
      env.token = () => Promise.resolve(reply(429, { error: 'starts' }));
      expect(await outcome(watch().live.start())).toBe('daily');
      env.token = () => Promise.resolve(reply(429, { error: "Juda ko'p so'rov yuborildi." }));
      expect(await outcome(watch().live.start())).toBe('rate');
      expect(env.beacons).toEqual([]);
    });
    it("mikrofonga ruxsat hali berilmagan: avval mikrofon so'raladi — rad etilsa token so'ralmaydi, vaqt band qilinmaydi", async () => {
      env.micPermission = 'prompt';
      let asked = 0;
      env.token = () => (asked++, Promise.resolve(grant('sid-1')));
      env.mic = () => Promise.reject(new Error('NotAllowedError'));
      const { live } = watch();
      expect(await outcome(live.start())).toBe('mic');
      expect([asked, env.beacons.length]).toEqual([0, 0]);
      env.mic = () => Promise.resolve(stream); // ruxsat berildi: odatdagidek ulanadi
      const again = watch().live;
      const ok = outcome(again.start());
      await tick();
      expect(asked).toBe(1);
      again.stop('user');
      expect(await ok).toBe('cancelled');
      expect(env.beacons).toEqual([expect.objectContaining({ action: 'end', sid: 'sid-1', connected: false })]); // ulanmagan suhbat
    });
    it("ulanish chog'ida to'xtatilsa: 10 soniya kutilmaydi, ikkala kanal yopiladi, vaqt qaytariladi", async () => {
      env.token = () => Promise.resolve(grant('sid-1', true));
      const { log, live } = watch();
      const result = outcome(live.start());
      await tick();
      expect(env.sockets).toHaveLength(2); // Gemini va "Amaki" kanali
      live.stop('user');
      expect(await result).toBe('cancelled');
      expect(env.sockets.every((s) => s.readyState === 3)).toBe(true);
      expect(env.beacons).toEqual([ended('sid-1')]);
      expect(env.track.stop).toHaveBeenCalled();
      amaki().open(); // kech ochilgan kanal ham hech narsa yubormaydi
      await vi.advanceTimersByTimeAsync(60_000);
      expect(amaki().sent).toEqual([]);
      expect(log).toEqual(['connecting', 'end:user']);
      expect(live.running).toBe(false);
    });
    it("Gemini ulanmasa «Amaki» kanali ochiq qolmaydi: oldin ochilgan bo'lsa ham, keyin ochilsa ham", async () => {
      env.token = () => Promise.resolve(grant('sid-1', true));
      const first = watch();
      const a = outcome(first.live.start());
      await tick();
      amaki().open();
      expect(amaki().sent).toHaveLength(1); // ovoz sozlamasi
      gemini().drop();
      expect(await a).toBe('unavailable');
      expect(amaki().readyState).toBe(3);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(amaki().sent).toHaveLength(1); // keep_alive ketmaydi
      expect(first.log).toEqual(['connecting']); // start() xatosi yetarli: ikkinchi xabar chiqarilmaydi
      expect(env.beacons).toEqual([ended('sid-1')]);

      env.sockets = [];
      env.token = () => Promise.resolve(grant('sid-2', true));
      const b = outcome(watch().live.start());
      await tick();
      gemini().drop();
      expect(await b).toBe('unavailable');
      amaki().open();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(amaki().sent).toEqual([]);
    });
    it("mikrofon zanjiri ulangandan keyin ishlamasa: hamma narsa yopiladi va vaqt qaytariladi", async () => {
      env.brokenWorklet = true;
      const { log, live } = watch();
      const result = outcome(live.start());
      await tick();
      gemini().open();
      expect(gemini().sent[0]).toHaveProperty('setup');
      gemini().say({ setupComplete: {} });
      expect(await result).toBe('unavailable');
      expect(gemini().readyState).toBe(3);
      expect(env.track.stop).toHaveBeenCalled();
      expect(env.beacons).toEqual([ended('sid-1')]);
      expect(log).toEqual(['connecting']);
    });
    it("odatdagi suhbat: ulanadi, to'xtatilganda «end» bir marta ketadi; aloqa uzilsa — xato bilan tugaydi", async () => {
      const { log, live } = watch();
      const result = outcome(live.start());
      await tick();
      await connectGemini();
      expect(await result).toBe('ok');
      expect([live.running, log.at(-1)]).toEqual([true, 'listening']);
      live.stop('user');
      live.stop('user');
      expect(env.beacons).toEqual([ended('sid-1')]);
      expect([live.running, log.at(-1)]).toEqual([false, 'end:user']);

      env.sockets = [];
      env.token = () => Promise.resolve(grant('sid-2'));
      const second = watch();
      void second.live.start();
      await vi.advanceTimersByTimeAsync(700); // oldingi suhbatning «end» xabari serverga yetib borishi kutiladi
      await tick();
      await connectGemini();
      gemini().drop();
      expect(second.log.at(-1)).toBe('end:error');
      expect(env.beacons.map((b) => b.sid)).toEqual(['sid-1', 'sid-2']);
    });
    it("telefon ovoz chiqishini to'xtatib qo'ysa — o'zi qayta yoqiladi; «end» odam necha soniya ovoz eshitganini aytadi", async () => {
      const { live } = watch();
      const result = outcome(live.start());
      await tick();
      await connectGemini();
      expect(await result).toBe('ok');
      const out = env.contexts[0];
      out.state = 'interrupted'; // iPhone: mikrofon yoqildi yoki qo'ng'iroq keldi
      out.onstatechange?.();
      expect(out.state).toBe('running');
      out.state = 'suspended'; // hodisasiz to'xtagan bo'lsa ham keyingi ovoz bo'lagi uyg'otadi
      const audio = btoa(String.fromCharCode(...new Uint8Array(48_000))); // 1 soniya
      for (let i = 0; i < 3; i++) gemini().say({ serverContent: { modelTurn: { parts: [{ inlineData: { data: audio } }] } } });
      expect(out.state).toBe('running');
      env.played.slice(0, 2).forEach((s) => s.onended?.()); // uchinchisi ulgurmadi
      live.stop('user');
      expect(env.beacons.at(-1)).toMatchObject({ action: 'end', connected: true, heard: 2 });
      const n = env.resumes;
      out.onstatechange?.(); // tugagan suhbat ovozni qayta yoqmaydi
      expect(env.resumes).toBe(n);
    });
  });

  describe('bosib gapirish (voice.ts)', () => {
    const record = async () => {
      const got = { done: 0, empty: 0 };
      const rec = await startRecording({ onLevel() {}, onDone: () => void got.done++, onEmpty: () => void got.empty++ });
      return { got, rec };
    };
    it("30 soniya ovoz eshitilmasa yozuv to'xtaganini aytadi (onEmpty) va mikrofonni bo'shatadi", async () => {
      const { got } = await record();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(got).toEqual({ done: 0, empty: 1 });
      expect(env.track.stop).toHaveBeenCalled();
    });
    it("gapirilgan bo'lsa — onDone; bekor qilingan yozuv hech narsa chaqirmaydi", async () => {
      const spoken = await record();
      env.micLevel = 190;
      await vi.advanceTimersByTimeAsync(400);
      env.micLevel = 128;
      await vi.advanceTimersByTimeAsync(2000);
      expect(spoken.got).toEqual({ done: 1, empty: 0 });
      const dropped = await record();
      dropped.rec.cancel();
      expect(dropped.got).toEqual({ done: 0, empty: 0 });
    });
    it("to'xtatilgan javobning ovozi kech yuklansa ham o'qilmaydi", async () => {
      const audio = defer<Response>();
      env.ttsAudio = () => audio.promise;
      const speaking = speak('Salom');
      stopSpeaking(); // sfera bosildi — ovoz hali yuklanmagan
      audio.resolve(reply(200));
      await speaking;
      expect(env.audio).toHaveLength(0);
      env.ttsAudio = () => Promise.resolve(reply(200));
      const again = speak('Salom');
      await tick();
      expect(env.audio).toHaveLength(1);
      stopSpeaking();
      await again;
      expect(env.audio[0].paused).toBe(true);
    });
  });

  describe('useAgent: sfera', () => {
    const mount = () => {
      ui.effects.length = 0;
      Object.assign(ui.state, { status: 'idle', messages: [], workspace: undefined, error: undefined, live: undefined });
      const agent = useAgent();
      ui.effects.forEach((f) => f());
      return agent;
    };
    /** Jonli suhbat ulanmagan sahifa: sfera "bosib gapirish" rejimida ishlaydi */
    const pushToTalk = async () => {
      env.token = () => Promise.resolve(reply(500));
      const agent = mount();
      await agent.toggleVoice();
      expect(ui.state).toMatchObject({ status: 'idle', error: expect.stringContaining('Jonli suhbat hozir ulanmadi') });
      return agent;
    };

    it("ulanayotganda qayta bosilsa: suhbat toza bekor bo'ladi, xato chiqmaydi, jonli rejim o'chib qolmaydi", async () => {
      const slow = defer<Response>();
      let asked = 0;
      env.token = () => (++asked === 1 ? slow.promise : Promise.resolve(grant('sid-2')));
      const { toggleVoice } = mount();
      void toggleVoice(); // 1-bosish
      expect(ui.state.status).toBe('connecting');
      await tick(); // token so'rovi ketdi
      void toggleVoice(); // 2-bosish: bekor qilish
      await tick();
      expect(ui.state).toMatchObject({ status: 'idle', error: undefined, live: undefined });
      void toggleVoice(); // 3-bosish: yana jonli suhbat ("bosib gapirish" emas)
      await tick();
      // Yangi so'rov hali yuborilmaydi: server birinchi boshlash uchun vaqtni band qilgan — u qaytmaguncha so'ralsa, bepul vaqti
      // to'liq turgan odamga «vaqtingiz tugadi» oynasi chiqardi
      expect([asked, ui.state.status]).toEqual([1, 'connecting']);
      slow.resolve(grant('sid-1')); // bekor qilingan urinishning javobi kech keldi
      await tick();
      expect(env.beacons).toEqual([ended('sid-1')]);
      expect(asked).toBe(1);
      await vi.advanceTimersByTimeAsync(700); // «end» serverda ishlanib ulgurishi uchun
      await tick();
      expect(asked).toBe(2);
      await connectGemini();
      expect(ui.state).toMatchObject({ status: 'listening', live: { left: 120 }, error: undefined }); // kech kelgan javob yangi suhbatni buzmadi
      expect([asked, env.recorders.length]).toEqual([2, 0]);
      void toggleVoice(); // 4-bosish: suhbat tugaydi
      expect(ui.state.status).toBe('idle');
      expect(env.beacons.map((b) => b.sid)).toEqual(['sid-1', 'sid-2']);
    });
    it("sahifa yashirilsa suhbat tugaydi va vaqt qaytadi; hali ulanayotgan bo'lsa — to'xtatilmaydi", async () => {
      const { toggleVoice } = mount();
      void toggleVoice();
      await tick();
      env.visibility = 'hidden'; // mikrofon ruxsati oynasi sahifani vaqtincha yashirgan bo'lishi mumkin
      fire('visibilitychange');
      expect(ui.state.status).toBe('connecting');
      env.visibility = 'visible';
      await connectGemini();
      await vi.advanceTimersByTimeAsync(5000);
      expect(ui.state.status).toBe('listening');
      env.visibility = 'hidden'; // boshqa ilovaga o'tildi yoki ekran qulflandi
      fire('visibilitychange');
      expect(ui.state).toMatchObject({ status: 'idle', error: undefined, live: undefined });
      expect(env.beacons).toEqual([ended('sid-1')]);
    });
    it("odam ulanish paytida ketib qolgan bo'lsa, suhbat orqa fonda davom etmaydi; sahifa yopilsa ham tugaydi", async () => {
      const { toggleVoice } = mount();
      void toggleVoice();
      await tick();
      env.visibility = 'hidden';
      fire('visibilitychange');
      await connectGemini();
      expect(ui.state.status).toBe('listening');
      await vi.advanceTimersByTimeAsync(1600);
      expect(ui.state.status).toBe('idle');
      expect(env.beacons).toEqual([ended('sid-1')]);

      env.visibility = 'visible';
      env.sockets = [];
      env.token = () => Promise.resolve(grant('sid-2'));
      void toggleVoice();
      await vi.advanceTimersByTimeAsync(700);
      await tick();
      fire('pagehide'); // ulanayotganda sahifa yopildi
      await tick();
      expect(ui.state).toMatchObject({ status: 'idle', error: undefined });
      expect(env.beacons.map((b) => b.sid)).toEqual(['sid-1', 'sid-2']);
    });
    it("jonli suhbat ulanmasa sfera bir daqiqa «bosib gapirish» bo'lib ishlaydi, keyin yana jonli suhbatga urinadi (sahifani qayta yuklash shart emas)", async () => {
      const { toggleVoice } = await pushToTalk();
      void toggleVoice();
      await tick();
      expect([ui.state.status, env.recorders.length]).toEqual(['listening', 1]); // hozircha oddiy ovozli rejim
      void toggleVoice(); // yozuvni to'xtatish
      await vi.advanceTimersByTimeAsync(61_000);
      await tick();
      env.token = () => Promise.resolve(grant('sid-9'));
      const before = env.recorders.length;
      Object.assign(ui.state, { status: 'idle', error: undefined });
      void toggleVoice();
      await tick();
      await connectGemini();
      expect(ui.state).toMatchObject({ status: 'listening', live: { left: 120 } });
      expect(env.recorders.length).toBe(before);
    });
    it("juda tez-tez yoki bugun juda ko'p boshlangan bo'lsa ham sfera javobsiz qolmaydi: xabar chiqadi va oddiy ovozli rejim ishlaydi", async () => {
      for (const [body, text, back] of [[{ error: "Juda ko'p so'rov" }, 'juda tez-tez boshlandi', true], [{ error: 'starts' }, 'ertaga yana ochiladi', false]] as const) {
        env.token = () => Promise.resolve(reply(429, body));
        const { toggleVoice } = mount();
        await toggleVoice();
        expect(ui.state).toMatchObject({ status: 'idle', error: expect.stringContaining(text) });
        expect(ui.state.error).toContain('oddiy ovozli rejimda ishlaydi');
        const recorded = env.recorders.length;
        void toggleVoice();
        await tick();
        expect([ui.state.status, env.recorders.length]).toEqual(['listening', recorded + 1]); // savol yoziladi
        void toggleVoice();
        await vi.advanceTimersByTimeAsync(3 * 60_000);
        await tick();
        // Tez-tez bosilgan bo'lsa bir necha daqiqadan keyin yana jonli suhbat; kunlik chegarada — shu sahifada qaytmaydi
        let asked = 0;
        env.token = () => (asked++, Promise.resolve(reply(429, body)));
        Object.assign(ui.state, { status: 'idle', error: undefined });
        void toggleVoice();
        await tick();
        expect(asked).toBe(back ? 1 : 0);
        if (!back) void toggleVoice(); // kunlik chegarada yana yozuv boshlangan: to'xtatiladi
        await tick();
      }
    });
    it("Telegram oynasi yig'ilsa (sahifa «ko'rinadigan» bo'lib qolsa ham) jonli suhbat tugaydi va vaqt qaytadi", async () => {
      const { toggleVoice } = mount();
      void toggleVoice();
      await tick();
      fire('davo:deactivated'); // hali ulanayotgan suhbat to'xtatilmaydi
      expect(ui.state.status).toBe('connecting');
      await connectGemini();
      expect(ui.state.status).toBe('listening');
      fire('davo:deactivated');
      expect(ui.state).toMatchObject({ status: 'idle', error: undefined, live: undefined });
      expect(env.beacons).toEqual([ended('sid-1')]);
    });
    it("bosib gapirish: ovoz eshitilmasa ekran «Tinglayapman»da qotmaydi — xabar chiqadi va sfera yana ishlaydi", async () => {
      const { toggleVoice } = await pushToTalk();
      void toggleVoice();
      await tick();
      expect([ui.state.status, env.recorders.length]).toEqual(['listening', 1]);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(ui.state).toMatchObject({ status: 'idle', error: 'Ovozingiz eshitilmadi. Yana bir bor gapiring.' });
      void toggleVoice();
      await tick();
      expect([ui.state.status, env.recorders.length]).toEqual(['listening', 2]);
    });
    it("bosib gapirish: kunlik (yoki «kirmaganlar») chegarasi tugagan bo'lsa serverning o'z matni chiqadi — «bir necha daqiqadan keyin» emas", async () => {
      const { toggleVoice } = await pushToTalk();
      env.stt = () => Promise.resolve(reply(429, { error: 'daily', message: "Bugun bu xizmatdan juda ko'p foydalanildi va kunlik chegara tugadi. Ertaga yana ishlaydi." }));
      void toggleVoice();
      await tick();
      env.micLevel = 190;
      await vi.advanceTimersByTimeAsync(400);
      env.micLevel = 128;
      await vi.advanceTimersByTimeAsync(2000);
      await tick();
      expect(ui.state).toMatchObject({ status: 'idle', error: "Bugun bu xizmatdan juda ko'p foydalanildi va kunlik chegara tugadi. Ertaga yana ishlaydi." });
      // Oddiy tezlik chegarasi — avvalgi matn
      env.stt = () => Promise.resolve(reply(429, { error: "Juda ko'p so'rov yuborildi." }));
      void toggleVoice();
      await tick();
      env.micLevel = 190;
      await vi.advanceTimersByTimeAsync(400);
      env.micLevel = 128;
      await vi.advanceTimersByTimeAsync(2000);
      await tick();
      expect(ui.state.error).toContain('Bir necha daqiqadan keyin');
    });
    it("javob o'qilayotganda sfera bosilsa: ovoz to'xtaydi, yozuv boshlanadi va holat «tinglayapman»da qoladi", async () => {
      const { toggleVoice } = await pushToTalk();
      void toggleVoice();
      await tick();
      env.micLevel = 190; // savol aytildi
      await vi.advanceTimersByTimeAsync(400);
      env.micLevel = 128;
      await vi.advanceTimersByTimeAsync(2000); // jimlik: yozuv tugadi → matn → javob → o'qish
      await tick();
      expect([ui.state.status, env.audio.length]).toEqual(['speaking', 1]);
      void toggleVoice(); // to'xtatish
      await tick();
      expect(env.audio[0].paused).toBe(true);
      expect([ui.state.status, env.recorders.length]).toEqual(['listening', 2]); // oldin shu yerda "idle" bo'lib, mikrofon yoniq qolardi
      void toggleVoice(); // yana bosilsa — o'sha yozuv to'xtaydi, ikkinchisi boshlanmaydi
      await tick();
      expect(env.recorders.length).toBe(2);
    });
  });
});
