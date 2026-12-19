// Admin panelga kirish. Ikki yo'l bor va ikkalasi ham bir xil qisqa sessiya beradi (12 soat, brauzerda faqat shu oynada turadi):
//   1) login va parol — parol serverda faqat scrypt xeshi ko'rinishida turadi (ADMIN_PASS), uni scripts/set-admin-login.mjs yozadi;
//   2) Telegram — botdagi «To'liq panel» tugmasi Mini App'ni ochadi; uning yangi imzolangan ma'lumoti (initData) sessiyaga almashtiriladi.
// Saytdagi oddiy 30 kunlik foydalanuvchi sessiyasi panelni OCHMAYDI: taqdimot kompyuterida saytga Telegram orqali
// kirilgan bo'lsa ham /admin parol so'raydi.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { adminIds } from './billing.js';
import { clientIp } from './ratelimit.js';
import { incrementWindow } from './store.js';
import { safeEq, verifyInitData } from './telegram.js';

/** Sessiya 12 soat yashaydi: taqdimot kuni bir marta kirish yetadi, unutilgan oynada esa abadiy qolmaydi */
const TTL_MS = 12 * 3_600_000;
/** Mini App ma'lumoti shuncha vaqt ichida almashtirilishi kerak: eski nusxasi qo'lga tushsa ham yaramaydi */
const INIT_MAX_AGE_SEC = 3600;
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

/**
 * Sessiya kaliti ikki sirdan olinadi: bot tokeni va parol xeshi. Faqat xeshni bilgan odam sessiya yasay olmaydi,
 * parol almashtirilsa esa eski sessiyalar o'zi bekor bo'ladi. Parol o'rnatilmagan bo'lsa ham Telegram orqali kirish ishlaydi.
 */
const key = () => {
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) return null;
  const secret = createHash('sha256').update(token + ':davo-admin-session').digest();
  return createHmac('sha256', secret).update('v1:' + (stored()?.hash.toString('base64url') ?? 'no-password')).digest();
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
  // Muddat ham tekshiriladi: imzo to'g'ri bo'lsa ham 12 soatdan uzoq sessiya qabul qilinmaydi
  return exp * 1000 > nowMs && exp * 1000 <= nowMs + TTL_MS + 60_000 && safeEq(m[2], sign(k, exp));
}

/**
 * Mini App'dan kelgan ma'lumot: ok — haqiqiy, yangi va admin nomidan; bad — imzo noto'g'ri;
 * stale — imzo to'g'ri, lekin eskirgan (oynani botdan qayta ochish kerak); not_admin — bu odam admin emas.
 */
export async function adminFromInitData(initData: unknown, nowMs = Date.now()): Promise<'ok' | 'bad' | 'stale' | 'not_admin'> {
  if (typeof initData !== 'string') return 'bad';
  const authDate = Number(new URLSearchParams(initData).get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) return 'bad';
  // Imzo o'z vaqtiga nisbatan tekshiriladi, yoshi esa pastda alohida: eskirgan ma'lumotga aniq javob berish uchun
  const user = verifyInitData(initData, authDate * 1000);
  if (!user) return 'bad';
  const age = nowMs / 1000 - authDate;
  if (age < -60 || age > INIT_MAX_AGE_SEC) return 'stale';
  return (await adminIds().catch(() => [] as number[])).includes(user.id) ? 'ok' : 'not_admin';
}

export const LOGIN_LIMIT = { perIp10m: 20, allPerHour: 300 } as const;

/** Chegaradan oshgan manzil yoki umumiy chegara shu serverda eslab qolinadi: keyingi urinishlar bazaga bormaydi */
const blocked = new Map<string, number>();

// Baza bir lahza javob bermasa (uzgich 30 soniya ochiq yoki yangi server) parol bilan kirish butunlay yopilmasin, lekin eshik ham
// ochiq qolmasin: shu server xotirasida ancha torroq chegara (manzilga 10 daqiqada 5 ta, hammasi soatiga 30 ta)
const OFFLINE_LIMIT = { perIp10m: 5, allPerHour: 30 } as const;
const offline = new Map<string, number>();
const offlineHit = (key: string) => {
  if (offline.size > 5000) offline.clear();
  const n = (offline.get(key) ?? 0) + 1;
  offline.set(key, n);
  return n;
};

/**
 * Parol terib ko'rishlar soni chegarasi. Hisob bazada (barcha serverlar uchun umumiy): bitta manzildan 10 daqiqada 20 ta,
 * hamma manzillardan jami soatiga 300 ta. Manzil chegarasidan oshgan so'rov umumiy hisobga qo'shilmaydi — bitta odam
 * hammaga kirishni yopib qo'ya olmaydi. Baza javob bermasa — shu server xotirasidagi torroq chegara (OFFLINE_LIMIT).
 * Bitta Wi-Fi'dagi odamlar manzilni bo'lishadi: kimdir chegarani to'ldirsa, parol bilan kirish 10 daqiqaga yopiladi —
 * shunda ham Telegram orqali kirish ishlayveradi.
 */
export async function loginAllowed(req: Request, now = Date.now()): Promise<boolean> {
  const ip = clientIp(req).replace(/[^0-9a-f:.]/gi, '_');
  const ipBucket = Math.floor(now / 600_000);
  const hourBucket = Math.floor(now / 3_600_000);
  const ipKey = `adm-login:${ip}:${ipBucket}`;
  const allKey = `adm-login-all:${hourBucket}`;
  if ((blocked.get(ipKey) ?? 0) > now || (blocked.get(allKey) ?? 0) > now) return false;
  if (blocked.size > 5000) blocked.clear();
  try {
    const mine = await incrementWindow(ipKey, 600);
    if (mine === null) return offlineHit(ipKey) <= OFFLINE_LIMIT.perIp10m && offlineHit(allKey) <= OFFLINE_LIMIT.allPerHour;
    if (mine > LOGIN_LIMIT.perIp10m) return blocked.set(ipKey, (ipBucket + 1) * 600_000), false;
    const all = await incrementWindow(allKey, 3600);
    if (all === null) return offlineHit(allKey) <= OFFLINE_LIMIT.allPerHour;
    if (all > LOGIN_LIMIT.allPerHour) return blocked.set(allKey, (hourBucket + 1) * 3_600_000), false;
    return true;
  } catch {
    return false;
  }
}

/** Sinovlar uchun: xotiradagi bloklarni tozalaydi */
export const resetLoginBlocks = () => {
  blocked.clear();
  offline.clear();
};
