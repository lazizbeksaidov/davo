// POST /api/live — jonli ovozli suhbat.
//   { action: 'start', uid, session? } → { token, model, sid, seconds, tier, tts }  |  402 { error: 'limit' | 'busy', tier, left }
//     tts — "Amaki" ovozi tokeni: faqat tizimga kirganlarga va kunlik chegara ichida; aks holda null (Gemini o'z ovozida gapiradi)
//   { action: 'end', sid, uid, session?, connected? } → 204 (ishlatilmagan vaqt qaytariladi; sid — start bergan imzolangan raqam;
//     connected: false — suhbat ulanmay tugadi: kuniga bir marta vaqt to'liq qaytadi)
//   { action: 'interest', session } → 204 (obunaga qiziqish)
import { asLang } from '../src/domain/lang.js';
import { LIVE_MODEL, createLiveToken, createSpeakerToken, speakerEnabled } from '../src/server/live.js';
import { createHash } from 'node:crypto';
import { allow, allowUser, clientIp, crossSite, tooMany, withinBudgetAs } from '../src/server/ratelimit.js';
import { alertAdmins, dbHealthy, recordEvent, toshkentDay, touchAccount } from '../src/server/store.js';
import { verifySession } from '../src/server/telegram.js';
import { identify, markInterest, openSid, ownerKeys, releaseVoice, reserveVoice, signSid, type Identity } from '../src/server/voice-quota.js';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

// "end" cheklovi: faqat shu server xotirasida sanaladi — bazaga yozmaydi ham, o'qimaydi ham. Har chaqiruvchiga 10 daqiqada 30 ta.
// Chaqiruvchi so'rov tanasidan olinadi: "end" odatda sendBeacon bilan keladi, u esa sarlavha yubora olmaydi (allow() uni tanimaydi).
// Telegram orqali kirgan odam imzolangan hisobi bo'yicha sanaladi (ID'ni almashtira olmaydi) va unga IP chegarasi yo'q:
// zaldagi yuzlab odam bitta Wi-Fi'dan kiradi. Mehmon ID'ni o'zi tanlaydi, shuning uchun mehmonlarga IP bo'yicha ham
// umumiy chegara bor (10 baravar keng). Cheklovdan o'tmagan "end" vaqtni qaytarmaydi, shu sabab chegaralar halol foydalanishdan ancha keng.
const END = { max: 30, guestIpFactor: 10, windowMs: 600_000 };
const endHits = new Map<string, { n: number; reset: number }>();
function endHit(key: string, now: number): number {
  const cur = endHits.get(key);
  if (cur && cur.reset > now) return ++cur.n;
  if (endHits.size > 5000) for (const [k, v] of endHits) if (v.reset <= now) endHits.delete(k);
  endHits.set(key, { n: 1, reset: now + END.windowMs });
  return 1;
}
function endAllowed(req: Request, tgId: number | null, uid: string | undefined, now = Date.now()): boolean {
  if (tgId) return endHit(`tg:${tgId}`, now) <= END.max;
  return endHit(`ip:${clientIp(req)}`, now) <= END.max * END.guestIpFactor && endHit(`uid:${uid}`, now) <= END.max;
}

// Kunlik umumiy chegara tugasa jonli suhbat adminlardan boshqa hammaga yopiladi. Adminlarga chegara qo'llanmaydi,
// ya'ni egasi buni o'z telefonida sezmaydi — shuning uchun botda xabar boradi (30 daqiqada bir marta).
const BUSY_ALERT =
  '⚠️ <b>Jonli suhbat: kunlik umumiy chegara tugadi</b>\n' +
  "Bugun foydalanuvchilarga «Jonli suhbat hozir band» chiqyapti (adminlarga ishlayveradi); yozma savollar ishlayapti. Toshkent vaqti bilan yarim tunda qayta ochiladi.\n" +
  'Chegaralar: berilgan tokenlar — LIVE_ISSUED_CAP_SEC (odatda 36 000 s), ishlatilgan vaqt — LIVE_DAILY_CAP_SEC (odatda 14 400 s); src/server/voice-quota.ts → QUOTA.';

/**
 * "Amaki" ovozi tokeni. Bu token bilan qancha matn o'qitilishini server cheklay olmaydi, shuning uchun u
 * faqat tizimga kirganlarga (mehmon ID'ni o'zi tanlaydi) va kunlik chegara ichida beriladi.
 * Qolganlar Gemini'ning o'z ovozini eshitadi — suhbatning o'zi o'zgarmaydi.
 */
