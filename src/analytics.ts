// Anonim statistika: har bir brauzerga tasodifiy ID (ism, telefon, matn yuborilmaydi).
const KEY = 'davo_uid';
let memoryUid: string | undefined;

export function uid(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return (memoryUid ??= crypto.randomUUID()); // saqlab bo'lmasa — shu sahifa uchun tasodifiy ID
  }
}

/** API so'rovi: brauzer ID sarlavhasi bilan (limit har foydalanuvchiga alohida hisoblanishi uchun) */
export function api(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), 'X-Davo-Uid': uid() } });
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
