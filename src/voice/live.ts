// Jonli ovozli suhbat (Gemini Live). Brauzer bir martalik token bilan Gemini'ga to'g'ridan-to'g'ri ulanadi:
// mikrofon → 16 kHz PCM oqimi; javob → 24 kHz PCM, navbat bilan ijro; gap bo'linsa ijro darhol to'xtaydi.
import { api, uid } from '../analytics';
import { getAccount } from '../account';
import { maskPII } from '../domain/pii';
import { StreamSpeaker, type SpeakerConfig } from './speaker';

const WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
const IN_RATE = 16_000;
const OUT_RATE = 24_000;
const CHUNK = 1600; // 100 ms

export type LiveStatus = 'connecting' | 'listening' | 'thinking' | 'speaking';
/** 'pause' — bitta suhbat uzunligi tugadi, lekin vaqt hali bor (qayta boshlasa bo'ladi) */
export type LiveEnd = 'user' | 'limit' | 'pause' | 'error';

export interface LiveHandlers {
  onStatus(s: LiveStatus): void;
  onUserText(chunk: string): void;
  onModelText(chunk: string): void;
  onTurnDone(): void;
  /** Vositani bajaradi va model uchun natijani qaytaradi */
  onToolCall(name: string, args: Record<string, unknown>): unknown;
  onTick(secondsLeft: number): void;
  onEnd(reason: LiveEnd): void;
}

export class LiveStartError extends Error {
  constructor(
    public code: 'limit' | 'busy' | 'rate' | 'mic' | 'unavailable',
    public tier?: 'guest' | 'user' | 'pro',
  ) {
    super(code);
  }
}

// ---------- sof yordamchi funksiyalar (test qilinadi) ----------

/** Istalgan chastotadagi oqimni 16 kHz ga tushiradi (o'rtacha olish bilan). Qoldiq keyingi bo'lakka o'tadi. */
export function makeDownsampler(inRate: number, outRate = IN_RATE) {
  const ratio = inRate / outRate;
  let carry = new Float32Array(0);
  return (input: Float32Array): Float32Array => {
    if (ratio === 1) return input;
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry);
    buf.set(input, carry.length);
    const n = Math.floor(buf.length / ratio);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * ratio);
      const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = a; j < b; j++) sum += buf[j];
      out[i] = sum / (b - a);
    }
    carry = buf.slice(Math.floor(n * ratio));
    return out;
  };
}

export function floatToPcm16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

