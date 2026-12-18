// GET /api/stats — admin statistika. Sarlavhada X-Admin-Token = ADMIN_TOKEN bo'lishi shart.
import { billingSummary } from '../src/server/billing.js';
import { readStats } from '../src/server/store.js';
import { allow } from '../src/server/ratelimit.js';
import { safeEq } from '../src/server/telegram.js';

export async function GET(req: Request) {
  if (!(await allow(req, [{ name: 'stats-10m', max: 60, windowSec: 600, shared: false }]))) return new Response(null, { status: 429 });
  const token = process.env.ADMIN_TOKEN || '';
  const given = req.headers.get('x-admin-token') || '';
  if (!token || !safeEq(given, token)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const [stats, billing] = await Promise.all([readStats(14), billingSummary()]);
    // Chek fayllari ID'si panelga kerak emas
    const payments = billing.recent.map(({ fileId: _f, ...p }) => p);
    return Response.json({ ...stats, billing: { ...billing, recent: payments } }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('stats', String(e).slice(0, 200));
    return Response.json({ error: 'stats failed' }, { status: 500 });
  }
}
