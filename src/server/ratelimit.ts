// So'rovlar cheklovi: bitta IP ma'lum vaqt ichida ko'pi bilan N ta so'rov yuboradi.
// Firestore ulangan bo'lsa — hisob barcha serverlar uchun umumiy; bo'lmasa — shu server xotirasida.
import { incrementWindow } from './store.js';

export interface Limit {
  name: string;
  max: number;
  windowSec: number;
  /** false — faqat xotirada hisoblanadi (arzon so'rovlar uchun, baza yozuvini tejaydi) */
  shared?: boolean;
}

export const LIMITS = {
  // Hujjat tahlili: eng qimmat so'rov
  analyze: [
    { name: 'analyze-10m', max: 4, windowSec: 600 },
    { name: 'analyze-day', max: 12, windowSec: 86_400 },
  ],
  // Qo'llanma qidiruv bilan ishlaydi va qimmatroq — limiti torroq
  guide: [
    { name: 'guide-10m', max: 8, windowSec: 600 },
    { name: 'guide-day', max: 40, windowSec: 86_400 },
  ],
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

const UID_RE = /^[a-z0-9-]{8,64}$/i;
/** Bitta IP ortida ko'p odam bo'lishi mumkin (hakaton zali, ofis, uy Wi-Fi) — IP chegarasi shuncha marta kengroq */
const SHARED_IP_FACTOR = 10;

/**
 * true = ruxsat; false = limit oshdi.
 * Limit har bir foydalanuvchiga (brauzer ID, X-Davo-Uid sarlavhasi) alohida qo'llanadi;
 * IP bo'yicha esa 10 baravar kengroq umumiy chegara turadi — bitta Wi-Fi'dagi odamlar bir-birini to'sib qo'ymaydi,
 * lekin ID'ni almashtirib cheksiz so'rov yuborib ham bo'lmaydi.
 * Asosiy (birinchi) oyna Firestore'da umumiy hisoblanadi, qolganlari shu server xotirasida — baza yozuvlarini tejash uchun.
 */
export async function allow(req: Request, limits: Limit[], now = Date.now()): Promise<boolean> {
  const ip = clientIp(req);
  const uid = req.headers.get('x-davo-uid') || '';
  const who = UID_RE.test(uid) ? `u_${uid}` : null;
  for (const [i, l] of limits.entries()) {
    const bucket = Math.floor(now / (l.windowSec * 1000));
    const ipKey = `${l.name}:${ip}:${bucket}`;
    if (memHit(ipKey, l.windowSec, now) > l.max * (who ? SHARED_IP_FACTOR : 2)) return false;
    if (!who) continue;
    const key = `${l.name}:${who}:${bucket}`;
    const shared = i === 0 && l.shared !== false ? await incrementWindow(key, l.windowSec).catch(() => null) : null;
    if ((shared ?? memHit(key, l.windowSec, now)) > l.max) return false;
  }
  return true;
}

/**
 * Kunlik umumiy chegara (barcha foydalanuvchilar jami): brauzer ID'sini almashtirib ham, ko'p IP'dan ham
 * to'lovli xizmatlar balansini bir kunda tugatib bo'lmaydi. Hisob Firestore'da; baza ishlamasa ruxsat beriladi.
 */
// Sonlar 300 faol foydalanuvchili kunga yetadi; eng og'ir holatda ham Gemini sarfi kuniga taxminan 30–40 $ dan oshmaydi
// (javob ≈ 0,004 $, qo'llanma ≈ 0,04 $, hujjat tahlili ≈ 0,02 $; jonli suhbat alohida: voice-quota.ts).
export const DAILY_BUDGET = { agent: 3000, guide: 400, tts: 600, stt: 1500, analyze: 300 } as const;
export async function withinBudget(name: keyof typeof DAILY_BUDGET, now = Date.now()): Promise<boolean> {
  const day = new Date(now + 5 * 3600_000).toISOString().slice(0, 10);
  const n = await incrementWindow(`budget:${name}:${day}`, 86_400).catch(() => null);
  return n === null || n <= DAILY_BUDGET[name];
}

export const tooMany = () =>
  Response.json(
    { error: "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring." },
    { status: 429, headers: { 'Retry-After': '120', 'Cache-Control': 'no-store' } },
  );