async function speakerFor(id: Identity) {
  if (id.tier === 'guest' || !speakerEnabled()) return null;
  // Obunasizlar (va sovg'a PRO) kunlik tokenlarning faqat bir qismini oladi: to'lagan obunachi va namoyish (admin) ovozsiz qolmasin
  const who = id.admin ? 'admin' : id.tier === 'pro' && !id.gift ? 'pro' : 'free';
  try {
    return (await withinBudgetAs('speaker', who)) ? await createSpeakerToken() : null;
  } catch {
    return null; // hisobni tekshirib bo'lmadi: suhbat baribir boshlanadi, faqat Gemini ovozida
  }
}

// Baza osilib qolsa yoki kvotasi tugasa ham boshlash so'rovi uzoq kutmaydi: 3 soniyada «hozir ishlamayapti» (503)
const LIVE_DB_MS = 3000;
function timed<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('live store timeout')), LIVE_DB_MS)))]).finally(() => clearTimeout(timer));
}

export async function POST(req: Request) {
  // Begona saytdagi sahifa o'z mehmonlarining brauzeri orqali (ularning manzilidan) jonli suhbat vaqtini band qilib qo'ya olmasin
  if (crossSite(req)) return json({ error: 'bad request' }, 400);
  let body: { action?: string; uid?: string; session?: string; sid?: string; lang?: unknown; connected?: unknown };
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

  // Egasi bazasiz aniqlanadi: shakli noto'g'ri yoki cheklovdan o'tmagan so'rov bazani umuman o'qimaydi
  const owners = ownerKeys(tgId, uid);
  if (!owners.length) return json({ error: 'no identity' }, 400);

  if (body.action === 'end') {
    // Imzo tekshiruvi bazasiz: to'qib chiqarilgan yoki boshqaning raqami bazani o'qitmaydi
    const sid = openSid(body.sid, owners);
    if (!sid) return json({ error: 'bad sid' }, 400);
    if (!endAllowed(req, tgId, uid)) return tooMany();
    await timed(releaseVoice(sid, owners, false, body.connected === false)).catch((e) => console.error('live end', String(e).slice(0, 200)));
    return new Response(null, { status: 204 });
  }

  // start
  if (!process.env.GEMINI_API_KEY) return json({ error: 'unavailable' }, 503);
  // Telegram orqali kirgan odam imzolangan hisobi bo'yicha sanaladi (IP chegarasisiz): zalda yuzlab odam bitta Wi-Fi'dan kiradi.
  // Cheklov hisobni o'qishdan oldin turadi: undan o'tmagan so'rov bazaga yetib bormaydi.
  if (!(await allowUser(req, [{ name: 'live-10m', max: 12, windowSec: 600 }]))) return tooMany();
  // Baza hozirgina javob bermagan: kutib o'tirmasdan «hozir ishlamayapti» (ilova bosib gapirish rejimiga o'tadi)
  if (!dbHealthy()) return json({ error: 'unavailable' }, 503);
  let id: Identity | null;
  let r;
  try {
    id = await timed(identify(tgId, uid));
    if (!id) return json({ error: 'no identity' }, 400);
    r = await timed(reserveVoice(id, createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 24)));
  } catch (e) {
    console.error('live reserve', String(e).slice(0, 200));
    return json({ error: 'unavailable' }, 503);
  }
  if (!r.ok && r.reason === 'starts') return tooMany();
  // Mehmonlar uchun umumiy ulush yoki IP chegarasi: kirgan foydalanuvchiga taalluqli emas — kirishni taklif qilamiz
  if (!r.ok && r.reason === 'guest') return json({ error: 'limit', tier: 'guest', left: r.left }, 402);
  if (!r.ok) {
    recordEvent('live_limit', { uid, detail: `${id.tier}_${r.reason}` }).catch(() => {});
    if (r.reason === 'busy') await alertAdmins(`live-busy:${toshkentDay()}`, BUSY_ALERT).catch(() => {});
    return json({ error: r.reason, tier: id.tier, left: r.left }, 402);
  }
  try {
    const token = await createLiveToken(r.granted, asLang(body.lang));
    // «Amaki» tokeni Gemini tokeni olingandan keyin: suhbat boshlanmasa, kunlik hisobdan birlik behuda ketmaydi
    const tts = await speakerFor(id);
    recordEvent('live_start', { uid, detail: id.tier }).catch(() => {});
    if (tgId) touchAccount(tgId).catch(() => {});
    return json({ token, model: LIVE_MODEL, sid: signSid(r.sid, owners[0]), seconds: r.granted, remaining: Math.max(0, r.left - r.granted), tier: id.tier, tts });
  } catch (e) {
    console.error(String(e).slice(0, 300));
    // Token berilmadi: band qilingan vaqt, boshlash va "berilgan" hisoblagichlar to'liq ortga qaytadi
    await releaseVoice(r.sid, id.who, true).catch(() => {});
    return json({ error: 'unavailable' }, 503);
  }
}
