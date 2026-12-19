// "Amaki" ovozi: jonli suhbatda Gemini bergan matnni ElevenLabs oqim bilan o'qiydi (24 kHz PCM).
// Hisob oddiy: har "o'qi" buyrug'i (flush) bitta bo'lak; server har bo'lak tugaganini bildiradi.
// Gap bo'linsa, shu paytgacha so'ralgan bo'laklarning ovozi tashlab yuboriladi.
const WS_URL = 'wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input';
const KEEP_ALIVE_MS = 15_000; // server uzoq jimlikda aloqani uzadi
const IDLE_FLUSH_MS = 280; // matn to'xtab qolsa, borini o'qitamiz
const STALL_MS = 6_000; // javob kelmay qolsa, zaxira ovozga o'tamiz
const SENTENCE_END = /[.!?…:;]["»”')\]]?\s*$/;

export interface SpeakerConfig {
  token: string;
  voice: string;
  model: string;
  /** Javob tili: uz | ru | en */
  lang?: string;
}

export interface SpeakerHandlers {
  onAudio(samples: Float32Array): void;
  /** Aloqa uzildi yoki javob kelmay qoldi — chaqiruvchi zaxira ovozga o'tadi */
  onFail(): void;
}

/** Bo'laklar orasida juft bo'lmagan bayt qolishi mumkin: uni keyingi bo'lakka qo'shib, PCM16 → float qiladi */
export function makePcmDecoder() {
  let carry: number | null = null;
  const decode = (bytes: Uint8Array): Float32Array => {
    let b = bytes;
    if (carry !== null) {
      b = new Uint8Array(bytes.length + 1);
      b[0] = carry;
      b.set(bytes, 1);
      carry = null;
    }
    if (b.length % 2) {
      carry = b[b.length - 1];
      b = b.subarray(0, b.length - 1);
    }
    const out = new Float32Array(b.length >> 1);
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
    return out;
  };
  return { decode, reset: () => (carry = null) };
}

export class StreamSpeaker {
  private ws?: WebSocket;
  private keepAlive?: ReturnType<typeof setInterval>;
  private idle?: ReturnType<typeof setTimeout>;
  private stall?: ReturnType<typeof setTimeout>;
  private requested = 0; // so'ralgan bo'laklar
  private finished = 0; // ovozi to'liq kelgan bo'laklar
  private skipUntil = 0; // shu raqamgacha bo'lgan bo'laklar eshittirilmaydi (gap bo'lingan)
  private dirty = false; // yuborilgan, lekin hali o'qitilmagan matn bor
  private newTurn = true;
  private dead = false;
  private pcm = makePcmDecoder();

  constructor(
    private cfg: SpeakerConfig,
    private h: SpeakerHandlers,
  ) {}

  /** Hali ovozi kelmagan matn bor */
  get busy() {
    return !this.dead && (this.dirty || this.finished < this.requested);
  }
  get alive() {
    return !this.dead;
  }

  connect(timeoutMs = 4000): Promise<void> {
    const q = new URLSearchParams({ model_id: this.cfg.model, language_code: this.cfg.lang || 'uz', output_format: 'pcm_24000', single_use_token: this.cfg.token });
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_URL}?${q}`);
      this.ws = ws;
      const timer = setTimeout(() => {
        reject(new Error('timeout'));
        this.close();
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        this.raw({ voices: [this.cfg.voice] });
        this.keepAlive = setInterval(() => this.raw({ keep_alive: true }), KEEP_ALIVE_MS);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('network'));
        this.fail();
      };
      ws.onclose = () => {
        clearTimeout(timer);
        this.fail();
      };
      ws.onmessage = (ev) => this.onMessage(String(ev.data));
    });
  }

  /** Navbatdagi matn bo'lagi. Jumla tugasa yoki matn to'xtab qolsa — darhol o'qitiladi. */
  say(text: string) {
    if (this.dead || !text) return;
    this.raw({ inputs: [{ text, voice_id: this.cfg.voice, new_turn: this.newTurn }] });
    this.newTurn = false;
    this.dirty = true;
    clearTimeout(this.idle);
    if (SENTENCE_END.test(text)) this.flush();
    else this.idle = setTimeout(() => this.flush(), IDLE_FLUSH_MS);
  }

  /** Javob tugadi: qolgan matn o'qitiladi, keyingi matn yangi gap bo'ladi */
  endTurn() {
    this.flush();
    this.newTurn = true;
  }

  /** Foydalanuvchi gapni bo'ldi: so'ralgan, lekin hali kelmagan ovoz eshittirilmaydi */
  interrupt() {
    this.flush();
    this.skipUntil = this.requested;
    this.newTurn = true;
    this.pcm.reset();
  }

  close() {
    this.dead = true;
    clearInterval(this.keepAlive);
    clearTimeout(this.idle);
    clearTimeout(this.stall);
    if (this.ws) {
      // onopen ham o'chiriladi: ulanib ulgurmasdan yopilgan kanal keyin ochilib, "keep_alive" yuborib turmasin
      this.ws.onopen = this.ws.onclose = this.ws.onerror = this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {
        /* noop */
      }
    }
  }

  private flush() {
    clearTimeout(this.idle);
    if (!this.dirty || this.dead) return;
    this.raw({ flush: true });
    this.dirty = false;
    this.requested++;
    this.watch();
  }

  private watch() {
    clearTimeout(this.stall);
    if (this.finished < this.requested) this.stall = setTimeout(() => this.fail(), STALL_MS);
  }

  private onMessage(data: string) {
    let m: { audio?: string; is_final_audio_for_turn?: boolean; error?: unknown };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.audio) {
      this.watch();
      if (this.finished >= this.skipUntil) {
        const bin = atob(m.audio);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this.h.onAudio(this.pcm.decode(bytes));
      }
      return;
    }
    if (m.is_final_audio_for_turn) {
      this.finished = Math.min(this.requested, this.finished + 1);
      this.pcm.reset();
      this.watch();
      return;
    }
    if (m.error) this.fail();
  }

  private raw(o: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  private fail() {
    if (this.dead) return;
    this.close();
    this.h.onFail();
  }
}
