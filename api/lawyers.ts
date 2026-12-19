// GET /api/lawyers → { lawyers: [{ name, username, area, region }] } — admin tasdiqlagan advokatlar.
import { listLawyers } from '../src/server/lawyers.js';
import { allow, tooMany } from '../src/server/ratelimit.js';

let cache: { at: number; body: string } | undefined;

export async function GET(req: Request) {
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
