import { allow, LIMITS, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

// Nega tanilmaganini admin statistikada ko'rish uchun (audio va matn saqlanmaydi, faqat sabab kodi)
const fail = (reason: string, status: number) => {
  recordEvent('stt_fail', { detail: reason }).catch(() => {});
  return Response.json({ error: reason }, { status });
};
// POST /api/stt — audio (webm/mp4/wav) → { text }. ElevenLabs Scribe (o'zbek tili).
const MAX = 8 * 1024 * 1024;

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.stt))) {
    recordEvent('stt_fail', { detail: 'rate_limit' }).catch(() => {});
    return tooMany();
  }
  const key = process.env.ELEVENLABS_STT_KEY || process.env.ELEVENLABS_API_KEY;
  if (!key) return Response.json({ error: 'stt not configured' }, { status: 503 });
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1200) return fail('too_short', 400);
  if (audio.byteLength > MAX) return fail('too_large', 400);
  const form = new FormData();
  form.append('file', new Blob([audio], { type: req.headers.get('content-type') || 'audio/webm' }), 'speech');
  form.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v1');
  form.append('language_code', 'uzb');
  form.append('tag_audio_events', 'false');
  // ElevenLabs vaqtincha javob bermasa, bir marta qayta urinamiz
  let res: Response | undefined;
  let reason = 'network';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', signal: AbortSignal.timeout(25_000), headers: { 'xi-api-key': key }, body: form });
      if (res.ok) break;
      reason = `upstream_${res.status}`;
      console.error('stt', res.status, (await res.text()).slice(0, 200));
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      reason = String(e).includes('Timeout') ? 'timeout' : 'network';
    }
    res = undefined;
  }
  if (!res?.ok) return fail(reason, 502);
  const j = await res.json();
  return Response.json({ text: String(j.text || '').trim() }, { headers: { 'Cache-Control': 'no-store' } });
}
