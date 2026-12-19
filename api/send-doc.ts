// POST /api/send-doc — { session, id, values } → tayyor arizani foydalanuvchining Telegram'iga fayl qilib yuboradi.
// Hujjat matni saqlanmaydi: serverda yig'iladi va darhol Telegram'ga uzatiladi.
import { DOCUMENTS, docFileName, renderDocHtml } from '../src/domain/documents.js';
import { DISCLAIMER } from '../src/domain/legal.js';
import { allowUser, tooMany } from '../src/server/ratelimit.js';
import { recordEvent, touchAccount } from '../src/server/store.js';
import { telegramEnabled, tg, verifySession } from '../src/server/telegram.js';

export async function POST(req: Request) {
  // Kirgan odam hisobi bo'yicha sanaladi (ilova sessiyani sarlavhada ham yuboradi): manzil chegarasi unga qo'llanmaydi — zalda yuzlab odam
  // bitta Wi-Fi'dan kiradi, Mini App'da esa tayyor faylni olishning yagona yo'li shu
  if (!(await allowUser(req, [{ name: 'senddoc-10m', max: 10, windowSec: 600, shared: false }]))) return tooMany();
  if (!telegramEnabled()) return Response.json({ error: 'telegram not configured' }, { status: 503 });
  let body: { session?: string; id?: string; values?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') return Response.json({ error: 'bad json' }, { status: 400 });
  const tgId = verifySession(body.session);
  if (!tgId) return Response.json({ error: 'Avval Telegram orqali kiring.' }, { status: 401 });
  const doc = Object.hasOwn(DOCUMENTS, String(body.id)) ? DOCUMENTS[String(body.id)] : undefined;
  if (!doc) return Response.json({ error: 'unknown document' }, { status: 400 });

  const allowed = new Set(doc.fields.map((f) => f.key));
  const values = Object.fromEntries(
    Object.entries(body.values || {})
      .filter(([k, v]) => allowed.has(k) && (typeof v === 'string' || typeof v === 'number'))
      .map(([k, v]) => [k, String(v).slice(0, 300)]),
  );
  const html = renderDocHtml(doc.render(values));
  const form = new FormData();
  form.append('chat_id', String(tgId));
  form.append('caption', `${doc.title}\n\nWord'da ochib, bo'sh joylarni to'ldiring va imzolang. ${DISCLAIMER}`);
  form.append('document', new Blob(['\ufeff', html], { type: 'application/msword' }), docFileName(doc));
  const r = await tg('sendDocument', form).catch(() => ({ ok: false, description: 'timeout' }) as { ok: boolean; description?: string });
  if (!r.ok) {
    console.error('send-doc', r.description);
    // Foydalanuvchi botni hali ishga tushirmagan bo'lsa, bot unga yoza olmaydi
    return Response.json({ error: 'need_start' }, { status: 409 });
  }
  recordEvent('doc_telegram', { detail: doc.id }).catch(() => {});
  touchAccount(tgId).catch(() => {});
  return Response.json({ ok: true });
}
