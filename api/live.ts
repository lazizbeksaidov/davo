// POST /api/live — jonli ovozli suhbat.
//   { action: 'start', uid, session? } → { token, model, sid, seconds, tier, tts }  |  402 { error: 'limit' | 'busy', tier, left }
//     429 { error: 'starts' } — bugungi boshlashlar (yoki shu hisobga bugun berilgan vaqt) tugadi: ertaga ochiladi; boshqa 429 — juda tez-tez bosildi
//     tts — "Amaki" ovozi tokeni: faqat tizimga kirganlarga va kunlik chegara ichida; aks holda null (Gemini o'z ovozida gapiradi)
//   { action: 'end', sid, uid, session?, connected? } → 204 (ishlatilmagan vaqt qaytariladi; sid — start bergan imzolangan raqam;
//     connected: false — suhbat ulanmay tugadi: kuniga bir marta vaqt to'liq qaytadi)
//   { action: 'interest', session } → 204 (obunaga qiziqish)
import { asLang } from '../src/domain/lang.js';
import { LIVE_MODEL, createLiveToken, createSpeakerToken, speakerEnabled } from '../src/server/live.js';
import { createHash } from 'node:crypto';
import { allow, allowUser, clientIp, crossSite, tooMany, withinBudgetAs } from '../src/server/ratelimit.js';
import { alertAdmins, recordEvent, toshkentDay, touchAccount } from '../src/server/store.js';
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

// Baza osilib qolsa yoki kvotasi tugasa ham boshlash so'rovi uzoq kutmaydi: 3 soniyada «hozir ishlamayapti» (503) deb qaror qilinadi
// (band qilish shu paytda hali tugamagan bo'lsa, uni qaytarish uchun yana ko'pi bilan TAIL_MS kutiladi)
const LIVE_DB_MS = 3000;
function timed<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('live store timeout')), LIVE_DB_MS)))]).finally(() => clearTimeout(timer));
}

// Statistika yozuvlari javob bilan birga tugashi kutiladi, lekin shundan uzoq emas: javobdan keyin qolib ketgan yozuv server muzlatilganda
// osilib qoladi va uyg'onganda «baza javob bermadi» deb uzgichni (store.ts) ochib yuborishi mumkin
const TAIL_MS = 1000;
function soon(work: (Promise<unknown> | null)[]): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([Promise.allSettled(work), new Promise((resolve) => (timer = setTimeout(resolve, TAIL_MS)))]).finally(() => clearTimeout(timer));
}

