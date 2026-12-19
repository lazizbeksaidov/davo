// POST /api/stt — audio (webm/mp4/wav) → { text }. ElevenLabs Scribe (o'zbek tili).
import { asLang } from '../src/domain/lang.js';
import { allowUser, crossSite, limitReached, LIMITS, spend, tooMany } from '../src/server/ratelimit.js';
import { transcribe } from '../src/server/speech.js';
import { recordEvent } from '../src/server/store.js';

// Ilova ko'pi bilan 30 soniya yozadi. Tanish xizmati audio uzunligi uchun haq oladi: 2 MB lik fayl 15 daqiqadan uzun yozuv
// bo'lishi mumkin edi — chaqiruvlar soni bir xil, sarf esa o'nlab baravar ko'p. Shuning uchun hajm 30 soniyaga yetadigan qilib qisilgan.
const MAX = 700 * 1024;
// iPhone (Safari, Telegram Mini App) MP4/AAC yozadi va bitreyti baland bo'lishi mumkin (192 kbit/s da 30 soniya ≈ 740 KB).
// Unga joy biroz kengroq: aks holda shovqinli zalda oxirigacha (30 soniya) yozilgan savollar rad etilardi.
const MAX_MP4 = 900 * 1024;

/** MP4 konteyneri: 4-baytdan «ftyp» */
const isMp4 = (b: Uint8Array) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;

// Nega tanilmaganini admin statistikada ko'rish uchun (audio va matn saqlanmaydi, faqat sabab kodi)
const fail = (reason: string, status: number) => {
  recordEvent('stt_fail', { detail: reason }).catch(() => {});
  return Response.json({ error: reason }, { status });
};

export async function POST(req: Request) {
  if (crossSite(req)) return Response.json({ error: 'bad request' }, { status: 400 });
  // Limitdan oshgan so'rov bazaga hodisa yozmaydi: rad etilgan so'rovlar bepul rejadagi kunlik yozuv kvotasini yemasin
  if (!(await allowUser(req, LIMITS.stt))) return tooMany();
  // Hajmi oldindan aytilgan katta fayl o'qilmasdan rad etiladi
  if (Number(req.headers.get('content-length')) > MAX_MP4) return fail('too_large', 400);
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1200) return fail('too_short', 400);
  if (audio.byteLength > (isMp4(new Uint8Array(audio, 0, 8)) ? MAX_MP4 : MAX)) return fail('too_large', 400);
  const lang = asLang(new URL(req.url).searchParams.get('lang'));
  // Kunlik chegara faqat tekshiruvdan o'tgan yozuv uchun sanaladi: bo'sh so'rovlar hammaning nutq tanishini o'chirib qo'ya olmaydi
  const paid = await spend(req, { stt: 1 });
  if (paid !== 'ok') return limitReached(paid, lang);
  const r = await transcribe(audio, req.headers.get('content-type') || 'audio/webm', lang);
  if ('error' in r) return r.error === 'not_configured' ? Response.json({ error: 'stt not configured' }, { status: 503 }) : fail(r.error, 502);
  return Response.json({ text: r.text }, { headers: { 'Cache-Control': 'no-store' } });
}
