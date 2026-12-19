// Admin statistikasi.
//   POST /api/stats { login, password } → { session, expiresAt }   — parol bilan kirish (12 soatlik sessiya)
//   GET  /api/stats → statistika, to'lovlar va umumiy hisobot. Kirish: X-Admin-Session (parol sessiyasi),
//        X-Davo-Session (Telegram'dagi admin) yoki X-Admin-Token (eski usul).
import { checkLogin, isAdminRequest, loginAllowed, loginConfigured, makeAdminSession } from '../src/server/admin-auth.js';
import { adminReport } from '../src/server/admin-stats.js';
import { billingSummary } from '../src/server/billing.js';
import { allow, tooMany } from '../src/server/ratelimit.js';
import { readStats } from '../src/server/store.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!loginConfigured()) return json({ error: 'not_configured' }, 503);
  if (!(await loginAllowed(req))) return tooMany();
  let body: { login?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  // Login yoki parol xato bo'lsa ham javob bir xil: qaysi biri noto'g'riligi aytilmaydi
  if (!body || typeof body !== 'object' || !checkLogin(body.login, body.password)) return json({ error: 'bad' }, 401);
  const s = makeAdminSession();
  return s ? json(s) : json({ error: 'not_configured' }, 503);
}

export async function GET(req: Request) {
  if (!(await allow(req, [{ name: 'stats-10m', max: 120, windowSec: 600, shared: false }]))) return new Response(null, { status: 429 });
  if (!(await isAdminRequest(req))) return json({ error: 'unauthorized' }, 401);
  try {
    const [stats, billing] = await Promise.all([readStats(14), billingSummary()]);
    const report = await adminReport({ stats, billing });
    // Chek fayllari ID'si panelga kerak emas
    const payments = billing.recent.map(({ fileId: _f, ...p }) => p);
    return json({ ...stats, billing: { ...billing, recent: payments }, report });
  } catch (e) {
    console.error('stats', String(e).slice(0, 200));
    return json({ error: 'stats failed' }, 500);
  }
}
