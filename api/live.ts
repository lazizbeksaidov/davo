// POST /api/live — jonli ovozli suhbat.
//   { action: 'start', uid, session? } → { token, model, sid, seconds, tier }  |  402 { error: 'limit' | 'busy', tier, left }
//   { action: 'end', sid, uid, session? } → 204 (ishlatilmagan vaqt qaytariladi)
//   { action: 'interest', session } → 204 (obunaga qiziqish)
import { asLang } from '../src/domain/lang.js';
import { LIVE_MODEL, createLiveToken, createSpeakerToken } from '../src/server/live.js';
import { createHash } from 'node:crypto';
import { allow, clientIp, tooMany } from '../src/server/ratelimit.js';
import { recordEvent, touchAccount } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';
import { identify, markInterest, releaseVoice, reserveVoice } from '../src/server/voice-quota.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  let body: { action?: string; uid?: string; session?: string; sid?: string; lang?: unknown };
  try {
    // sendBeacon ham shu yerga keladi (text/plain yoki application/json)
    body = JSON.parse(await req.text());
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'bad json' }, 400);
  const tgId = verifySession(body.session);
  const uid = typeof body.uid === 'string' ? body.uid : undefined;

  if (body.action === 'interest') {
    if (!(await allow(req, [{ name: 'live-int-10m', max: 10, windowSec: 600 }]))) return tooMany();
    if (tgId) await markInterest(tgId).catch(() => {});
    await recordEvent('sub_interest', { uid }).catch(() => {});
    return new Response(null, { status: 204 });
  }

  const id = await identify(tgId, uid).catch(() => null);
  if (!id) return json({ error: 'no identity' }, 400);

  if (body.action === 'end') {
    if (typeof body.sid === 'string') await releaseVoice(body.sid, id.who).catch((e) => console.error('live end', String(e).slice(0, 200)));
    return new Response(null, { status: 204 });
  }

  // start
  if (!process.env.GEMINI_API_KEY) return json({ error: 'unavailable' }, 503);
  if (!(await allow(req, [{ name: 'live-10m', max: 12, windowSec: 600 }]))) return tooMany();
  let r;
  try {
    r = await reserveVoice(id, createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 24));
  } catch (e) {
    console.error('live reserve', String(e).slice(0, 200));
    return json({ error: 'unavailable' }, 503);
  }
  if (!r.ok && r.reason === 'starts') return tooMany();
  // Mehmonlar uchun umumiy ulush yoki IP chegarasi: kirgan foydalanuvchiga taalluqli emas — kirishni taklif qilamiz
  if (!r.ok && r.reason === 'guest') return json({ error: 'limit', tier: 'guest', left: r.left }, 402);
  if (!r.ok) {
    recordEvent('live_limit', { uid, detail: `${id.tier}_${r.reason}` }).catch(() => {});
    return json({ error: r.reason, tier: id.tier, left: r.left }, 402);
  }
  try {
    const [token, tts] = await Promise.all([createLiveToken(r.granted, asLang(body.lang)), createSpeakerToken()]);
    recordEvent('live_start', { uid, detail: id.tier }).catch(() => {});
    if (tgId) touchAccount(tgId).catch(() => {});
    return json({ token, model: LIVE_MODEL, sid: r.sid, seconds: r.granted, remaining: Math.max(0, r.left - r.granted), tier: id.tier, tts });
  } catch (e) {
    console.error(String(e).slice(0, 300));
    await releaseVoice(r.sid, id.who, true).catch(() => {});
    return json({ error: 'unavailable' }, 503);
  }
}
