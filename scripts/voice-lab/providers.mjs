// Davo voice lab: STT va TTS provayderlarini bir xil interfeys bilan chaqirish.
// Kalitlar faqat process.env dan olinadi (DAVO/.env), brauzerga hech qachon chiqmaydi.

const UZ_STT_PROMPT =
  "Audio o'zbek tilida (sheva bo'lishi mumkin). Aytilgan gapni so'zma-so'z, o'zbek lotin alifbosida yoz. " +
  "Raqamlarni so'z bilan emas, raqam bilan yoz. Faqat matnni qaytar, izoh qo'shma.";

const ELEVEN_VOICE = process.env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br';
const ELEVEN_TTS_MODEL = process.env.ELEVENLABS_MODEL || 'eleven_v4_turbo';
const GEMINI_VOICE = process.env.GEMINI_TTS_VOICE || 'Sulafat';

async function must(res, label) {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${label} ${res.status}: ${body.slice(0, 200)}`);
  }
  return res;
}

// ---------- STT ----------

async function openaiStt(audio, mime, model) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mime }), mime.includes('wav') ? 'a.wav' : mime.includes('mpeg') ? 'a.mp3' : 'a.webm');
  form.append('model', model);
  form.append('language', 'uz');
  form.append('prompt', "O'zbekcha huquqiy savol: aliment, qarz, ijara, sud, MIB, oylik.");
  const res = await must(
    await fetch('https://api.openai.com/v1/audio/transcriptions', {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
    }),
    model,
  );
  return (await res.json()).text;
}

async function geminiStt(audio, mime, model) {
  const res = await must(
    await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: UZ_STT_PROMPT }, { inlineData: { mimeType: mime.split(';')[0], data: Buffer.from(audio).toString('base64') } }] }],
        generationConfig: { temperature: 0, thinkingConfig: { thinkingBudget: 0 } },
      }),
    }),
    model,
  );
  const j = await res.json();
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}

async function elevenStt(audio, mime, model) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mime }), 'a');
  form.append('model_id', model);
  form.append('language_code', 'uzb');
  const res = await must(
    await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY },
      body: form,
    }),
    model,
  );
  return (await res.json()).text;
}

export const STT = {
  'openai:gpt-4o-transcribe': (a, m) => openaiStt(a, m, 'gpt-4o-transcribe'),
  'openai:gpt-4o-mini-transcribe': (a, m) => openaiStt(a, m, 'gpt-4o-mini-transcribe'),
  'gemini:gemini-3.8-flash': (a, m) => geminiStt(a, m, 'gemini-3.8-flash'),
  'gemini:gemini-3.5-flash-lite': (a, m) => geminiStt(a, m, 'gemini-3.5-flash-lite'),
  'elevenlabs:scribe_v1': (a, m) => elevenStt(a, m, 'scribe_v1'),
};

// ---------- TTS ----------  (har biri { audio: Buffer, mime } qaytaradi)

function pcmToWav(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function openaiTts(text) {
  const res = await must(
    await fetch('https://api.openai.com/v1/audio/speech', {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4o-mini-tts',
        voice: 'ash',
        input: text,
        instructions: "O'zbek tilida, toshkentcha talaffuzda, xotirjam va samimiy gapir. Keksa odamga tushuntirayotgandek aniq gapir.",
        response_format: 'mp3',
      }),
    }),
    'openai-tts',
  );
  return { audio: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg' };
}

async function geminiTts(text, model) {
  const res = await must(
    await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `O'zbek tilida, samimiy va aniq o'qi: ${text}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_VOICE } } },
        },
      }),
    }),
    model,
  );
  const j = await res.json();
  const b64 = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
  if (!b64) throw new Error(`${model}: audio yo'q`);
  return { audio: pcmToWav(Buffer.from(b64, 'base64')), mime: 'audio/wav' };
}

async function elevenTts(text) {
  const res = await must(
    await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE}?output_format=mp3_44100_128`, {
      signal: AbortSignal.timeout(45_000),
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: ELEVEN_TTS_MODEL, language_code: 'uz' }),
    }),
    'elevenlabs-tts',
  );
  return { audio: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg' };
}

export const TTS = {
  'openai:gpt-4o-mini-tts': openaiTts,
  'gemini:gemini-3.8-flash-tts': (t) => geminiTts(t, 'gemini-3.8-flash-tts'),
  'elevenlabs:eleven_v4_turbo': elevenTts,
};

export async function timed(fn) {
  const t0 = performance.now();
  try {
    const out = await fn();
    return { ms: Math.round(performance.now() - t0), out };
  } catch (e) {
    return { ms: Math.round(performance.now() - t0), error: String(e.message || e) };
  }
}