export function pcm16ToFloat(p: Int16Array): Float32Array {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = p[i] / 0x8000;
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Mikrofon kadrlarini asosiy oqimga uzatadigan kichik AudioWorklet
const WORKLET = `class DavoMic extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('davo-mic',DavoMic);`;

const setLevel = (v: number) => document.documentElement.style.setProperty('--mic', v.toFixed(3));

export class LiveSession {
  private ws?: WebSocket;
  private micCtx?: AudioContext;
  private outCtx?: AudioContext;
  private stream?: MediaStream;
  private ownsStream = true;
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private timer?: ReturnType<typeof setInterval>;
  private sid = '';
  private ended = false;
  private pending = new Float32Array(0);
  private dropAudio = false;
  /** "Amaki" ovozi (ElevenLabs). Ulanmasa yoki uzilsa — Gemini'ning o'z ovozi eshittiriladi. */
  private speaker?: StreamSpeaker;
  private debug?: { voice: string; playedSec: number; chunks: number };

  constructor(private h: LiveHandlers) {}

  /** Tugma bosilgan zahoti chaqiriladi (brauzer ovozga ruxsat berishi uchun). */
  async start(opts: { history?: { role: 'user' | 'assistant'; text: string }[]; micStream?: MediaStream; lang?: string; context?: string } = {}) {
    this.h.onStatus('connecting');
    const AC: typeof AudioContext = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    try {
      this.outCtx = new AC({ sampleRate: OUT_RATE });
      this.micCtx = new AC({ sampleRate: IN_RATE });
    } catch {
      this.outCtx ??= new AC();
      this.micCtx = new AC();
    }
    void this.outCtx.resume();

    const acc = getAccount();
    const micP = opts.micStream
      ? Promise.resolve(opts.micStream)
      : navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const tokP = api('/api/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', uid: uid(), session: acc?.session, lang: opts.lang }) });

    const [mic, res] = await Promise.allSettled([micP, tokP]);
    const tok = res.status === 'fulfilled' && res.value.ok ? ((await res.value.json()) as { token: string; model: string; sid: string; seconds: number; remaining?: number; tts?: SpeakerConfig | null }) : null;
    if (tok) this.sid = tok.sid;
    // Avval limit tekshiriladi: vaqt tugagan bo'lsa, mikrofon ruxsatidan qat'i nazar shu aytiladi
    if (!tok && res.status === 'fulfilled' && res.value.status === 402) {
      const j = await res.value.json().catch(() => ({}));
      if (mic.status === 'fulfilled' && !opts.micStream) mic.value.getTracks().forEach((t) => t.stop());
      this.cleanup('error', true);
      throw new LiveStartError(j.error === 'busy' ? 'busy' : 'limit', j.tier);
    }
    if (!tok && res.status === 'fulfilled' && res.value.status === 429) {
      if (mic.status === 'fulfilled' && !opts.micStream) mic.value.getTracks().forEach((t) => t.stop());
      this.cleanup('error', true);
      throw new LiveStartError('rate');
    }
    if (mic.status === 'rejected') {
      this.cleanup('error', true);
      throw new LiveStartError('mic');
    }
    this.stream = mic.value;
    this.ownsStream = !opts.micStream;
    if (!tok) {
      this.cleanup('error', true);
      throw new LiveStartError('unavailable');
    }

    // Ovoz kanali Gemini bilan bir vaqtda ochiladi; ulanmasa suhbat Gemini ovozida davom etadi
    const speaker = tok.tts ? new StreamSpeaker({ ...tok.tts, lang: opts.lang }, { onAudio: (f) => this.playFloat(f), onFail: () => (this.speaker = undefined) }) : undefined;
    const [, spk] = await Promise.all([this.connect(tok.token, tok.model, opts.history ?? []), speaker ? speaker.connect().then(() => true, () => false) : false]);
    if (this.ended) {
      speaker?.close();
      throw new LiveStartError('unavailable');
    }
    if (spk) this.speaker = speaker;
    if (import.meta.env.DEV) (window as unknown as { __davoLive?: unknown }).__davoLive = this.debug = { voice: spk ? 'amaki' : 'gemini', playedSec: 0, chunks: 0 };
    this.startGreeting(opts.history ?? [], opts.lang, opts.context);
    await this.startMic();

    const endAt = Date.now() + tok.seconds * 1000;
    this.h.onTick(tok.seconds);
    this.timer = setInterval(() => {
      const left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      this.h.onTick(left);
      if (left <= 0) this.stop((tok.remaining ?? 0) >= 15 ? 'pause' : 'limit');
    }, 1000);
    this.h.onStatus('listening');
  }

  /** Oldingi yozishmalarni kontekst sifatida beradi; suhbat yangi bo'lsa — model qisqa salom beradi */
  private startGreeting(history: { role: 'user' | 'assistant'; text: string }[], lang = 'uz', context?: string) {
    // Pasport, JShShIR va karta raqamlari modelga yuborilmaydi (yozma matn uchun; ovozda buni qilib bo'lmaydi)
    const turns = history.slice(-8).map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: maskPII(m.text) }] }));
    // Ekranda vosita ochiq: model shuni davom ettiradi va yetishmayotgan birinchi ma'lumotni so'raydi
    if (context) this.send({ clientContent: { turns: [...turns, { role: 'user', parts: [{ text: maskPII(context) }] }], turnComplete: true } });
    else if (turns.length) this.send({ clientContent: { turns, turnComplete: false } });
    else this.send({ clientContent: { turns: [{ role: 'user', parts: [{ text: lang === 'ru' ? '(Разговор начался. Поздоровайся одной фразой по-русски и спроси, в чём проблема.)' : lang === 'en' ? '(The conversation has started. Greet in one sentence in English and ask what the problem is.)' : "(Suhbat boshlandi. Bir gap bilan salom ber va muammosini so'ra.)" }] }], turnComplete: true } });
  }

  private connect(token: string, model: string, _history: { role: 'user' | 'assistant'; text: string }[]) {
    return new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${WS_URL}?access_token=${encodeURIComponent(token)}`);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const fail = setTimeout(() => reject(new LiveStartError('unavailable')), 10_000);
      ws.onopen = () => this.send({ setup: { model: `models/${model}` } });
      ws.onerror = () => reject(new LiveStartError('unavailable'));
      ws.onclose = () => {
        clearTimeout(fail);
        reject(new LiveStartError('unavailable'));
        if (!this.ended) this.stop('error');
      };
      ws.onmessage = (ev) => {
        let msg: Record<string, any>;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data));
        } catch {
          return;
        }
        if (msg.setupComplete) {
          clearTimeout(fail);
          resolve();
          return;
        }
        this.onMessage(msg);
      };
    }).catch((e) => {
      this.cleanup('error', true);
      throw e;
    });
  }

  private onMessage(msg: Record<string, any>) {
    const sc = msg.serverContent;
    if (sc) {
      if (sc.interrupted) {
        this.speaker?.interrupt();
        this.cutSpeech();
      }
      // Amaki ovozi ishlayotgan bo'lsa, Gemini'ning o'z ovozi eshittirilmaydi (faqat matni olinadi)
      if (!this.speaker) for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data && !this.dropAudio) this.play(p.inlineData.data);
      if (sc.inputTranscription?.text) {
        // Foydalanuvchi Amaki gapirayotganda gapirib yubordi: ovozni to'xtatamiz
        if (this.speaker && (this.sources.size || this.speaker.busy) && sc.inputTranscription.text.trim().length > 1) {
          this.speaker.interrupt();
          this.cutSpeech();
          this.dropAudio = false;
        }
        this.h.onUserText(sc.inputTranscription.text);
      }
      if (sc.outputTranscription?.text) {
        if (!this.dropAudio) this.speaker?.say(sc.outputTranscription.text);
        this.h.onModelText(sc.outputTranscription.text);
      }
      if (sc.generationComplete || sc.turnComplete) this.speaker?.endTurn();
      if (sc.turnComplete) {
        this.dropAudio = false;
        this.h.onTurnDone();
        if (!this.sources.size && !this.speaker?.busy) this.h.onStatus('listening');
      }
    }
    const calls = msg.toolCall?.functionCalls as { id: string; name: string; args?: Record<string, unknown> }[] | undefined;
    if (calls?.length) {
      this.speaker?.endTurn();
      this.h.onStatus('thinking');
      const functionResponses = calls.map((fc) => {
        let result: unknown;
        try {
          result = this.h.onToolCall(fc.name, fc.args ?? {});
        } catch {
          result = { error: 'tool failed' };
        }
        return { id: fc.id, name: fc.name, response: { result } };
      });
      this.send({ toolResponse: { functionResponses } });
    }
  }

  private async startMic() {
    const ctx = this.micCtx!;
    await ctx.resume();
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
    const node = new AudioWorkletNode(ctx, 'davo-mic');
    const down = makeDownsampler(ctx.sampleRate);
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f = down(e.data);
      let sum = 0;
      for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
      setLevel(Math.min(1, Math.sqrt(sum / (f.length || 1)) * 6));
      const buf = new Float32Array(this.pending.length + f.length);
      buf.set(this.pending);
      buf.set(f, this.pending.length);
      let off = 0;
      for (; buf.length - off >= CHUNK; off += CHUNK) {
        const pcm = floatToPcm16(buf.subarray(off, off + CHUNK));
        this.send({ realtimeInput: { audio: { data: bytesToBase64(new Uint8Array(pcm.buffer)), mimeType: `audio/pcm;rate=${IN_RATE}` } } });
      }
      this.pending = buf.slice(off);
    };
    ctx.createMediaStreamSource(this.stream!).connect(node);
    // Ba'zi brauzerlar tugun chiqishga ulanmasa ishlatmaydi: ovozsiz ulab qo'yamiz
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
  }

  private play(b64: string) {
    const bytes = base64ToBytes(b64);
    this.playFloat(pcm16ToFloat(new Int16Array(bytes.buffer, 0, bytes.length >> 1)));
  }

  /** 24 kHz ovoz bo'lagini navbatga qo'yadi (uzilishsiz ketma-ket ijro) */
  private playFloat(f: Float32Array) {
    if (this.ended || !f.length) return;
    const ctx = this.outCtx!;
    const buf = ctx.createBuffer(1, f.length, OUT_RATE);
    buf.copyToChannel(f as Float32Array<ArrayBuffer>, 0);
    if (this.debug) {
      this.debug.playedSec += buf.duration;
      this.debug.chunks++;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + 0.04, this.nextTime);
    src.start(at);
    this.nextTime = at + buf.duration;
    if (!this.sources.size) this.h.onStatus('speaking');
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (!this.sources.size && !this.ended) this.h.onStatus('listening');
    };
  }

  /** Foydalanuvchi gapni bo'ldi: navbatdagi ovozni darhol o'chiramiz */
  private cutSpeech() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* allaqachon tugagan */
      }
    }
    this.sources.clear();
    this.nextTime = 0;
    this.dropAudio = true;
    if (!this.ended) this.h.onStatus('listening');
  }

  /** Suhbat davomida yozib yuborilgan matn */
  sendText(text: string) {
    this.speaker?.interrupt();
    this.cutSpeech();
    this.dropAudio = false;
    this.send({ clientContent: { turns: [{ role: 'user', parts: [{ text: maskPII(text) }] }], turnComplete: true } });
    this.h.onStatus('thinking');
  }

  private send(o: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  stop(reason: LiveEnd = 'user') {
    if (this.ended) return;
    this.cleanup(reason, false);
  }

  private cleanup(reason: LiveEnd, silent: boolean) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    this.speaker?.close();
    this.cutSpeech();
    if (this.ownsStream) this.stream?.getTracks().forEach((t) => t.stop());
    this.micCtx?.close().catch(() => {});
    this.outCtx?.close().catch(() => {});
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {
        /* noop */
      }
    }
    setLevel(0);
    if (this.sid) {
      // Ishlatilmagan vaqt qaytarilishi uchun serverga xabar (sahifa yopilayotgan bo'lsa ham yetib boradi)
      const body = JSON.stringify({ action: 'end', sid: this.sid, uid: uid(), session: getAccount()?.session });
      if (!navigator.sendBeacon?.('/api/live', body)) api('/api/live', { method: 'POST', body, keepalive: true }).catch(() => {});
    }
    if (!silent) this.h.onEnd(reason);
  }
}
