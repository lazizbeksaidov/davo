// POST /api/agent — { messages: [{role, text}], workspace?: {kind, id, values} } → { reply, actions, source, lang, unavailable? }
import { CALCULATORS } from '../src/domain/calculators/index.js';
import { DOCUMENTS } from '../src/domain/documents.js';
import { asLang } from '../src/domain/lang.js';
import { answer, answerOffline, cleanTurns, type OpenTool } from '../src/server/answer.js';
import { allowUser, crossSite, LIMITS, proOrAdmin, sessionOf, spend, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

/** Mijoz yuborgan "ochiq vosita": faqat mavjud kalkulyator yoki hujjat, maydonlari ham faqat o'sha vositaniki */
function knownTool(ws: unknown): OpenTool | undefined {
  const w = ws as OpenTool | undefined;
  if (!w || typeof w !== 'object' || typeof w.id !== 'string') return undefined;
  const tool = w.kind === 'calculator' && Object.hasOwn(CALCULATORS, w.id) ? CALCULATORS[w.id] : w.kind === 'document' && Object.hasOwn(DOCUMENTS, w.id) ? DOCUMENTS[w.id] : undefined;
  if (!tool) return undefined;
  const allowed = new Set(tool.fields.map((f) => f.key));
  const values = Object.fromEntries(
    Object.entries(w.values && typeof w.values === 'object' ? w.values : {})
      .filter(([k, v]) => allowed.has(k) && (typeof v === 'string' || typeof v === 'number'))
      .map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 300) : v]),
  );
  return { kind: w.kind, id: w.id, values };
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (crossSite(req)) return json({ error: 'bad request' }, 400);
  // Limitdan oshgan so'rov bazaga hodisa yozmaydi: rad etilgan so'rovlar bepul rejadagi kunlik yozuv kvotasini yemasin
  if (!(await allowUser(req, LIMITS.agent))) return tooMany();
  let body: { messages?: unknown; workspace?: OpenTool; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);
  const messages = cleanTurns(body.messages);
  if (!messages.length || messages[messages.length - 1].role !== 'user') return json({ error: 'no user message' }, 400);
  const tool = knownTool(body.workspace);
  const lang = asLang(body.lang);
  // Obuna holati: ayrim vositalar (ta'til kalkulyatori) faqat PRO yoki admin uchun
  const tgId = sessionOf(req);
  const pro = tgId ? await proOrAdmin(tgId) : false;
  // Kunlik umumiy chegara faqat tekshiruvdan o'tgan savol uchun sanaladi: yaroqsiz so'rovlar hammaning javoblarini yemaydi
  const paid = await spend(req, { agent: 1 });
  // Chegara tugagan: «keyinroq urining» degan xato o'rniga pulsiz zaxira yo'l — kalkulyator va arizalar ochilaveradi
  if (paid !== 'ok') return json(answerOffline(messages, tool, lang, pro, paid));
  const out = await answer(messages, tool, lang, pro);
  recordEvent(out.source === 'llm' ? 'agent_request' : 'agent_fallback').catch(() => {});
  return json(out);
}
