import { SPEECH, type Lang } from '../domain/lang.js';
import { reportFailure } from './provider-health.js';

// Nutq: ElevenLabs orqali tanish (STT) va "Amaki" ovozida o'qish (TTS). Sayt va Telegram bot uchun umumiy.
// Nutqni tanish Davoning asosiy kirish yo'li, shuning uchun unda zaxira bor: ElevenLabs javob bermasa (kredit tugagan,
// kalit yaroqsiz, xizmat ishlamayapti) yozuvni Gemini matnga aylantiradi — foydalanuvchi farqini sezmaydi.
const VOICE = () => process.env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br';
const TTS_MODEL = () => process.env.ELEVENLABS_MODEL || 'eleven_v4_turbo';

export type SttResult = { text: string } | { error: string };

const GEMINI_STT_MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash'];
const STT_PROMPT: Record<Lang, string> = {
  uz: "Bu audio yozuvni so'zma-so'z matnga aylantir. Til: o'zbek (lotin yozuvi). Faqat aytilgan gapni yoz, izoh qo'shma. Hech narsa eshitilmasa bo'sh javob qaytar.",
  ru: 'Расшифруй эту аудиозапись дословно. Язык: русский. Пиши только сказанное, без пояснений. Если ничего не слышно — верни пустой ответ.',
  en: 'Transcribe this audio recording word for word. Language: English. Write only what was said, with no comments. If nothing is audible, return an empty answer.',
};

/** Zaxira: yozuvni Gemini matnga aylantiradi (ogg, webm, mp3, mp4 — 19.12.2026 da to'rtalasi ham sinab ko'rilgan). Bo'lmasa null. */
async function geminiTranscribe(audio: ArrayBuffer | Uint8Array, mime: string, lang: Lang): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const data = Buffer.from(audio instanceof Uint8Array ? audio : new Uint8Array(audio)).toString('base64');
  const mimeType = (mime || 'audio/webm').split(';')[0].trim().toLowerCase();
  for (const model of GEMINI_STT_MODELS) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: STT_PROMPT[lang] }, { inlineData: { mimeType, data } }] }], generationConfig: { temperature: 0, thinkingConfig: { thinkingBudget: 0 } } }),
      });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 200);
        console.error('stt gemini', model, res.status, body);
        await reportFailure('gemini', res.status, body);
        if (res.status === 400 || res.status === 401 || res.status === 403) return null;
        continue;
      }
      const parts = ((await res.json()).candidates?.[0]?.content?.parts || []) as { text?: string }[];
      return parts.map((p) => p.text || '').join('').trim();
    } catch (e) {
      console.error('stt gemini', model, String(e).slice(0, 120));
    }
  }
  return null;
}

/** Audio → matn. ElevenLabs vaqtincha xatoda bir marta qayta uriniladi; baribir bo'lmasa — Gemini (zaxira). */
export async function transcribe(audio: ArrayBuffer | Uint8Array, mime: string, lang: Lang = 'uz'): Promise<SttResult> {
  const key = process.env.ELEVENLABS_STT_KEY || process.env.ELEVENLABS_API_KEY;
  let reason = 'not_configured';
  if (key) {
    const form = new FormData();
    form.append('file', new Blob([audio as ArrayBuffer], { type: mime || 'audio/webm' }), 'speech');
    form.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
    form.append('language_code', SPEECH[lang].stt);
    form.append('tag_audio_events', 'false');
    reason = 'network';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', signal: AbortSignal.timeout(25_000), headers: { 'xi-api-key': key }, body: form });
        if (res.ok) return { text: String((await res.json()).text || '').trim() };
        reason = `upstream_${res.status}`;
        const body = (await res.text()).slice(0, 200);
        console.error('stt', res.status, body);
        await reportFailure('elevenlabs_stt', res.status, body);
        if (res.status < 500) break; // 4xx (shu jumladan kredit tugashi) qayta urinish bilan tuzalmaydi — darhol zaxiraga
      } catch (e) {
        reason = String(e).includes('Timeout') ? 'timeout' : 'network';
        if (reason === 'timeout') break; // 25 soniya kutildi: ikkinchi urinish funksiya vaqtidan oshadi
      }
    }
  }
  const text = await geminiTranscribe(audio, mime, lang);
  if (text !== null) return { text };
  return { error: reason };
}

/** Matn → ovoz. format: mp3_44100_64 (brauzer) yoki opus_48000_64 (Telegram ovozli xabari). Xatoda null — javob matn bilan ko'rsatiladi. */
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
      const body = (await res.text()).slice(0, 200);
      console.error('tts', res.status, body);
      await reportFailure('elevenlabs_tts', res.status, body);
      return null;
    }
    return res;
  } catch (e) {
    console.error('tts', String(e).slice(0, 120));
    return null;
  }
}
