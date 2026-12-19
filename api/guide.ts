// POST /api/guide — { question, lang } → { guide }: lex.uz bilan solishtirilgan qadam-baqadam qo'llanma.
import { asLang, chatLang } from '../src/domain/lang.js';
import { researchGuide } from '../src/server/guide.js';
import { maskPII } from '../src/server/pii.js';
import { allowUser, crossSite, limitReached, LIMITS, spend, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (crossSite(req)) return json({ error: 'bad request' }, 400);
  if (!(await allowUser(req, LIMITS.guide))) return tooMany();
  let body: { question?: unknown; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);
  const question = typeof body.question === 'string' ? maskPII(body.question.trim().slice(0, 1500)) : '';
  if (question.length < 8) return json({ error: 'question' }, 400);
  const lang = chatLang([question], asLang(body.lang));
  // Kunlik umumiy chegara faqat tekshiruvdan o'tgan savol uchun sanaladi: bo'sh so'rovlar qo'llanmani hammaga o'chirib qo'ya olmaydi
  const paid = await spend(req, { guide: 1 });
  if (paid !== 'ok') return limitReached(paid, lang);
  // Kunlik hisob bitta qo'llanma sanadi: manbasiz natija bo'lsa ham ikkinchi qidiruv qilinmaydi (bot ham shunday)
  const guide = await researchGuide(question, lang, { retry: false });
  recordEvent(guide ? 'guide' : 'guide_fail').catch(() => {});
  return guide ? json({ guide }) : json({ error: 'unavailable' }, 502);
}
