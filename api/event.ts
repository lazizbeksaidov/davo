// POST /api/event — { uid, type, detail? }. Faqat anonim hisoblagichlar; matn va shaxsiy ma'lumot qabul qilinmaydi.
import { EVENT_TYPES, recordEvent, touchUser, type EventType } from '../src/server/store.js';
import { allow } from '../src/server/ratelimit.js';

const CLIENT_EVENTS = new Set<EventType>(['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request']);

export async function POST(req: Request) {
  if (!(await allow(req, [{ name: 'event-10m', max: 120, windowSec: 600 }]))) return new Response(null, { status: 429 });
  let body: { uid?: string; type?: string; detail?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const type = body.type as EventType;
  if (!EVENT_TYPES.includes(type) || !CLIENT_EVENTS.has(type)) return new Response(null, { status: 400 });
  const uid = typeof body.uid === 'string' ? body.uid : undefined;
  const detail = typeof body.detail === 'string' ? body.detail.slice(0, 40) : undefined;
  try {
    if (type === 'visit' && uid) await touchUser(uid);
    await recordEvent(type, { uid, detail });
  } catch (e) {
    console.error('event', String(e).slice(0, 200));
  }
  return new Response(null, { status: 204 });
}
