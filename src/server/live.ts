// Gemini Live (jonli ovozli suhbat): sessiya sozlamasi va bir martalik token.
// Butun sozlama (ko'rsatma, vositalar, ovoz) token ichiga joylanadi — brauzer uni o'zgartira olmaydi,
// asosiy API kalit esa brauzerga hech qachon chiqmaydi.
import { TOOL_SPECS } from '../agent/tools.js';
import { SPEECH, type Lang } from '../domain/lang.js';
import { systemPrompt, upperTypes } from './llm.js';
import { reportFailure } from './provider-health.js';

export const LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';
const VOICE = process.env.GEMINI_LIVE_VOICE || 'Sulafat';
const TOKEN_URL = 'https://generativelanguage.googleapis.com/v1beta/auth_tokens';

const VOCABULARY = ['aliment', 'akajon', 'opajon', 'zakalat', 'ijara', 'qarz', 'tilxat', 'oylik', 'maosh', "ta'til", 'MIB', 'sud', "da'vo", 'ariza', 'advokat', 'notarius', 'meros', 'ajrashdim', 'bolam', 'million', "so'm"];

const LIVE_RULES = `

JONLI SUHBAT QOIDALARI (bu ovozli suhbat, javobing darhol ovoz bilan aytiladi):
- Juda qisqa gapir: 1-2 gap. Raqamlarni tabiiy ayt ("bir million olti yuz oltmish olti ming so'm").
- AVVAL vositani och, KEYIN gapir: muammo turi ma'lum bo'lishi bilan mos vositani bilgan qiymatlaring bilan darhol chaqir, yetishmayotganini shundan keyin so'ra. Vositasiz faqat savol berib o'tirma.
- Vosita chaqirganingda foydalanuvchi uni ekranda ko'radi: "ekranda ochdim" deb ayt, natijani qisqa ayt.
- Foydalanuvchi gapingni bo'lsa, to'xta va tingla.
- Tushunmagan bo'lsang, taxmin qilma — qisqa qilib qayta so'ra.
- Gapning oxirida bir marta "bu ma'lumot uchun, yuridik maslahat emas" degan eslatmani faqat hisob yoki ariza natijasini aytganingda qo'sh.`;

export function buildLiveSetup(today: string, lang: Lang = 'uz') {
  return {
    model: `models/${LIVE_MODEL}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
    },
    systemInstruction: { parts: [{ text: `${systemPrompt(lang)}${LIVE_RULES}\n\nBugungi sana: ${today}.` }] },
    tools: [{ functionDeclarations: TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, parameters: upperTypes(t.parameters) })) }],
    // Ekrandagi matn to'g'ri yozilishi uchun til va soha so'zlari
    inputAudioTranscription: lang === 'uz' ? { languageCodes: ['uz-UZ'], customVocabulary: VOCABULARY } : { languageCodes: [SPEECH[lang].live] },
    outputAudioTranscription: {},
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 800, prefixPaddingMs: 300 } },
  };
}

/** Bitta suhbat uchun token: 1 daqiqa ichida boshlanishi kerak, `seconds` dan keyin o'zi o'chadi */
export async function createLiveToken(seconds: number, lang: Lang = 'uz'): Promise<string> {
  const now = Date.now();
  const today = new Date(now + 5 * 3600_000).toISOString().slice(0, 10);
  const body = JSON.stringify({
    uses: 1,
    expireTime: new Date(now + (seconds + 8) * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 60_000).toISOString(),
    bidiGenerateContentSetup: buildLiveSetup(today, lang),
  });
  let lastErr = 'unknown';
  let lastStatus = 0;
  for (const timeout of [5000, 8000]) {
    try {
      const res = await fetch(TOKEN_URL, { method: 'POST', signal: AbortSignal.timeout(timeout), headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY || '', 'Content-Type': 'application/json' }, body });
      if (res.ok) {
        const name = (await res.json()).name;
        if (typeof name === 'string') return name;
        lastErr = 'no token name';
      } else {
        lastErr = `${res.status} ${(await res.text()).slice(0, 160)}`;
        lastStatus = res.status;
        if (res.status < 500 && res.status !== 429) break;
      }
    } catch (e) {
      lastErr = String(e).slice(0, 100);
    }
  }
  // Balans, chegara yoki kalit sabab bo'lsa egasi darhol bilsin
  await reportFailure('gemini', lastStatus, lastErr);
  throw new Error(`live token: ${lastErr}`);
}

/** "Amaki" ovozi yoqilganmi (kalit bor va LIVE_VOICE=gemini emas). O'chiq bo'lsa kunlik hisob ham bekorga sarflanmaydi. */
export const speakerEnabled = () => !!process.env.ELEVENLABS_API_KEY && process.env.LIVE_VOICE !== 'gemini';

/**
 * "Amaki" ovozi uchun ElevenLabs bir martalik tokeni (asosiy kalit brauzerga chiqmaydi). Olinmasa — null: Gemini o'z ovozida gapiradi.
 * Bu token bilan matn, ovoz va modelni brauzer tanlaydi va uni cheklab bo'lmaydi, shuning uchun kimga berilishini
 * chaqiruvchi hal qiladi (api/live.ts: faqat tizimga kirganlarga va kunlik chegara ichida).
 */
export async function createSpeakerToken(): Promise<{ token: string; voice: string; model: string } | null> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !speakerEnabled()) return null;
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/single-use-token/ttd_websocket', { method: 'POST', signal: AbortSignal.timeout(4000), headers: { 'xi-api-key': key } });
    if (!res.ok) return null;
    const token = (await res.json()).token;
    if (typeof token !== 'string') return null;
    return { token, voice: process.env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br', model: process.env.ELEVENLABS_MODEL || 'eleven_v4_turbo' };
  } catch {
    return null;
  }
}