export async function POST(req: Request) {
  // Begona saytdagi sahifa o'z mehmonlarining brauzeri orqali (ularning manzilidan) jonli suhbat vaqtini band qilib qo'ya olmasin
  if (crossSite(req)) return json({ error: 'bad request' }, 400);
  let body: { action?: string; uid?: string; session?: string; sid?: string; lang?: unknown; connected?: unknown; heard?: unknown };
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
    if (!(await allow(req, [{ name: 'live-int-10m', max: 10, windowSec: 600, shared: false }]))) return tooMany();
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
    const heard = typeof body.heard === 'number' && body.heard >= 0 ? Math.min(600, Math.round(body.heard)) : undefined;
    await timed(releaseVoice(sid, owners, false, body.connected === false, heard)).catch((e) => console.error('live end', String(e).slice(0, 200)));
    return new Response(null, { status: 204 });
  }

  // start
  if (!process.env.GEMINI_API_KEY) return json({ error: 'unavailable' }, 503);
  // Telegram orqali kirgan odam imzolangan hisobi bo'yicha sanaladi (IP chegarasisiz): zalda yuzlab odam bitta Wi-Fi'dan kiradi.
  // Cheklov hisobni o'qishdan oldin turadi: undan o'tmagan so'rov bazaga yetib bormaydi. Hisob shu server xotirasida: kunlik boshlashlar
  // va berilgan soniyalar band qilish tranzaksiyasining o'zida (bazada) sanaladi — bu yerda bazaga yozuv qo'shilmaydi. Bitta sekin
  // hisoblagich yozuvi sog' bazada boshlashni «ishlamayapti» ga aylantirmaydi: baza haqiqatan javob bermasa, pastdagi 3 soniya yetadi
  if (!(await allowUser(req, [{ name: 'live-10m', max: 12, windowSec: 600, shared: false }]))) return tooMany();
  let id: Identity | null;
  let r;
  try {
    id = await timed(identify(tgId, uid));
    if (!id) return json({ error: 'no identity' }, 400);
    const who = id.who;
    let gaveUp = false;
    const reserving = reserveVoice(id, createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 24));
    // Band qilish 3 soniyadan keyin tugasa — to'liq ortga qaytariladi: brauzer suhbat raqamini olmagan, «end» hech qachon kelmaydi,
    // odam esa boshlanmagan suhbat uchun vaqtidan ayrilib, keyingi bosishda «vaqt tugadi» ni ko'rardi
    const undo = reserving
      .then(
        (late) => (gaveUp && late.ok ? releaseVoice(late.sid, who, true) : undefined),
        () => undefined, // band qilishning o'z xatosi pastda («live reserve») yoziladi
      )
      .catch((e) => console.error('live late release', String(e).slice(0, 200)));
    r = await timed(reserving).catch(async (e) => {
      gaveUp = true;
      // Qaytarish shu so'rov ichida tugashi uchun yana bir soniyagacha kutiladi: javobdan keyin server muzlatiladi va ish osilib qoladi
      await soon([undo]);
      throw e;
    });
  } catch (e) {
    console.error('live reserve', String(e).slice(0, 200));
    return json({ error: 'unavailable' }, 503);
  }
  // Bugungi boshlashlar soni yoki shu hisobga bugun berilgan vaqt tugadi: «birozdan keyin» emas — ertaga. Holat 429 bo'lib qoladi
  // (ilovaning eski nusxasi shuni tushunadi), `error: 'starts'` esa yangisiga buni aytadi
  if (!r.ok && r.reason === 'starts') {
    await soon([recordEvent('live_limit', { uid, detail: `${id.tier}_starts` })]); // egasi statistikada ko'rsin
    return json({ error: 'starts' }, 429);
  }
  // Mehmonlar uchun umumiy ulush yoki IP chegarasi: kirgan foydalanuvchiga taalluqli emas — kirishni taklif qilamiz
  if (!r.ok && r.reason === 'guest') return json({ error: 'limit', tier: 'guest', left: r.left }, 402);
  if (!r.ok) {
    recordEvent('live_limit', { uid, detail: `${id.tier}_${r.reason}` }).catch(() => {});
    if (r.reason === 'busy') await alertAdmins(`live-busy:${toshkentDay()}`, BUSY_ALERT).catch(() => {});
    return json({ error: r.reason, tier: id.tier, left: r.left }, 402);
  }
  try {
    const token = await createLiveToken(r.granted, asLang(body.lang));
    // Statistika «Amaki» tokeni bilan bir vaqtda yoziladi: javob shu sabab kechikmaydi
    const tail = soon([recordEvent('live_start', { uid, detail: id.tier }).catch(() => {}), tgId ? touchAccount(tgId).catch(() => {}) : null]);
    // «Amaki» tokeni Gemini tokeni olingandan keyin: suhbat boshlanmasa, kunlik hisobdan birlik behuda ketmaydi
    const tts = await speakerFor(id);
    await tail;
    return json({ token, model: LIVE_MODEL, sid: signSid(r.sid, owners[0]), seconds: r.granted, remaining: Math.max(0, r.left - r.granted), tier: id.tier, tts });
  } catch (e) {
    console.error(String(e).slice(0, 300));
    // Token berilmadi: band qilingan vaqt, boshlash va "berilgan" hisoblagichlar to'liq ortga qaytadi
    await releaseVoice(r.sid, id.who, true).catch(() => {});
    return json({ error: 'unavailable' }, 503);
  }
}
