// POST /api/stt — audio (webm/mp4/wav) → { text }. ElevenLabs Scribe (o'zbek tili).
import { asLang } from '../src/domain/lang.js';
import { allow, LIMITS, tooMany, withinBudget } from '../src/server/ratelimit.js';
import { transcribe } from '../src/server/speech.js';
import { recordEvent } from '../src/server/store.js';

const MAX = 2 * 1024 * 1024; // 2 MB: bir-ikki daqiqalik nutq uchun yetarli, uzun audio bilan balansni yeb bo'lmaydi

// Nega tanilmaganini admin statistikada ko'rish uchun (audio va matn saqlanmaydi, faqat sabab kodi)
const fail = (reason: string, status: number) => {
  recordEvent('stt_fail', { detail: reason }).catch(() => {});
  return Response.json({ error: reason }, { status });
};

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.stt))) {
    recordEvent('stt_fail', { detail: 'rate_limit' }).catch(() => {});
    return tooMany();
  }
  if (!(await withinBudget('stt'))) return tooMany();
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1200) return fail('too_short', 400);
  if (audio.byteLength > MAX) return fail('too_large', 400);
  const r = await transcribe(audio, req.headers.get('content-type') || 'audio/webm', asLang(new URL(req.url).searchParams.get('lang')));
  if ('error' in r) return r.error === 'not_configured' ? Response.json({ error: 'stt not configured' }, { status: 503 }) : fail(r.error, 502);
  return Response.json({ text: r.text }, { headers: { 'Cache-Control': 'no-store' } });
}
