// POST /api/auth — Telegram orqali kirish.
// { widget: {...Login Widget ma'lumoti}, uid? } yoki { initData: "...", uid? } → { user, session }
// { action: 'me', session } → { pro, proUntil, admin, lawyer }. `lawyer` (user ichida ham) — advokat arizasining holati yoki null.
// Juda ko'p so'rov — 429: avval manzil va brauzer ID bo'yicha, kimligi tasdiqlangach — Telegram hisobi bo'yicha ham.
import { allow, clientIp, tooMany, type Limit } from '../src/server/ratelimit.js';
import { upsertAccount } from '../src/server/store.js';
import { adminIds, getAccount, isPro } from '../src/server/billing.js';
import { lawyerStatus, type LawyerStatus } from '../src/server/lawyers.js';
import { displayName, makeSession, telegramEnabled, verifyInitData, verifySession, verifyWidget } from '../src/server/telegram.js';
import { widgetWorks } from '../src/server/widget-check.js';

/** Advokat holati: ilova kabinetni shunga qarab ko'rsatadi. Baza xatosida null — kirish shu sabab to'xtab qolmaydi. */
const lawyerOf = (tgId: number): Promise<LawyerStatus | null> =>
  lawyerStatus(tgId).then(
    (s) => s ?? null,
    () => null,
  );

/** `me` — har chaqiruvda bazadan uchta o'qish; kirish — har safar bazaga yozuv. Ikkalasi bitta Telegram hisobiga 10 daqiqada shuncha marta. */
const ME_LIMIT: Limit = { name: 'auth-me-10m', max: 40, windowSec: 600 };
const SIGN_IN_LIMIT: Limit = { name: 'auth-in-10m', max: 12, windowSec: 600 };

/**
 * Brauzer ID'sini so'rov yuboruvchining o'zi tanlaydi — uni almashtirib birinchi chegaradan o'tish mumkin. Shuning uchun sessiya yoki
 * Telegram imzosi tekshirilgach hisob tasdiqlangan Telegram ID bo'yicha ham yuritiladi (faqat xotirada: bazaga yozuv qo'shilmaydi). true — limit oshdi.
 */
async function limited(req: Request, tgId: number, limit: Limit): Promise<boolean> {
  const asUser = new Request(req.url, { headers: { 'x-forwarded-for': clientIp(req), 'x-davo-uid': `tg-user-${tgId}` } });
  return !(await allow(asUser, [{ ...limit, shared: false }]));
}

export async function POST(req: Request) {
  // Bitta Wi-Fi'da (namoyish zali) ko'p odam ilovani birga ochadi: har ochilish — kirish va holat so'rovi. Manzil chegarasi shunga yetarli bo'lsin
  // (bitta brauzerga 60 ta, bitta manzilga 600 ta / 10 daqiqa); har bir Telegram hisobining o'z chegarasi pastda alohida turadi.
  if (!(await allow(req, [{ name: 'auth-10m', max: 60, windowSec: 600, shared: false }]))) return tooMany();
  if (!telegramEnabled()) return Response.json({ error: 'telegram not configured' }, { status: 503 });
  let body: { widget?: Record<string, unknown>; initData?: string; uid?: string; action?: string; session?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') return Response.json({ error: 'bad json' }, { status: 400 });
  if (body.action === 'widget') {
    // Saytdagi «Telegram orqali kirish» tugmasi shu manzilda ishlaydimi (BotFather'dagi domen sozlamasiga bog'liq)
    return Response.json({ ok: await widgetWorks(req) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (body.action === 'me') {
    // Obuna holatini yangilash (to'lov tasdiqlangach sayt buni o'zi ko'radi)
    const tgId = verifySession(body.session);
    if (!tgId) return Response.json({ error: 'session' }, { status: 401 });
    if (await limited(req, tgId, ME_LIMIT)) return tooMany();
    // Uchala o'qish birga ketadi: ilova har ochilganda shu so'rovni kutadi
    const [acc, admins, lawyer] = await Promise.all([getAccount(tgId).catch(() => undefined), adminIds().catch(() => [] as number[]), lawyerOf(tgId)]);
    // admin: sinovdagi vositalar (AI ariza, stenogramma) faqat adminlarga ochiq; ular PRO imkoniyatlarini ham ko'radi
    const admin = admins.includes(tgId);
    return Response.json({ pro: isPro(acc) || admin, proUntil: isPro(acc) ? acc!.proUntil : null, admin, lawyer }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const viaMiniApp = typeof body.initData === 'string';
  const user = viaMiniApp ? verifyInitData(body.initData!) : body.widget ? verifyWidget(body.widget) : null;
  if (!user) return Response.json({ error: "Telegram tasdig'i o'tmadi. Qaytadan urinib ko'ring." }, { status: 401 });
  if (await limited(req, user.id, SIGN_IN_LIMIT)) return tooMany();
  // Hisob yozilayotgan paytda o'qiladi: kirish shu sabab sekinlashmaydi
  const lawyer = lawyerOf(user.id);
  try {
    await upsertAccount(user, viaMiniApp ? 'miniapp' : 'widget', typeof body.uid === 'string' ? body.uid : undefined);
  } catch (e) {
    console.error('auth store', String(e).slice(0, 200));
  }
  return Response.json(
    { user: { id: user.id, name: displayName(user), username: user.username ?? null, lawyer: await lawyer }, session: makeSession(user.id) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
