// POST /api/event — { uid, type, detail? }. Faqat anonim hisoblagichlar; matn va shaxsiy ma'lumot qabul qilinmaydi.
import { EVENT_TYPES, recordEvent, setAccountRole, touchAccount, touchUser, type EventType } from '../src/server/store.js';
import { allow } from '../src/server/ratelimit.js';
import { CALCULATORS } from '../src/domain/calculators/index.js';
import { DOCUMENTS } from '../src/domain/documents.js';
import { PROBLEM_AREAS } from '../src/domain/lawyers.js';
import { SERVICES } from '../src/domain/services.js';
import { verifySession } from '../src/server/telegram.js';

const CLIENT_EVENTS = new Set<EventType>(['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request', 'onboard']);
const ROLES = new Set(['citizen', 'lawyer', 'business']);
// Statistikada faqat shu nomlar bo'yicha hisob yuritiladi; boshqa har qanday matn tashlab yuboriladi
const DETAILS = new Set<string>([...Object.keys(CALCULATORS), ...Object.keys(DOCUMENTS), ...Object.keys(SERVICES), ...Object.keys(SERVICES).map((k) => `${k}_link`), ...ROLES, 'guide', 'analysis', 'live', ...PROBLEM_AREAS, "iste'molchi"]);

export async function POST(req: Request) {
  if (!(await allow(req, [{ name: 'event-10m', max: 120, windowSec: 600, shared: false }]))) return new Response(null, { status: 429 });
  let body: { uid?: string; type?: string; detail?: string; session?: string };
  try {
    body = await req.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!body || typeof body !== 'object') return new Response(null, { status: 400 });
  const type = body.type as EventType;
  if (!EVENT_TYPES.includes(type) || !CLIENT_EVENTS.has(type)) return new Response(null, { status: 400 });
  const uid = typeof body.uid === 'string' ? body.uid : undefined;
  const raw = typeof body.detail === 'string' ? body.detail.slice(0, 40) : undefined;
  const norm = raw?.trim().toLowerCase().replace(/[‘’ʻ`]/g, "'");
  const detail = norm && DETAILS.has(norm) ? norm : raw && DETAILS.has(raw) ? raw : type === 'lawyer_request' ? 'boshqa' : undefined;
  try {
    if (type === 'visit' && uid) await touchUser(uid);
    await recordEvent(type, { uid, detail });
    const tgId = verifySession(body.session);
    if (tgId && type !== 'visit') await touchAccount(tgId);
    if (tgId && type === 'onboard' && detail && ROLES.has(detail)) await setAccountRole(tgId, detail);
  } catch (e) {
    console.error('event', String(e).slice(0, 200));
  }
  return new Response(null, { status: 204 });
}
