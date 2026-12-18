import { SPEECH, type Lang } from '../domain/lang.js';

// Nutq: ElevenLabs orqali tanish (STT) va "Amaki" ovozida o'qish (TTS). Sayt va Telegram bot uchun umumiy.
const VOICE = () => process.env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br';
const TTS_MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_v4_turbo';

export type SttResult = { text: string } | { error: string };

/** Audio → matn (o'zbek tili). Vaqtincha xatoda bir marta qayta urinadi. */
export async function transcribe(audio: ArrayBuffer | Uint8Array, mime: string, lang: Lang = 'uz'): Promise<SttResult> {
  const key = process.env.ELEVENLABS_STT_KEY || process.env.ELEVENLABS_API_KEY;
  if (!key) return { error: 'not_configured' };
  const form = new FormData();
  form.append('file', new Blob([audio as ArrayBuffer], { type: mime || 'audio/webm' }), 'speech');
  form.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
  form.append('language_code', SPEECH[lang].stt);
  form.append('tag_audio_events', 'false');
  let reason = 'network';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', signal: AbortSignal.timeout(25_000), headers: { 'xi-api-key': key }, body: form });
      if (res.ok) return { text: String((await res.json()).text || '').trim() };
      reason = `upstream_${res.status}`;
      console.error('stt', res.status, (await res.text()).slice(0, 200));
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      reason = String(e).includes('Timeout') ? 'timeout' : 'network';
    }
  }
  return { error: reason };
}

/** Matn → ovoz. format: mp3_44100_64 (brauzer) yoki opus_48000_64 (Telegram ovozli xabari). Xatoda null. */
export async function synthesize(text: string, format = 'mp3_44100_64', stream = true, lang: Lang = 'uz'): Promise<Response | null> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE()}${stream ? '/stream' : ''}?output_format=${format}`, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: TTS_MODEL(), language_code: SPEECH[lang].tts }),
    });
    if (!res.ok || !res.body) {
      console.error('tts', res.status, (await res.text()).slice(0, 200));
      return null;
    }
    return res;
  } catch (e) {
    console.error('tts', String(e).slice(0, 120));
    return null;
  }
}
