// Anonim statistika: har bir brauzerga tasodifiy ID (ism, telefon, matn yuborilmaydi).
const KEY = 'davo_uid';

export function uid(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'anon-session';
  }
}

export type ClientEvent = 'visit' | 'message_text' | 'message_voice' | 'tool_open' | 'doc_download' | 'doc_print' | 'service_open' | 'lawyer_request';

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
  fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
