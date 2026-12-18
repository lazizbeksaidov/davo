// POST /api/agent — { messages: [{role, text}], workspace?: {kind, id, values} } → { reply, actions, source }
import { fallbackAgent, SUBMIT_TO } from '../src/agent/fallback.js';
import { executeTool } from '../src/agent/tools.js';
import { maskPII } from '../src/server/pii.js';
import { runAgent, type ChatTurn } from '../src/server/llm.js';
import { allow, LIMITS, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';

const MAX_TURNS = 16;
const MAX_LEN = 2000;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!(await allow(req, LIMITS.agent))) {
    recordEvent('rate_limited', { detail: 'agent' }).catch(() => {});
    return tooMany();
  }
  let body: { messages?: ChatTurn[]; workspace?: { kind: string; id: string; values?: Record<string, unknown> } };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: maskPII(m.text.slice(0, MAX_LEN)) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') return json({ error: 'no user message' }, 400);

  const ws = body.workspace;
  const context = ws?.id
    ? `\n\nHozir ekranda ochiq: ${ws.kind} "${ws.id}", maydonlar: ${maskPII(JSON.stringify(ws.values || {})).slice(0, 1500)}. Yangi ma'lumot kelsa, shu vositani yangi qiymatlar bilan qayta chaqir.`
    : '';

  try {
    const out = await runAgent(messages, context, ws?.id);
    // Model "qayerga topshiraman" savoliga javob berib, xizmat oynasini ochmagan bo'lsa — kod ochadi
    const last = messages[messages.length - 1].text.toLowerCase();
    if (ws?.kind === 'document' && /qayer|topshir/.test(last) && !out.actions.some((a) => a.type === 'open_service')) {
      const r = executeTool('open_service', { id: SUBMIT_TO[ws.id] ?? 'e_sud' });
      if (r.action) out.actions.push(r.action);
    }
    if (!out.reply && !out.actions.length) throw new Error('empty');
    recordEvent('agent_request').catch(() => {});
    return json({ ...out, source: 'llm' });
  } catch (e) {
    console.error('agent llm failed:', String(e).slice(0, 300));
    recordEvent('agent_fallback').catch(() => {});
    const userText = messages.filter((m) => m.role === 'user').map((m) => m.text).join('. ');
    return json({ ...fallbackAgent(userText, messages[messages.length - 1].text, ws), source: 'fallback' });
  }
}
