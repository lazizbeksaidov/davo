// POST /api/tts — { text, lang? } → audio/mpeg (oqim). ElevenLabs, "Amaki" ovozi.
import { asLang } from '../src/domain/lang.js';
import { allowUser, crossSite, limitReached, LIMITS, spend, tooMany } from '../src/server/ratelimit.js';
import { synthesize } from '../src/server/speech.js';

// Davo javobi 1–3 qisqa gap; ElevenLabs har belgi uchun haq oladi, shuning uchun uzun matn o'qitilmaydi
const TTS_MAX_CHARS = 600;
/** Bundan uzun so'rov umuman qabul qilinmaydi (ilova javob matnini to'liq yuboradi; undan uzuni — buzilgan so'rov) */
const TTS_MAX_INPUT = 6000;

/**
 * Uzun javob rad etilmaydi (aks holda odam hech narsa eshitmasdi): birinchi 600 belgigacha, gap oxirida kesiladi.
 * Haq ham kesilgan uzunlik bo'yicha olinadi.
 */
export function speakable(text: string, max = TTS_MAX_CHARS): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  // Ro'yxat raqami («3.») gap oxiri emas: aks holda o'qiladigan matn «… 2. Sudga topshiring. 3.» bilan tugardi
  const ends = [...head.matchAll(/[.!?…](?=\s|$)/g)].filter((m) => !/(?:^|\s)\d{1,2}$/.test(head.slice(0, m.index))).map((m) => m.index! + 1);
  const cut = ends.length && ends[ends.length - 1] >= max / 3 ? ends[ends.length - 1] : head.lastIndexOf(' ') > max / 2 ? head.lastIndexOf(' ') : max;
  return head.slice(0, cut).trim();
}

export async function POST(req: Request) {
  if (crossSite(req)) return Response.json({ error: 'bad request' }, { status: 400 });
  if (!(await allowUser(req, LIMITS.tts))) return tooMany();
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
  if (!text || text.length > TTS_MAX_INPUT) return Response.json({ error: `text 1..${TTS_MAX_INPUT}` }, { status: 400 });
  text = speakable(text);
  // Kunlik chegara tekshiruvdan o'tgan matn uchun va belgilar soni bo'yicha sanaladi: bo'sh so'rovlar bilan ovozni hammaga
  // o'chirib qo'yib bo'lmaydi, uzun matnlar bilan esa balansni chaqiruvlar soni ko'rsatganidan tezroq tugatib bo'lmaydi
  const paid = await spend(req, { tts: 1, ttsChars: text.length });
  if (paid !== 'ok') return limitReached(paid, asLang(lang));
  const res = await synthesize(text, undefined, undefined, asLang(lang));
  if (!res) return Response.json({ error: 'tts failed' }, { status: 502 });
  return new Response(res.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
}
