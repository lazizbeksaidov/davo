// POST /api/auth — Telegram orqali kirish.
// { widget: {...Login Widget ma'lumoti}, uid? } yoki { initData: "...", uid? } → { user, session }
import { allow, tooMany } from '../src/server/ratelimit.js';
import { upsertAccount } from '../src/server/store.js';
import { adminIds, getAccount, isPro } from '../src/server/billing.js';
import { displayName, makeSession, telegramEnabled, verifyInitData, verifySession, verifyWidget } from '../src/server/telegram.js';

export async function POST(req: Request) {
  if (!(await allow(req, [{ name: 'auth-10m', max: 20, windowSec: 600, shared: false }]))) return tooMany();
  if (!telegramEnabled()) return Response.json({ error: 'telegram not configured' }, { status: 503 });
  let body: { widget?: Record<string, unknown>; initData?: string; uid?: string; action?: string; session?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') return Response.json({ error: 'bad json' }, { status: 400 });
  if (body.action === 'me') {
    // Obuna holatini yangilash (to'lov tasdiqlangach sayt buni o'zi ko'radi)
    const tgId = verifySession(body.session);
    if (!tgId) return Response.json({ error: 'session' }, { status: 401 });
    const acc = await getAccount(tgId).catch(() => undefined);
    // admin: sinovdagi vositalar (AI ariza, stenogramma) faqat adminlarga ochiq; ular PRO imkoniyatlarini ham ko'radi
    const admin = (await adminIds().catch(() => [] as number[])).includes(tgId);
    return Response.json({ pro: isPro(acc) || admin, proUntil: isPro(acc) ? acc!.proUntil : null, admin }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const viaMiniApp = typeof body.initData === 'string';
  const user = viaMiniApp ? verifyInitData(body.initData!) : body.widget ? verifyWidget(body.widget) : null;
  if (!user) return Response.json({ error: "Telegram tasdig'i o'tmadi. Qaytadan urinib ko'ring." }, { status: 401 });
  try {
    await upsertAccount(user, viaMiniApp ? 'miniapp' : 'widget', typeof body.uid === 'string' ? body.uid : undefined);
  } catch (e) {
    console.error('auth store', String(e).slice(0, 200));
  }
  return Response.json(
    { user: { id: user.id, name: displayName(user), username: user.username ?? null }, session: makeSession(user.id) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
