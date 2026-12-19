// Anonim statistika: har bir brauzerga tasodifiy ID (ism, telefon, matn yuborilmaydi).
const KEY = 'davo_uid';
let memoryUid: string | undefined;
/** Tasodifiy ID. Eski brauzerlarda (iOS 15.3 gacha) crypto.randomUUID yo'q */
const randomId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function uid(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return (memoryUid ??= randomId()); // saqlab bo'lmasa — shu sahifa uchun tasodifiy ID
  }
}

/** Kirgan foydalanuvchi sessiyasi: server obuna (PRO) holatini shundan biladi */
function sessionHeader(): Record<string, string> {
  try {
    const s = JSON.parse(localStorage.getItem('davo_account') || 'null')?.session;
    return typeof s === 'string' ? { 'X-Davo-Session': s } : {};
  } catch {
    return {};
  }
}

/** API so'rovi: brauzer ID sarlavhasi bilan (limit har foydalanuvchiga alohida hisoblanishi uchun) */
export function api(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, { ...init, headers: { ...sessionHeader(), ...(init.headers as Record<string, string> | undefined), 'X-Davo-Uid': uid() } });
}

/**
 * Ilova ochilgandagi tashrif. Telegram ichida (`wait`) kirish tugashi kutiladi — eng ko'pi `maxMs`: birinchi marta kirgan odamning
 * sessiyasi hali yo'q, kutilmasa uning tashrifi «kirmagan mehmon» bo'lib manzil chegarasiga (bitta Wi-Fi'ga 10 daqiqada 60 ta yangi
 * brauzer) tushadi va zaldagi yangi odamlarning bir qismi statistikaga kirmay qoladi. Kirish o'tmasa ham tashrif yuboriladi.
 */
export function trackVisit(signIn: Promise<unknown>, wait: boolean, maxMs = 4000): Promise<void> {
  if (!wait) return Promise.resolve(track('visit'));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = signIn.then(
    () => {},
    () => {},
  );
  return Promise.race([settled, new Promise<void>((resolve) => (timer = setTimeout(resolve, maxMs)))]).then(() => {
    clearTimeout(timer);
    track('visit');
  });
}

export type ClientEvent = 'visit' | 'message_text' | 'message_voice' | 'tool_open' | 'doc_download' | 'doc_print' | 'service_open' | 'lawyer_request' | 'onboard';

export function track(type: ClientEvent, detail?: string) {
  let session: string | undefined;
  try {
    session = JSON.parse(localStorage.getItem('davo_account') || 'null')?.session;
  } catch {
    /* noop */
  }
  const body = JSON.stringify({ uid: uid(), type, detail, session });
  try {
    if (navigator.sendBeacon?.('/api/event', new Blob([body], { type: 'application/json' }))) return;
  } catch {
    /* noop */
  }
  api('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
