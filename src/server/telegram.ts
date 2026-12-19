// Telegram: kirish imzosini tekshirish (Login Widget va Mini App), sessiya tokeni, Bot API chaqiruvlari.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const BOT_USERNAME = 'mydavo_bot';
// Asosiy manzil — o'z domenimiz. Vercel bergan eski manzil (davo-rho.vercel.app) ham ishlayveradi: ikkalasi bitta saytni ochadi.
export const APP_URL = process.env.APP_URL || 'https://davoai.uz';

// Telegram Mini App'ni qattiq keshlaydi: har deployda manzilga yangi ?v= qo'shiladi, shunda eski ko'rinish qolib ketmaydi.
const buildId = process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || 'dev';
export const BUILD_TAG = [...buildId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
// Bosh manzil (/) brauzerda tanishtiruv sahifasini ochadi. Telegram ichida ham ilova ochiladi (src/landing/mode.ts Telegram belgilarini
// taniydi), lekin botdagi tugmalar ilovaning o'z yo'liga olib boradi: belgi biror Telegram ilovasida topilmay qolsa ham reklama chiqmaydi.
export const MINI_APP_URL = `${APP_URL}/app?v=${BUILD_TAG}`;

const MAX_AUTH_AGE_SEC = 86_400;
// Mini App har ochilishda yangi initData beradi, qaytgan odamning 30 kunlik sessiyasi esa saqlangan: eski (ko'chirib olingan)
// initData satri bilan boshqa joyda sessiya olib bo'lmasin. Bir soat — sekin tarmoqda qayta urinishlarga ham yetadi.
export const INIT_DATA_MAX_AGE_SEC = 3600;
const SESSION_DAYS = 30;

const botToken = () => process.env.TELEGRAM_BOT_TOKEN || '';
export const telegramEnabled = () => !!botToken();

/** Doimiy vaqtli taqqoslash. Uzunlik BAYTDA solishtiriladi: lotin bo'lmagan harflar xato chiqarmasin. */
export const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

const pickUser = (u: Record<string, unknown>): TgUser | null => {
  const id = Number(u.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 64) : undefined);
  return { id, first_name: str(u.first_name), last_name: str(u.last_name), username: str(u.username) };
};

const fresh = (authDate: unknown, nowMs: number, maxAgeSec = MAX_AUTH_AGE_SEC) => {
  const t = Number(authDate);
  return Number.isFinite(t) && t > 0 && nowMs / 1000 - t <= maxAgeSec;
};

/** Login Widget: hash = HMAC_SHA256(data_check_string, SHA256(bot_token)) */
export function verifyWidget(data: Record<string, unknown>, nowMs = Date.now(), token = botToken()): TgUser | null {
  if (!token || !data || typeof data !== 'object' || typeof data.hash !== 'string') return null;
  // Faqat oddiy qiymatlar va qator uzilishisiz: imzolanadigan satrga soxta "kalit=qiymat" qatori qo'shib bo'lmasin
  for (const v of Object.values(data)) if ((typeof v !== 'string' && typeof v !== 'number') || /[\r\n]/.test(String(v))) return null;
  const check = Object.keys(data)
    .filter((k) => k !== 'hash' && data[k] !== undefined && data[k] !== null)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  const secret = createHash('sha256').update(token).digest();
  const sig = createHmac('sha256', secret).update(check).digest('hex');
  if (!safeEq(sig, data.hash) || !fresh(data.auth_date, nowMs)) return null;
  return pickUser(data);
}

/** Mini App initData: secret = HMAC_SHA256(bot_token, "WebAppData"); hash = HMAC_SHA256(data_check_string, secret) */
export function verifyInitData(initData: string, nowMs = Date.now(), token = botToken(), maxAgeSec = INIT_DATA_MAX_AGE_SEC): TgUser | null {
  if (!token || typeof initData !== 'string' || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const check = [...p.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const sig = createHmac('sha256', secret).update(check).digest('hex');
  if (!safeEq(sig, hash) || !fresh(p.get('auth_date'), nowMs, maxAgeSec)) return null;
  try {
    return pickUser(JSON.parse(p.get('user') || '{}'));
  } catch {
    return null;
  }
}

// ---------- Sessiya: s1.<tgId>.<exp>.<imzo> ----------
const sessionKey = (token: string) => createHash('sha256').update(token + ':davo-session').digest();

export function makeSession(tgId: number, nowMs = Date.now(), token = botToken()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_DAYS * 86_400;
  const body = `s1.${tgId}.${exp}`;
  return `${body}.${createHmac('sha256', sessionKey(token)).update(body).digest('base64url')}`;
}

export function verifySession(session: unknown, nowMs = Date.now(), token = botToken()): number | null {
  if (!token || typeof session !== 'string') return null;
  const parts = session.split('.');
  if (parts.length !== 4 || parts[0] !== 's1') return null;
  const body = parts.slice(0, 3).join('.');
  const sig = createHmac('sha256', sessionKey(token)).update(body).digest('base64url');
  if (!safeEq(sig, parts[3])) return null;
  const id = Number(parts[1]);
  const exp = Number(parts[2]);
  return Number.isSafeInteger(id) && exp > nowMs / 1000 ? id : null;
}

/** Webhook so'rovlari Telegram'dan kelganini tekshirish uchun maxfiy sarlavha qiymati */
export const webhookSecret = (token = botToken()) => createHash('sha256').update(token + ':davo-webhook').digest('hex').slice(0, 48);

export async function tg(method: string, body: Record<string, unknown> | FormData): Promise<{ ok: boolean; description?: string }> {
  const isForm = body instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  });
  return (await res.json().catch(() => ({ ok: false, description: `http ${res.status}` }))) as { ok: boolean; description?: string };
}

export const displayName = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || 'Foydalanuvchi';

/** Telegram'dagi faylni yuklab oladi (chek rasmi tarkibini solishtirish uchun). Katta yoki olinmasa — null. */
export async function tgDownload(fileId: string, maxBytes = 6 * 1024 * 1024): Promise<Uint8Array | null> {
  try {
    const meta = (await tg('getFile', { file_id: fileId })) as { ok: boolean; result?: { file_path?: string; file_size?: number } };
    const path = meta.result?.file_path;
    if (!meta.ok || !path || (meta.result?.file_size ?? 0) > maxBytes) return null;
    const res = await fetch(`https://api.telegram.org/file/bot${botToken()}/${path}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length <= maxBytes ? buf : null;
  } catch {
    return null;
  }
}
