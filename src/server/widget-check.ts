// Saytdagi «Telegram orqali kirish» tugmasi (Login Widget) faqat BotFather'da ko'rsatilgan bitta domenda ishlaydi;
// boshqa manzilda Telegram tugma o'rniga «Bot domain invalid» deb yozadi. Sozlama Telegram tomonida turadi va
// kodni o'zgartirmasdan almashtirilishi mumkin, shuning uchun holat Telegramning o'zidan so'raladi: sayt xato
// yozuvni emas, botga o'tish tugmasini ko'rsatadi, domen sozlangach esa o'zi tugmaga qaytadi.
import { BOT_USERNAME } from './telegram.js';

/** Faqat o'z manzillarimiz tekshiriladi: so'rovdagi ixtiyoriy nom Telegramga yuborilmaydi */
const HOSTS = new Set(['davoai.uz', 'www.davoai.uz', 'davo-rho.vercel.app']);
const cache = new Map<string, { ok: boolean | null; until: number }>();

/** true — tugma shu manzilda ishlaydi; false — Telegram rad etadi; null — aniqlab bo'lmadi (sinov manzili yoki Telegram javob bermadi) */
export async function widgetWorks(req: Request, now = Date.now()): Promise<boolean | null> {
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').toLowerCase().split(':')[0];
  if (!HOSTS.has(host)) return null;
  const hit = cache.get(host);
  if (hit && hit.until > now) return hit.ok;
  let ok: boolean | null = null;
  try {
    const origin = `https://${host}`;
    const res = await fetch(`https://oauth.telegram.org/embed/${BOT_USERNAME}?origin=${encodeURIComponent(origin)}&return_to=${encodeURIComponent(`${origin}/`)}&size=large`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4000),
    });
    const text = await res.text();
    // Ishlaydigan tugma — to'liq sahifa; rad etilganda javob shu bitta jumladan iborat
    if (res.ok) ok = !/bot domain invalid/i.test(text) && text.length > 200;
  } catch (e) {
    console.error('widget check', String(e).slice(0, 120));
  }
  // Rad javobi qisqa saqlanadi: domen BotFather'da sozlangach sayt bir-ikki daqiqada o'zi tugmaga qaytadi
  cache.set(host, { ok, until: now + (ok === true ? 30 * 60_000 : ok === false ? 2 * 60_000 : 60_000) });
  return ok;
}

/** Sinovlar uchun */
export const resetWidgetCheck = () => cache.clear();
