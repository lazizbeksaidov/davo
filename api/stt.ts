import { allow, LIMITS, tooMany } from '../src/server/ratelimit.js';
// POST /api/stt — audio (webm/mp4/wav) → { text }. ElevenLabs Scribe (o'zbek tili).
const MAX = 8 * 1024 * 1024;

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.stt))) return tooMany();
  const key = process.env.ELEVENLABS_STT_KEY || process.env.ELEVENLABS_API_KEY;
  if (!key) return Response.json({ error: 'stt not configured' }, { status: 503 });
  const audio = await req.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX) return Response.json({ error: 'audio size' }, { status: 400 });
  const form = new FormData();
  form.append('file', new Blob([audio], { type: req.headers.get('content-type') || 'audio/webm' }), 'speech');
  form.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
  form.append('language_code', 'uzb');
  form.append('tag_audio_events', 'false');
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: { 'xi-api-key': key },
    body: form,
  });
  if (!res.ok) {
    console.error('stt', res.status, (await res.text()).slice(0, 200));
    return Response.json({ error: 'stt failed' }, { status: 502 });
  }
  const j = await res.json();
  return Response.json({ text: String(j.text || '').trim() }, { headers: { 'Cache-Control': 'no-store' } });
}
