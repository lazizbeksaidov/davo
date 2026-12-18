// POST /api/tts — { text } → audio/mpeg (oqim). ElevenLabs, "Amaki" ovozi.
import { asLang } from '../src/domain/lang.js';
import { allow, LIMITS, tooMany, withinBudget } from '../src/server/ratelimit.js';
import { synthesize } from '../src/server/speech.js';

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.tts)) || !(await withinBudget('tts'))) return tooMany();
  if (!process.env.ELEVENLABS_API_KEY) return Response.json({ error: 'tts not configured' }, { status: 503 });
  let text = '';
  let lang: unknown;
  try {
    const body = await req.json();
    text = String(body.text || '').trim();
    lang = body.lang;
  } catch {
    /* noop */
  }
  if (!text || text.length > 800) return Response.json({ error: 'text 1..800' }, { status: 400 });
  const res = await synthesize(text, undefined, undefined, asLang(lang));
  if (!res) return Response.json({ error: 'tts failed' }, { status: 502 });
  return new Response(res.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}
