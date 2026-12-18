// GET /api/lawyers → { lawyers: [{ name, username, area, region }] } — admin tasdiqlagan advokatlar.
import { listLawyers } from '../src/server/lawyers.js';
import { allow, tooMany } from '../src/server/ratelimit.js';

let cache: { at: number; body: string } | undefined;

export async function GET(req: Request) {
  if (!(await allow(req, [{ name: 'lawyers-10m', max: 60, windowSec: 600, shared: false }]))) return tooMany();
  // Ro'yxat kam o'zgaradi: bir daqiqa xotirada turadi (har so'rovda bazani o'qimaslik uchun)
  if (!cache || Date.now() - cache.at > 60_000) {
    const lawyers = await listLawyers().catch(() => []);
    cache = { at: Date.now(), body: JSON.stringify({ lawyers }) };
  }
  return new Response(cache.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60, s-maxage=60' } });
}
