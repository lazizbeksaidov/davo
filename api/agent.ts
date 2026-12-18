// POST /api/agent — { messages: [{role, text}], workspace?: {kind, id, values} } → { reply, actions, source }
import { asLang } from '../src/domain/lang.js';
import { answer, cleanTurns, type OpenTool } from '../src/server/answer.js';
import { allow, LIMITS, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.agent))) {
    recordEvent('rate_limited', { detail: 'agent' }).catch(() => {});
    return tooMany();
  }
  let body: { messages?: unknown; workspace?: OpenTool; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const messages = cleanTurns(body.messages);
  if (!messages.length || messages[messages.length - 1].role !== 'user') return json({ error: 'no user message' }, 400);
  const out = await answer(messages, body.workspace, asLang(body.lang));
  recordEvent(out.source === 'llm' ? 'agent_request' : 'agent_fallback').catch(() => {});
  return json(out);
}
