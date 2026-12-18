// POST /api/auth — Telegram orqali kirish.
// { widget: {...Login Widget ma'lumoti}, uid? } yoki { initData: "...", uid? } → { user, session }
import { allow, tooMany } from '../src/server/ratelimit.js';
import { upsertAccount } from '../src/server/store.js';
import { displayName, makeSession, telegramEnabled, verifyInitData, verifyWidget } from '../src/server/telegram.js';

export async function POST(req: Request) {
  if (!(await allow(req, [{ name: 'auth-10m', max: 20, windowSec: 600, shared: false }]))) return tooMany();
  if (!telegramEnabled()) return Response.json({ error: 'telegram not configured' }, { status: 503 });
  let body: { widget?: Record<string, unknown>; initData?: string; uid?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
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
