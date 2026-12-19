// GET  /api/lawyers → { lawyers: [{ name, username, area, region }] } — admin tasdiqlagan advokatlar.
// GET  /api/lawyers?cabinet=1 → advokat kabineti (X-Davo-Session): 401 { error: 'session' } | 403 { error: 'not_lawyer', status } | 200 Cabinet
// POST /api/lawyers (JSON, X-Davo-Session):
//   { action: 'need', area?, region?, text?, lang? } → { ok: true, sent, again } — fuqaro so'rovi; again — so'rovi allaqachon bor, yangisi yuborilmadi
//   { action: 'take', id } → 200 { result: 'ok', lead } | 409 { result: 'taken' } | 403 { result: 'not_yours' | 'not_lawyer' } | 404 { result: 'gone' }
import { asLang } from '../src/domain/lang.js';
import { LAW_AREAS, lawyerAreaOf } from '../src/domain/lawyers.js';
import { getAccount } from '../src/server/billing.js';
import { acceptLead, submitLead } from '../src/server/lead-flow.js';
import { LEAD_TEXT_MAX, cabinetOf, toCabinetLead, type TakeResult } from '../src/server/leads.js';
import { lawyerStatus, listLawyers } from '../src/server/lawyers.js';
import { allow, clientIp, tooMany, type Limit } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';

let cache: { at: number; body: string } | undefined;

export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('cabinet') === '1') return cabinet(req);
  if (!(await allow(req, [{ name: 'lawyers-10m', max: 60, windowSec: 600, shared: false }]))) return tooMany();
  // Ro'yxat qisqa vaqt xotirada turadi (har so'rovda bazani o'qimaslik uchun); tasdiqlash yoki ro'yxatdan chiqarish 15–30 soniyada ko'rinadi
  if (!cache || Date.now() - cache.at > 15_000) {
    try {
      cache = { at: Date.now(), body: JSON.stringify({ lawyers: await listLawyers() }) };
    } catch (e) {
      // Baza javob bermadi: bo'sh ro'yxat keshlanmaydi — oldingi ro'yxat (bo'lsa) ko'rsatiladi, keyingi so'rov qayta urinadi
      console.error('lawyers list', String(e).slice(0, 160));
      return new Response(cache?.body ?? JSON.stringify({ lawyers: [] }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
  }
  return new Response(cache.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=15' } });
}

// ---------- kabinet va so'rovlar: faqat Telegram orqali kirgan foydalanuvchi ----------

/** Shaxsiy javoblar hech qayerda keshlanmaydi */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const sessionOf = (req: Request) => verifySession(req.headers.get('x-davo-session') || undefined);

/** Cheklov brauzer ID'siga emas, Telegram hisobiga bog'lanadi: ID'ni almashtirib chegaradan o'tib bo'lmaydi. true — limit oshdi. */
async function limited(req: Request, tgId: number, limit: Limit): Promise<boolean> {
  const asUser = new Request(req.url, { headers: { 'x-forwarded-for': clientIp(req), 'x-davo-uid': `tg-user-${tgId}` } });
  return !(await allow(asUser, [{ ...limit, shared: false }]));
}

async function cabinet(req: Request) {
  const tgId = sessionOf(req);
  if (!tgId) return json({ error: 'session' }, 401);
  if (await limited(req, tgId, { name: 'cabinet-10m', max: 60, windowSec: 600 })) return tooMany();
  try {
    const cab = await cabinetOf(tgId);
    if (cab) return json(cab);
    // Advokat emas yoki arizasi hali tasdiqlanmagan: ilova holatga qarab nima qilishni ko'rsatadi
    return json({ error: 'not_lawyer', status: (await lawyerStatus(tgId)) ?? null }, 403);
  } catch (e) {
    console.error('cabinet', String(e).slice(0, 200));
    return json({ error: 'unavailable' }, 503);
  }
}

interface Body {
  action?: unknown;
  area?: unknown;
  region?: unknown;
  text?: unknown;
  lang?: unknown;
  id?: unknown;
}

async function need(req: Request, tgId: number, body: Body) {
  if (await limited(req, tgId, { name: 'lead-need-10m', max: 6, windowSec: 600 })) return tooMany();
  // Ism va username so'rovdan emas, hisobdan olinadi: birovning nomidan so'rov yuborib bo'lmaydi
  const acc = (await getAccount(tgId).catch(() => undefined)) as { name?: string; username?: string | null; lang?: string } | undefined;
  // Ilova yo'nalish kalitini ham, yordamchi aytgan muammo sohasini ham ("qarz", "uy-joy") yuborishi mumkin
  const area = typeof body.area === 'string' ? (Object.hasOwn(LAW_AREAS, body.area) ? body.area : lawyerAreaOf(body.area)) : undefined;
  const r = await submitLead({
    tgId,
    name: acc?.name || 'Foydalanuvchi',
    username: acc?.username || null,
    area: area ?? null,
    region: typeof body.region === 'string' ? body.region : null,
    // Ortiqcha uzun matn shu yerda kesiladi; shaxsiy raqamlarni yashirish va yakuniy uzunlik — so'rov yaratilganda
    text: typeof body.text === 'string' ? body.text.slice(0, LEAD_TEXT_MAX * 4) : '',
    lang: asLang(body.lang) ?? asLang(acc?.lang) ?? 'uz',
  });
  if (r.fresh) await recordEvent('lawyer_request', { detail: r.lead.area ?? 'boshqa' }).catch(() => {});
  return json({ ok: true, sent: r.sent, again: !r.fresh });
}

const TAKE_STATUS: Record<TakeResult, number> = { ok: 200, taken: 409, not_yours: 403, not_lawyer: 403, gone: 404 };

async function take(req: Request, tgId: number, body: Body) {
  if (await limited(req, tgId, { name: 'lead-take-10m', max: 30, windowSec: 600 })) return tooMany();
  const r = await acceptLead(typeof body.id === 'string' ? body.id : '', tgId);
  // Mijoz kontakti faqat `ok` javobida: so'rovni shu advokatning o'zi qabul qilgan
  return json(r.result === 'ok' && r.lead ? { result: 'ok', lead: toCabinetLead(r.lead, tgId) } : { result: r.result }, TAKE_STATUS[r.result]);
}

export async function POST(req: Request) {
  // Faqat JSON: boshqa saytdagi oddiy forma bu manzilga so'rov yubora olmaydi
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return json({ error: 'type' }, 415);
  const tgId = sessionOf(req);
  if (!tgId) return json({ error: 'session' }, 401);
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);
  try {
    if (body.action === 'need') return await need(req, tgId, body);
    if (body.action === 'take') return await take(req, tgId, body);
  } catch (e) {
    console.error('lawyers api', String(e).slice(0, 200));
    return json({ error: 'unavailable' }, 503);
  }
  return json({ error: 'action' }, 400);
}
