// POST /api/analyze?lang=uz — tanasi: hujjat fayli (rasm yoki PDF) yoki matn (text/plain).
// → { analysis, pro }. Bepul tarifda tahlilning bir qismi qulflangan holda qaytadi (server tomonda kesiladi).
import { lockAnalysis } from '../src/domain/analysis.js';
import { asLang } from '../src/domain/lang.js';
import { ANALYZE_MAX_BYTES, analyzeDocument, sniffMime } from '../src/server/analyze.js';
import { getAccount, hasPro } from '../src/server/billing.js';
import { allow, LIMITS, tooMany, withinBudget } from '../src/server/ratelimit.js';
import { recordEvent, touchAccount } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.analyze)) || !(await withinBudget('analyze'))) return tooMany();
  const lang = asLang(new URL(req.url).searchParams.get('lang')) ?? 'uz';
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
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
    input = { bytes, mime };
  }

  const tgId = verifySession(req.headers.get('x-davo-session') || undefined);
  const pro = tgId ? await hasPro(tgId, await getAccount(tgId).catch(() => undefined)) : false;
  const result = await analyzeDocument(input, lang);
  if (result === 'not_document') return json({ error: 'not_document' }, 422);
  recordEvent(result ? 'analyze' : 'analyze_fail', { detail: pro ? 'pro' : 'free' }).catch(() => {});
  if (!result) return json({ error: 'failed' }, 502);
  if (tgId) touchAccount(tgId).catch(() => {});
  return json({ analysis: pro ? result : lockAnalysis(result), pro });
}
