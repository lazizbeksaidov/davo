// GET  /api/lawyers → { lawyers: [{ name, username, area, region, verified?: true, firm? }] } — ro'yxatdagi advokatlar, reyestr bo'yicha
//      tasdiqlanganlari oldin (verified — Adliya vazirligi reyestri bo'yicha tasdiqlangan, ism reyestrdan; firm — reyestrdagi tuzilma, bo'lsa).
//      Telefon, litsenziya raqami va reyestr yozuvi hech qachon chiqmaydi | 503 { error: 'unavailable' } — baza javob bermadi va oldingi ro'yxat yo'q.
// GET  /api/lawyers?cabinet=1 → advokat kabineti (X-Davo-Session): 401 { error: 'session' } | 403 { error: 'not_lawyer', status } | 200 Cabinet
//      (profile: verified, hidden — ochiq ro'yxatda ko'rinmaydi, review — admin qarori kutilyapti; tasdiqlanganda fullName, firm, licType, since)
// POST /api/lawyers (JSON, X-Davo-Session):
//   { action: 'need', area?, region?, text?, lang? } → { ok: true, sent, again } — fuqaro so'rovi; again — so'rovi allaqachon bor, yangisi yuborilmadi.
//     region kaliti bor bo'lsa — aynan o'sha: LAW_REGIONS dan biri yoki «hudud farqi yo'q» (null, '' va ro'yxatda yo'q qiymat — hududsiz).
//     Kalitning o'zi yo'q bo'lsa (hudud yubormaydigan eski ilova) — hisobda saqlangan hudud (/api/auth, action: 'region'), u ham bo'lmasa hududsiz
//   { action: 'take', id } → 200 { result: 'ok', lead } | 409 { result: 'taken' } | 403 { result: 'not_yours' | 'not_lawyer' | 'hidden' } | 404 { result: 'gone' }
//                            | 429 { result: 'limit' } — advokat bugun kunlik chegaradagi so'rovlarni qabul qilib bo'lgan
import { asLang } from '../src/domain/lang.js';
import { LAW_AREAS, lawyerAreaOf, regionKey, type LawyerCard } from '../src/domain/lawyers.js';
import { getAccount } from '../src/server/billing.js';
import { acceptLead, submitLead } from '../src/server/lead-flow.js';
import { LEAD_TEXT_MAX, cabinetOf, toCabinetLead, type TakeResult } from '../src/server/leads.js';
import { lawyerStatus, listLawyers } from '../src/server/lawyers.js';
import { allow, clientIp, tooMany, type Limit } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';

/** Shaxsiy va xato javoblari hech qayerda keshlanmaydi */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

// ---------- ochiq ro'yxat ----------

/**
 * Ro'yxat shuncha vaqt xotirada turadi, CDN ham shuncha saqlaydi (s-maxage): har o'qish — har bir advokat uchun bitta baza o'qishi,
 * bepul rejada esa kuniga 50 ming. Ro'yxatga qo'shilish yoki undan chiqarish 1–2 daqiqada ko'rinadi.
 */
const LIST_TTL_MS = 60_000;
/** Yangisi o'qilayotganda kutmasdan beriladigan oldingi ro'yxat bundan eski bo'lmaydi: ro'yxatdan chiqarilgan advokat uzoq ko'rinib qolmasin */
const STALE_OK_MS = 5 * 60_000;
let cache: { at: number; body: string } | undefined;
/** Hozir ketayotgan o'qish: bir vaqtda kelgan so'rovlar bazaga alohida-alohida bormaydi, shu bittasidan foydalanadi */
let reading: Promise<string | null> | undefined;

/**
 * Ochiq kartochka — faqat ruxsat etilgan maydonlar, bittalab: listLawyers kelajakda ortiqcha maydon (telefon, reg) qaytarsa ham
 * u hamma ko'radigan va CDN saqlaydigan javobga tushmaydi.
 */
const card = (l: LawyerCard): LawyerCard => ({
  name: l.name,
  username: l.username,
  area: l.area,
  region: l.region,
  ...(l.verified === true ? { verified: true } : {}),
  ...(l.verified === true && typeof l.firm === 'string' && l.firm ? { firm: l.firm } : {}),
});

/** Ro'yxatni bazadan o'qib, xotiraga qo'yadi. Baza javob bermasa — null: bo'sh ro'yxat keshlanmaydi, oldingisi (bo'lsa) joyida qoladi. */
function readList(): Promise<string | null> {
  return (reading ??= listLawyers()
    .then(
      (lawyers) => (cache = { at: Date.now(), body: JSON.stringify({ lawyers: lawyers.map(card) }) }).body,
      (e) => {
        console.error('lawyers list', String(e).slice(0, 160));
        return null;
      },
    )
    .finally(() => {
      reading = undefined;
    }));
}

/** fresh — hozirgina o'qilgan yoki muddati o'tmagan ro'yxat: uni CDN ham saqlaydi. Eskirgan ro'yxat CDN'ga qo'yilmaydi. */
const listResponse = (body: string, fresh: boolean) =>
  new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': fresh ? `public, max-age=0, s-maxage=${LIST_TTL_MS / 1000}` : 'no-store' } });

