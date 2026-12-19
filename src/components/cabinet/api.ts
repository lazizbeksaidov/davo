// Fuqaro so'rovi va advokat kabineti uchun tarmoq chaqiruvlari (/api/lawyers).
// Javobni tushunish ./logic.ts dagi sof funksiyalarda: shu yerda faqat so'rov yuboriladi.
import { api } from '../../analytics';
import type { Lang } from '../../domain/lang';
import type { LawyerCard } from '../../domain/lawyers';
import { asDirectory, cabinetOutcome, needBody, needOutcome, takeOutcome, type CabinetOutcome, type NeedDraft, type NeedOutcome, type TakeOutcome } from './logic';

/** Javob shuncha vaqtda kelmasa tarmoq xatosi deb olinadi: tugma abadiy aylanib turmaydi, «qayta urinish» chiqadi */
const TIMEOUT_MS = 20_000;
/** Eski brauzerlarda (iOS 16 gacha) AbortSignal.timeout yo'q — u yerda brauzerning o'z kutish vaqti ishlaydi */
const deadline = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TIMEOUT_MS) : undefined);

/** status 0 — serverga yetib bo'lmadi yoki javob kutish vaqti tugadi */
async function call(path: string, session: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  try {
    const res = await api(path, {
      method: body === undefined ? 'GET' : 'POST',
      // Sessiya xotiradagi hisobdan beriladi: brauzer saqlashni taqiqlagan bo'lsa ham so'rov egasi ma'lum bo'ladi
      headers: { 'X-Davo-Session': session, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: deadline(),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

/** Ochiq advokatlar ro'yxati (sessiya shart emas). null — yuklab bo'lmadi: sahifa bo'sh ro'yxat o'rniga xato va «Qayta urinish»ni ko'rsatadi */
export async function loadDirectory(): Promise<LawyerCard[] | null> {
  try {
    // `cache: 'no-store'` qo'yilmaydi: ro'yxat hammaga bir xil, server uni CDN'da bir daqiqa saqlaydi (har ochilishda baza o'qilmaydi)
    const res = await api('/api/lawyers', { signal: deadline() });
    return asDirectory(res.status, await res.json().catch(() => null));
  } catch {
    return null;
  }
}

/** Fuqaro so'rovini yuboradi. Javob kelmay qolgan bo'lsa qayta yuborish xavfsiz: server shu sutkadagi so'rovni takrorlamaydi */
export async function sendNeed(session: string, draft: NeedDraft, lang: Lang): Promise<NeedOutcome> {
  const r = await call('/api/lawyers', session, needBody(draft, lang));
  return needOutcome(r.status, r.body);
}

export async function loadCabinet(session: string): Promise<CabinetOutcome> {
  const r = await call('/api/lawyers?cabinet=1', session);
  return cabinetOutcome(r.status, r.body);
}

/** Advokat so'rovni qabul qiladi. Qayta bosish xavfsiz: shu advokatga server yana «ok» qaytaradi */
export async function takeLead(session: string, id: string): Promise<TakeOutcome> {
  const r = await call('/api/lawyers', session, { action: 'take', id });
  return takeOutcome(r.status, r.body);
}
