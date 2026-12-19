import { api } from '../analytics';
// Mikrofon: yozish, ovoz darajasi (animatsiya uchun), jimlikda avtomatik to'xtash. TTS: javobni o'qish.

export interface Recording {
  stop(): void;
  cancel(): void;
}

const SILENCE_MS = 1500;
const MAX_MS = 30_000;

/** `onEmpty` — yozuv ovoz eshitilmasdan o'zi to'xtadi (MAX_MS o'tdi): chaqiruvchi ekranni "tinglayapman" holatidan chiqaradi */
export async function startRecording(opts: { onLevel(l: number): void; onDone(blob: Blob): void; onEmpty?(): void }): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  let cancelled = false;
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const started = performance.now();
  let lastVoice = started;
  let spoke = false;
  let raf = 0;

  const cleanup = () => {
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    opts.onLevel(0);
  };
  rec.onstop = () => {
    cleanup();
    if (cancelled) return;
    if (spoke) opts.onDone(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    else opts.onEmpty?.();
  };

  const tick = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / buf.length);
    opts.onLevel(Math.min(1, rms * 6));
    const now = performance.now();
    if (rms > 0.035) {
      lastVoice = now;
      spoke = true;
    }
    if ((spoke && now - lastVoice > SILENCE_MS) || now - started > MAX_MS) return rec.state === 'recording' && rec.stop();
    raf = requestAnimationFrame(tick);
  };
  rec.start(250);
  tick();

  return {
    stop: () => {
      spoke = true;
      if (rec.state === 'recording') rec.stop();
    },
    cancel: () => {
      cancelled = true;
      if (rec.state === 'recording') rec.stop();
    },
  };
}

export async function transcribe(blob: Blob, lang = 'uz'): Promise<string> {
  const res = await api(`/api/stt?lang=${lang}`, { method: 'POST', headers: { 'Content-Type': blob.type || 'audio/webm' }, body: blob });
  if (!res.ok) {
    const j = ((await res.json().catch(() => ({}))) ?? {}) as { error?: string; message?: string };
    // Kunlik yoki «kirmaganlar» chegarasi: serverning o'z matni ko'rsatiladi («bir necha daqiqadan keyin» deyish yolg'on bo'lardi — ertaga ochiladi)
    if (res.status === 429 && (j.error === 'daily' || j.error === 'address') && j.message) throw new Error(`limit:${j.message}`);
    throw new Error(res.status === 429 ? 'rate' : j.error === 'too_short' ? 'short' : 'stt');
  }
  return (await res.json()).text as string;
}

let current: HTMLAudioElement | null = null;
// Har o'qish va har to'xtatish yangi raqam oladi: to'xtatilgan javobning ovozi kech yuklansa ham ijro etilmaydi
let speakSeq = 0;

export function stopSpeaking() {
  speakSeq++;
  if (current) {
    current.pause();
    current = null;
  }
}

/** Javobni ovoz bilan o'qiydi. Tugaganda (yoki to'xtatilganda) resolve bo'ladi. */
export async function speak(text: string, lang = 'uz'): Promise<void> {
  stopSpeaking();
  const mine = speakSeq;
  const res = await api('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang }) });
  if (!res.ok) throw new Error('tts');
  const blob = await res.blob();
  // Ovoz yuklanguncha sfera bosilgan (to'xtatilgan): aks holda javob yangi yozuv ustidan o'qilib ketardi
  if (mine !== speakSeq) return;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  current = audio;
  await new Promise<void>((resolve) => {
    audio.onended = audio.onerror = audio.onpause = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    audio.play().catch(() => resolve());
  });
}
