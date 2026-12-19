// Admin panelga kirish. Uch yo'l bor:
//   1) login va parol — parol serverda faqat scrypt xeshi ko'rinishida turadi (ADMIN_PASS), uni scripts/set-admin-login.mjs yozadi;
//   2) Telegram'dagi admin sessiyasi — botdagi «To'liq panel» tugmasi Mini App ichida parolsiz ochadi;
//   3) eski ADMIN_TOKEN sarlavhasi (skriptlar uchun).
import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { adminIds } from './billing.js';
import { clientIp } from './ratelimit.js';
import { incrementWindow } from './store.js';
import { safeEq, verifySession } from './telegram.js';

/** Parol sessiyasi 12 soat yashaydi: taqdimot kuni bir marta kirish yetadi, unutilgan oynada esa abadiy qolmaydi */
const TTL_MS = 12 * 3_600_000;
export const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

/** ADMIN_PASS formati: scrypt:<tuz, base64url>:<xesh, base64url> ($ belgisi yo'q — .env o'quvchilar uni o'zgaruvchi deb ochib yubormasin) */
function stored(): { salt: Buffer; hash: Buffer } | null {
  const m = /^scrypt:([A-Za-z0-9_-]{16,64}):([A-Za-z0-9_-]{80,100})$/.exec((process.env.ADMIN_PASS || '').trim());
  if (!m) return null;
  const hash = Buffer.from(m[2], 'base64url');
  return hash.length === SCRYPT.keylen ? { salt: Buffer.from(m[1], 'base64url'), hash } : null;
}
const wantLogin = () => (process.env.ADMIN_LOGIN || '').trim().toLowerCase();

export const loginConfigured = () => !!wantLogin() && !!stored();

/** Parolni xeshlaydi (skript ham aynan shu qoidani ishlatadi: NFKC, scrypt N=16384 r=8 p=1, 64 bayt) */
export const hashPassword = (password: string, salt: Buffer) => scryptSync(password.normalize('NFKC'), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });

export function checkLogin(login: unknown, password: unknown): boolean {
  const s = stored();
  const want = wantLogin();
  if (!s || !want || typeof login !== 'string' || typeof password !== 'string') return false;
  if (!password || password.length > 200 || login.length > 80) return false;
  // Ikkala tekshiruv ham har doim bajariladi: login to'g'ri-noto'g'riligi javob vaqtidan bilinmasin
  const passOk = timingSafeEqual(hashPassword(password, s.salt), s.hash);
  const loginOk = safeEq(login.trim().toLowerCase(), want);
  return passOk && loginOk;
}

/** Sessiya kaliti parol xeshidan olinadi: parol almashtirilsa, eski sessiyalar o'zi bekor bo'ladi */
const key = () => {
  const s = stored();
  return s ? createHmac('sha256', s.hash).update('davo-admin-session:v1').digest() : null;
};
const sign = (k: Buffer, exp: number) => createHmac('sha256', k).update(`a1.${exp}`).digest('base64url');

export function makeAdminSession(nowMs = Date.now()): { session: string; expiresAt: number } | null {
  const k = key();
  if (!k) return null;
  const exp = Math.floor((nowMs + TTL_MS) / 1000);
  return { session: `a1.${exp}.${sign(k, exp)}`, expiresAt: exp * 1000 };
}

export function verifyAdminSession(session: unknown, nowMs = Date.now()): boolean {
  const k = key();
  if (!k || typeof session !== 'string') return false;
  const m = /^a1\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(session);
  if (!m) return false;
  const exp = Number(m[1]);
  return exp * 1000 > nowMs && safeEq(m[2], sign(k, exp));
}

/** So'rov admin nomidan kelganmi */
export async function isAdminRequest(req: Request): Promise<boolean> {
  if (verifyAdminSession(req.headers.get('x-admin-session'))) return true;
  const token = process.env.ADMIN_TOKEN || '';
  const given = req.headers.get('x-admin-token') || '';
  if (token && given && safeEq(given, token)) return true;
  const tgId = verifySession(req.headers.get('x-davo-session') || undefined);
  return !!tgId && (await adminIds().catch(() => [] as number[])).includes(tgId);
}

export const LOGIN_LIMIT = { perIp10m: 6, allPerHour: 200 } as const;

/**
 * Parol terib ko'rishlar soni chegarasi. Hisob bazada (barcha serverlar uchun umumiy): bitta manzildan 10 daqiqada 6 ta,
 * hamma manzillardan jami soatiga 200 ta. Baza javob bermasa — rad etiladi (kirish eshigi ochiq qolmasin);
 * Telegram orqali kirish bundan mustasno ishlayveradi.
 */
export async function loginAllowed(req: Request, now = Date.now()): Promise<boolean> {
  try {
    const ip = clientIp(req).replace(/[^0-9a-f:.]/gi, '_');
    const mine = await incrementWindow(`adm-login:${ip}:${Math.floor(now / 600_000)}`, 600);
    const all = await incrementWindow(`adm-login-all:${Math.floor(now / 3_600_000)}`, 3600);
    return mine !== null && all !== null && mine <= LOGIN_LIMIT.perIp10m && all <= LOGIN_LIMIT.allPerHour;
  } catch {
    return false;
  }
}
