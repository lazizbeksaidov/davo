// So'rovlar cheklovi: bitta IP ma'lum vaqt ichida ko'pi bilan N ta so'rov yuboradi.
// Firestore ulangan bo'lsa — hisob barcha serverlar uchun umumiy; bo'lmasa — shu server xotirasida.
import { incrementWindow } from './store.js';

export interface Limit {
  name: string;
  max: number;
  windowSec: number;
}

export const LIMITS = {
  agent: [
    { name: 'agent-10m', max: 25, windowSec: 600 },
    { name: 'agent-day', max: 150, windowSec: 86_400 },
  ],
  stt: [
    { name: 'stt-10m', max: 30, windowSec: 600 },
    { name: 'stt-day', max: 200, windowSec: 86_400 },
  ],
  tts: [
    { name: 'tts-10m', max: 40, windowSec: 600 },
    { name: 'tts-day', max: 250, windowSec: 86_400 },
  ],
} satisfies Record<string, Limit[]>;

const mem = new Map<string, { n: number; reset: number }>();

function memHit(key: string, windowSec: number, now: number) {
  const cur = mem.get(key);
  if (!cur || cur.reset <= now) {
    mem.set(key, { n: 1, reset: now + windowSec * 1000 });
    if (mem.size > 5000) for (const [k, v] of mem) if (v.reset <= now) mem.delete(k);
    return 1;
  }
  cur.n++;
  return cur.n;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') || '';
  return (fwd.split(',')[0] || req.headers.get('x-real-ip') || 'local').trim().slice(0, 64);
}

/** true = ruxsat; false = limit oshdi */
export async function allow(req: Request, limits: Limit[], now = Date.now()): Promise<boolean> {
  const ip = clientIp(req);
  for (const l of limits) {
    const bucket = Math.floor(now / (l.windowSec * 1000));
    const key = `${l.name}:${ip}:${bucket}`;
    const n = (await incrementWindow(key, l.windowSec).catch(() => null)) ?? memHit(key, l.windowSec, now);
    if (n > l.max) return false;
  }
  return true;
}

export const tooMany = () =>
  Response.json(
    { error: "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring." },
    { status: 429, headers: { 'Retry-After': '120', 'Cache-Control': 'no-store' } },
  );