export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get('cabinet') === '1') return cabinet(req);
  if (!(await allow(req, [{ name: 'lawyers-10m', max: 60, windowSec: 600, shared: false }]))) return tooMany();
  const age = cache ? Date.now() - cache.at : Infinity;
  if (cache && age <= LIST_TTL_MS) return listResponse(cache.body, true);
  // Ro'yxat eskirgan va uni boshqa so'rov allaqachon yangilayapti: bu so'rov kutmaydi, oldingi ro'yxatni oladi
  if (cache && reading && age <= STALE_OK_MS) return listResponse(cache.body, false);
  // Birinchi kelgan so'rov o'qishni boshlaydi va o'zi kutadi (javobdan keyin qolgan ish serverda to'xtab qolishi mumkin)
  const body = await readList();
  if (body !== null) return listResponse(body, true);
  // Baza javob bermadi: oldingi ro'yxat (bo'lsa) ko'rsatiladi, keyingi so'rov qayta urinadi.
  // Oldingisi yo'q bo'lsa — xato: ilova «hali advokat yo'q» demaydi, «yuklab bo'lmadi» deydi.
  return cache ? listResponse(cache.body, false) : json({ error: 'unavailable' }, 503);
}

// ---------- kabinet va so'rovlar: faqat Telegram orqali kirgan foydalanuvchi ----------

const sessionOf = (req: Request) => verifySession(req.headers.get('x-davo-session') || undefined);

/** Cheklov brauzer ID'siga emas, Telegram hisobiga bog'lanadi: ID'ni almashtirib chegaradan o'tib bo'lmaydi. true — limit oshdi. */
async function limited(req: Request, tgId: number, limit: Limit): Promise<boolean> {
  const asUser = new Request(req.url, { headers: { 'x-forwarded-for': clientIp(req), 'x-davo-uid': `tg-user-${tgId}` } });
  return !(await allow(asUser, [{ ...limit, shared: false }]));
}

async function cabinet(req: Request) {
  const tgId = sessionOf(req);
  if (!tgId) return json({ error: 'session' }, 401);
  // Har ochilish — bazadan 40 tagacha so'rov o'qiladi. Ilova 10 daqiqada o'zi 5 marta yangilaydi (cabinet/logic.ts, REFRESH_MS);
  // qolgani — «Yangilash» tugmasi va qabul qilishdan keyingi o'qishlar uchun. Ortig'i kunlik bepul o'qishlarni yeb qo'ymasin.
  if (await limited(req, tgId, { name: 'cabinet-10m', max: 20, windowSec: 600 })) return tooMany();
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
  const acc = (await getAccount(tgId).catch(() => undefined)) as { name?: string; username?: string | null; langPick?: unknown; region?: unknown } | undefined;
  // Ilova yo'nalish kalitini ham, yordamchi aytgan muammo sohasini ham ("qarz", "uy-joy") yuborishi mumkin
  const area = typeof body.area === 'string' ? (Object.hasOwn(LAW_AREAS, body.area) ? body.area : lawyerAreaOf(body.area)) : undefined;
  const r = await submitLead({
    tgId,
    name: acc?.name || 'Foydalanuvchi',
    username: acc?.username || null,
    area: area ?? null,
    // Ilova hududni yuborgan bo'lsa — fuqaro shu so'rov uchun tanlagani: boshqa hudud yoki «farqi yo'q» (null). Saqlangan hudud bu yerda
    // qo'shilmaydi, aks holda hududi saqlangan odam hech qachon hududsiz so'rov yubora olmasdi. Kalitni umuman yubormaydigan eski ilova —
    // hisobda saqlangani bilan
    region: Object.hasOwn(body, 'region') ? regionKey(body.region) : regionKey(acc?.region),
    // Ortiqcha uzun matn shu yerda kesiladi; shaxsiy raqamlarni yashirish va yakuniy uzunlik — so'rov yaratilganda
    text: typeof body.text === 'string' ? body.text.slice(0, LEAD_TEXT_MAX * 4) : '',
    // Til so'rovda kelmasa — odamning o'zi tanlagani (langPick). Hisobdagi `lang` da Telegram ilovasi tilidan qolgan eski qiymat bo'lishi mumkin
    lang: asLang(body.lang) ?? asLang(acc?.langPick) ?? 'uz',
  });
  if (r.fresh) await recordEvent('lawyer_request', { detail: r.lead.area ?? 'boshqa' }).catch(() => {});
  return json({ ok: true, sent: r.sent, again: !r.fresh });
}

/** limit — kunlik chegara: 429, lekin tanasida `result` bor — ilova uni «juda tez-tez bosildi» javobidan (unda `error`) ajratadi */
const TAKE_STATUS: Record<TakeResult, number> = { ok: 200, taken: 409, not_yours: 403, not_lawyer: 403, hidden: 403, gone: 404, limit: 429 };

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
