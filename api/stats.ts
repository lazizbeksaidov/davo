// GET /api/stats — admin statistika. Sarlavhada X-Admin-Token = ADMIN_TOKEN bo'lishi shart.
// ?public=1 — hamma ko'ra oladigan qisqa raqamlar (bosh sahifa uchun).
import { timingSafeEqual } from 'node:crypto';
import { billingSummary } from '../src/server/billing.js';
import { readStats } from '../src/server/store.js';
import { allow } from '../src/server/ratelimit.js';

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: Request) {
  if (!(await allow(req, [{ name: 'stats-10m', max: 60, windowSec: 600, shared: false }]))) return new Response(null, { status: 429 });
  const url = new URL(req.url);
  if (url.searchParams.get('public') === '1') {
    const s = await readStats(1).catch(() => null);
    return Response.json({ users: s?.totalUsers ?? 0 }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  }
  const token = process.env.ADMIN_TOKEN || '';
  const given = req.headers.get('x-admin-token') || '';
  if (!token || !same(given, token)) return Response.json({ error: 'unauthorized' }, { status: 401 });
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
