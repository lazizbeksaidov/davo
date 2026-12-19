// POST /api/analyze?lang=uz — tanasi: hujjat fayli (rasm yoki PDF) yoki matn (text/plain).
// → { analysis, pro }. Bepul tarifda tahlilning bir qismi qulflangan holda qaytadi (server tomonda kesiladi).
import { lockAnalysis } from '../src/domain/analysis.js';
import { asLang } from '../src/domain/lang.js';
import { ANALYZE_MAX_BYTES, analyzeDocument, sniffMime, tooBig } from '../src/server/analyze.js';
import { allowUser, crossSite, limitReached, LIMITS, proOrAdmin, sessionOf, spend, tooMany } from '../src/server/ratelimit.js';
import { recordEvent, touchAccount } from '../src/server/store.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (crossSite(req)) return json({ error: 'bad request' }, 400);
  if (!(await allowUser(req, LIMITS.analyze))) return tooMany();
  const lang = asLang(new URL(req.url).searchParams.get('lang')) ?? 'uz';
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  // Hajmi oldindan aytilgan katta fayl o'qilmasdan rad etiladi
  if (Number(req.headers.get('content-length')) > ANALYZE_MAX_BYTES) return json({ error: 'size' }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > ANALYZE_MAX_BYTES) return json({ error: 'size' }, 413);

  let input: Parameters<typeof analyzeDocument>[0];
  if (type === 'text/plain') {
    const text = new TextDecoder().decode(bytes).trim();
    if (text.length < 80) return json({ error: 'short' }, 400);
    input = { text };
  } else {
    // Sarlavhaga emas, faylning o'ziga qaraymiz
    const mime = sniffMime(bytes);
    if (!mime) return json({ error: 'type' }, 415);
    // PDF uchun chegara torroq (1,5 MB, 20 sahifa): model har sahifasi uchun haq oladi. `reason` — aniq sabab (ilova matni uchun)
    const big = tooBig(bytes, mime);
    if (big) return json({ error: 'size', reason: big === 'pages' ? 'pdf_pages' : 'pdf_size' }, 413);
    input = { bytes, mime };
  }

  // Kunlik umumiy chegara faqat tekshiruvdan o'tgan hujjat uchun sanaladi: yaroqsiz fayllar hammaning tahlillarini yemaydi
  const paid = await spend(req, { analyze: 1 });
  if (paid !== 'ok') return limitReached(paid, lang);
  const tgId = sessionOf(req);
  const pro = tgId ? await proOrAdmin(tgId) : false;
  const result = await analyzeDocument(input, lang);
  if (result === 'not_document') return json({ error: 'not_document' }, 422);
  recordEvent(result ? 'analyze' : 'analyze_fail', { detail: pro ? 'pro' : 'free' }).catch(() => {});
  if (!result) return json({ error: 'failed' }, 502);
  if (tgId) touchAccount(tgId).catch(() => {});
  return json({ analysis: pro ? result : lockAnalysis(result), pro });
}
