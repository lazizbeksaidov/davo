// POST /api/lab?tool=draft|steno — sinovdagi vositalar. Hozircha faqat adminlar uchun ochiq (boshqalarga 403).
//   draft: { situation } → { doc }   — erkin vaziyatdan da'vo ariza qoralamasi
//   steno: audio fayl (tanasi) → { text, summary }   — so'zma-so'z matn (nutqni tanish) va qisqa xulosa
import { asLang } from '../src/domain/lang.js';
import { adminIds } from '../src/server/billing.js';
import { AUDIO_TYPES, draftClaim, transcribeAudio } from '../src/server/labs.js';
import { allow, spend, tooMany } from '../src/server/ratelimit.js';
import { recordEvent } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const MAX_AUDIO = 4 * 1024 * 1024;

export async function POST(req: Request) {
  if (!(await allow(req, [{ name: 'lab-10m', max: 10, windowSec: 600, shared: false }]))) return tooMany();
  const tgId = verifySession(req.headers.get('x-davo-session') || undefined);
  if (!tgId) return json({ error: 'login' }, 401);
  if (!(await adminIds().catch(() => [] as number[])).includes(tgId)) return json({ error: 'locked' }, 403);
  const url = new URL(req.url);
  const tool = url.searchParams.get('tool');
  const lang = asLang(url.searchParams.get('lang')) ?? 'uz';

  if (tool === 'draft') {
    let body: { situation?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: 'bad json' }, 400);
    }
    const situation = body && typeof body.situation === 'string' ? body.situation.trim() : '';
    if (situation.length < 40) return json({ error: 'short' }, 400);
    // Bu yerga faqat adminlar yetib keladi: umumiy kunlik chegara ularni to'xtatmaydi (natija shuning uchun tekshirilmaydi),
    // lekin sarf sanaladi — va faqat tekshiruvdan o'tgan so'rov uchun
    await spend(req, { analyze: 1 });
    const r = await draftClaim(situation);
    // Admin vositalari alohida sanaladi: foydalanuvchilarning «Hujjat tahlili» soniga qo'shilmaydi
    recordEvent('lab', { detail: 'error' in r ? 'draft_fail' : 'draft' }).catch(() => {});
    return 'error' in r ? json(r, r.error === 'not_claim' ? 422 : 502) : json(r);
  }
  if (tool === 'steno') {
    const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const mime = Object.hasOwn(AUDIO_TYPES, type) ? AUDIO_TYPES[type] : undefined;
    if (!mime) return json({ error: 'type' }, 415);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > MAX_AUDIO) return json({ error: 'size' }, 413);
    if (bytes.length < 2000) return json({ error: 'short' }, 400);
    // Xulosa (Gemini) va nutqni tanish — ikkalasi ham sanaladi; admin to'xtatilmaydi
    await spend(req, { analyze: 1, stt: 1 });
    const r = await transcribeAudio(bytes, mime, lang);
    recordEvent('lab', { detail: r ? 'steno' : 'steno_fail' }).catch(() => {});
    return r ? json(r) : json({ error: 'failed' }, 502);
  }
  return json({ error: 'tool' }, 400);
}
