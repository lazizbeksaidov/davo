import { allow, LIMITS, tooMany } from '../src/server/ratelimit.js';
// POST /api/tts — { text } → audio/mpeg (oqim). ElevenLabs, o'zbekcha ovoz.
export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.tts))) return tooMany();
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return Response.json({ error: 'tts not configured' }, { status: 503 });
  let text = '';
  try {
    text = String((await req.json()).text || '').trim();
  } catch {
    /* noop */
  }
  if (!text || text.length > 800) return Response.json({ error: 'text 1..800' }, { status: 400 });
  const voice = process.env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br';
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/stream?output_format=mp3_44100_64`, {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL || 'eleven_v4_turbo', language_code: 'uz' }),
  });
  if (!res.ok || !res.body) {
    console.error('tts', res.status, (await res.text()).slice(0, 200));
    return Response.json({ error: 'tts failed' }, { status: 502 });
  }
  return new Response(res.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}
