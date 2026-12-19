// Admin statistikasi.
//   POST /api/stats { login, password } yoki { initData } → { session, expiresAt } — 12 soatlik admin sessiyasi
//        (parol bilan yoki botdagi «To'liq panel» tugmasi ochgan Mini App ma'lumoti bilan)
//   GET  /api/stats[?present=0][&rows=0][&fresh=1] → statistika, to'lovlar va umumiy hisobot. Kirish: X-Admin-Session.
//        present=0 — ism va loginlar ochiq (odatda yashirin); rows=0 — jadvallarsiz yengil javob (avtomatik yangilanish uchun);
//        fresh=1 — 30 soniyalik keshni chetlab o'tadi («Yangilash» tugmasi).
import { adminFromInitData, checkLogin, loginAllowed, loginConfigured, makeAdminSession, verifyAdminSession } from '../src/server/admin-auth.js';
import { adminReport, questionsOf } from '../src/server/admin-stats.js';
import { adminIds, billingSummary } from '../src/server/billing.js';
import { allow, clientIp, tooMany } from '../src/server/ratelimit.js';
import { readStats } from '../src/server/store.js';
import { tg } from '../src/server/telegram.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

/** Parol bilan kirilganda adminlarga botda xabar boradi: begona kirish sezilmay qolmasin */
async function notifyLogin(req: Request) {
  const when = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
  const text = `🔐 <b>Admin panelga parol bilan kirildi</b>\n${when} (Toshkent) · manzil ${clientIp(req).replace(/[^0-9a-f:.]/gi, '')}\n\nSiz bo'lmasangiz, parolni almashtiring: node scripts/set-admin-login.mjs — eski sessiyalar shu zahoti bekor bo'ladi.`;
  for (const id of await adminIds().catch(() => [] as number[])) await tg('sendMessage', { chat_id: id, text, parse_mode: 'HTML' }).catch(() => {});
}

export async function POST(req: Request) {
  // Faqat o'z sahifamizdan kelgan JSON so'rov: boshqa saytdagi skript brauzer orqali urinish yubora olmaydi
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const site = req.headers.get('sec-fetch-site');
  if (type !== 'application/json' || (site && site !== 'same-origin' && site !== 'none')) return json({ error: 'bad request' }, 400);
  // Arzon to'siq: shu serverning xotirasida, bazaga bormasdan
  if (!(await allow(req, [{ name: 'adm-login-mem', max: 30, windowSec: 600, shared: false }]))) return tooMany();
  let body: { login?: unknown; password?: unknown; initData?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);

  if (typeof body.initData === 'string') {
    // Telegram imzosi tekshiriladi: soxta ma'lumot bazaga bormasdan rad etiladi
    const who = await adminFromInitData(body.initData);
    if (who === 'not_admin') return json({ error: 'not_admin' }, 403);
    if (who !== 'ok') return json({ error: who }, 401);
    const s = makeAdminSession();
    return s ? json(s) : json({ error: 'not_configured' }, 503);
  }

  if (typeof body.login !== 'string' || typeof body.password !== 'string' || !body.login.trim() || !body.password) return json({ error: 'bad' }, 400);
  if (!loginConfigured()) return json({ error: 'not_configured' }, 503);
  if (!(await loginAllowed(req))) return tooMany();
  // Login yoki parol xato bo'lsa ham javob bir xil: qaysi biri noto'g'riligi aytilmaydi
  if (!checkLogin(body.login, body.password)) return json({ error: 'bad' }, 401);
  const s = makeAdminSession();
  if (!s) return json({ error: 'not_configured' }, 503);
  await notifyLogin(req);
  return json(s);
}

const hide = (s: string) => (s ? `${[...s][0]}•••` : '');

/** Tayyor javob shu serverda 30 soniya saqlanadi: ochiq turgan panel bazani qayta-qayta o'qimaydi */
const cache = new Map<string, { at: number; body: unknown }>();
const CACHE_MS = 30_000;

async function build(present: boolean, rows: boolean) {
  const [stats, billing] = await Promise.all([readStats(14, { accounts: rows ? 50 : 0 }), billingSummary()]);
  const report = await adminReport({ stats, billing });
  // Grafik uchun kunlik sonlar: xom hodisalar emas, tayyor ko'rsatkichlar
  const days = stats.days.map((d) => ({ date: d.date, newUsers: d.newUsers, activeUsers: d.activeUsers, voiceSec: d.voiceSec, questions: questionsOf(d), tools: d.events?.tool_open || 0 }));
  const base = { enabled: stats.enabled, days, registered: stats.registered, report };
  if (!rows) return base;
  // Panelga faqat jadvalda ko'rinadigan maydonlar boradi; taqdimot rejimida ism va loginlar serverning o'zida yashiriladi
  const accounts = stats.accounts.map((a, i) => (present ? { ...a, id: i + 1, name: hide(a.name), username: null } : a));
  const recent = billing.recent.map((p) => ({ id: present ? `…${p.id.slice(-4)}` : p.id, name: present ? hide(p.name) : p.name, username: present ? null : p.username, amount: p.amount, status: p.status, createdAt: p.createdAt }));
  return { ...base, accounts, billing: { recent } };
}

export async function GET(req: Request) {
  // Begona so'rov bazaga bormasdan rad etiladi; ochiq paneli bor admin esa umumiy cheklovga tushmaydi
  if (!verifyAdminSession(req.headers.get('x-admin-session'))) return json({ error: 'unauthorized' }, 401);
  const q = new URL(req.url).searchParams;
  const present = q.get('present') !== '0';
  const rows = q.get('rows') !== '0';
  const key = `${present ? 'masked' : 'open'}:${rows ? 'rows' : 'light'}`;
  const hit = cache.get(key);
  if (hit && q.get('fresh') !== '1' && Date.now() - hit.at < CACHE_MS) return json(hit.body);
  try {
    const body = await build(present, rows);
    cache.set(key, { at: Date.now(), body });
    return json(body);
  } catch (e) {
    console.error('stats', String(e).slice(0, 200));
    return json({ error: 'stats failed' }, 500);
  }
}

/** Sinovlar uchun */
export const resetStatsCache = () => cache.clear();
