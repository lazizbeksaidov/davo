// POST /api/guide — { question, lang } → { guide }: lex.uz bilan solishtirilgan qadam-baqadam qo'llanma.
import { asLang, chatLang } from '../src/domain/lang.js';
import { researchGuide } from '../src/server/guide.js';
import { maskPII } from '../src/server/pii.js';
import { allow, LIMITS, tooMany, withinBudget } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.guide)) || !(await withinBudget('guide'))) return tooMany();
  let body: { question?: unknown; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);
  const question = typeof body.question === 'string' ? maskPII(body.question.trim().slice(0, 1500)) : '';
  if (question.length < 8) return json({ error: 'question' }, 400);
  const guide = await researchGuide(question, chatLang([question], asLang(body.lang)));
  recordEvent(guide ? 'guide' : 'guide_fail').catch(() => {});
  return guide ? json({ guide }) : json({ error: 'unavailable' }, 502);
}
