// POST /api/auth — Telegram orqali kirish.
// { widget: {...Login Widget ma'lumoti}, uid? } yoki { initData: "...", uid? } → { user, session }
// { action: 'me', session } → { pro, proUntil, admin, lawyer, region }. `lawyer` (user ichida ham) — advokat arizasining holati yoki null;
//   `region` (user ichida ham) — fuqaro tanlagan hudud (LAW_REGIONS dan biri) yoki null.
// { action: 'region', session, region } → 200 { ok: true, region }: region — LAW_REGIONS dan biri (saqlanadi) yoki null (tanlov olib tashlanadi).
//   Boshqa har qanday qiymat — 400 { error: 'region' }; sessiya yaroqsiz — 401 { error: 'session' }; baza yozuvni rad etdi yoki
//   3 soniyada tasdiqlamadi — 503 { error: 'unavailable' } (tanlov saqlangan deb ko'rsatilmaydi, avvalgisi qoladi).
// Juda ko'p so'rov — 429: kimligi hali noma'lum so'rov manzil va brauzer ID bo'yicha, sessiyasi bor yoki kimligi tasdiqlangan so'rov —
// Telegram hisobi bo'yicha sanaladi (manzil chegarasisiz: zalda yuzlab odam bitta Wi-Fi'dan kiradi).
import { regionKey } from '../src/domain/lawyers.js';
import { allow, allowAccount, sessionOf, tooMany, type Limit } from '../src/server/ratelimit.js';
import { setAccountRegion, upsertAccount } from '../src/server/store.js';
import { adminIds, getAccount, isPro } from '../src/server/billing.js';
import { lawyerStatus, type LawyerStatus } from '../src/server/lawyers.js';
import { displayName, makeSession, telegramEnabled, verifyInitData, verifySession, verifyWidget } from '../src/server/telegram.js';
import { widgetWorks } from '../src/server/widget-check.js';

/** Advokat holati: ilova kabinetni shunga qarab ko'rsatadi. Baza xatosida null — kirish shu sabab to'xtab qolmaydi. */
const lawyerOf = (tgId: number): Promise<LawyerStatus | null> =>
  lawyerStatus(tgId).then(
    (s) => s ?? null,
    () => null,
  );

/** `me` — har chaqiruvda bazadan uchta o'qish; kirish — har safar bazaga yozuv. Ikkalasi bitta Telegram hisobiga 10 daqiqada shuncha marta. */
const ME_LIMIT: Limit = { name: 'auth-me-10m', max: 40, windowSec: 600 };
const SIGN_IN_LIMIT: Limit = { name: 'auth-in-10m', max: 12, windowSec: 600 };
/** Hududni tanlash — har safar bazaga bitta yozuv. Odam ro'yxatdan bir necha marta qayta tanlashi mumkin, undan ortig'i kerak emas. */
const REGION_LIMIT: Limit = { name: 'auth-region-10m', max: 20, windowSec: 600 };
/** Kimligi hali noma'lum so'rov (birinchi kirish): bitta brauzerga 60 ta, bitta manzilga 600 ta / 10 daqiqa */
const ADDRESS_LIMIT: Limit = { name: 'auth-10m', max: 60, windowSec: 600, shared: false };
/** Sessiyasi bor so'rovlarning hammasi (holat, qayta kirish, yaroqsiz tana ham): bitta hisobga 10 daqiqada shuncha */
const ACCOUNT_LIMIT: Limit = { name: 'auth-acct-10m', max: 120, windowSec: 600, shared: false };

/**
 * Brauzer ID'sini so'rov yuboruvchining o'zi tanlaydi — uni almashtirib manzil chegarasidan o'tish mumkin. Shuning uchun sessiya yoki
 * Telegram imzosi tekshirilgach hisob tasdiqlangan Telegram ID bo'yicha yuritiladi (faqat xotirada: bazaga yozuv qo'shilmaydi). Manzil bu
 * yerda sanalmaydi: aks holda bitta Wi-Fi'dagi zal umumiy chegarani bo'lishib, bir qismi jimgina kira olmay qolardi. true — limit oshdi.
 */
const limited = async (tgId: number, limit: Limit): Promise<boolean> => !(await allowAccount(tgId, [{ ...limit, shared: false }]));

export async function POST(req: Request) {
  // Ilova saqlangan sessiyani sarlavhada ham yuboradi: bunday so'rov manzil bo'yicha emas, hisobi bo'yicha sanaladi. Bitta Wi-Fi'da
  // (namoyish zali) ko'p odam ilovani birga ochadi va har ochilish bir necha holat so'rovi — ular manzil chegarasini yemasligi kerak.
  // Sessiyasiz so'rov (birinchi kirish yoki begona yuboruvchi) — avvalgidek manzil va brauzer ID bo'yicha.
  const known = sessionOf(req);
  if (known ? await limited(known, ACCOUNT_LIMIT) : !(await allow(req, [ADDRESS_LIMIT]))) return tooMany();
  if (!telegramEnabled()) return Response.json({ error: 'telegram not configured' }, { status: 503 });
  let body: { widget?: Record<string, unknown>; initData?: string; uid?: string; action?: string; session?: string; region?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') return Response.json({ error: 'bad json' }, { status: 400 });
  if (body.action === 'widget') {
    // Saytdagi «Telegram orqali kirish» tugmasi shu manzilda ishlaydimi (BotFather'dagi domen sozlamasiga bog'liq)
    return Response.json({ ok: await widgetWorks(req) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (body.action === 'me') {
    // Obuna holatini yangilash (to'lov tasdiqlangach sayt buni o'zi ko'radi)
    const tgId = verifySession(body.session);
    if (!tgId) return Response.json({ error: 'session' }, { status: 401 });
    if (await limited(tgId, ME_LIMIT)) return tooMany();
    // Uchala o'qish birga ketadi: ilova har ochilganda shu so'rovni kutadi
    let readFailed = false;
    const [acc, admins, lawyer] = await Promise.all([getAccount(tgId).catch(() => ((readFailed = true), undefined)), adminIds().catch(() => [] as number[]), lawyerOf(tgId)]);
    // admin: sinovdagi vositalar (AI ariza, stenogramma) faqat adminlarga ochiq; ular PRO imkoniyatlarini ham ko'radi
    const admin = admins.includes(tgId);
    // Hisob o'qilmagan bo'lsa (baza javob bermadi) hudud maydoni umuman yuborilmaydi: ilova buni «hudud yo'q» deb olib,
    // qurilmadagi tanlovni bazaga qayta yozmasin yoki ko'rsatmay qo'ymasin — maydon yo'q bo'lsa ilova hech narsani o'zgartirmaydi
    const region = readFailed ? {} : { region: regionKey(acc?.region) };
    return Response.json({ pro: isPro(acc) || admin, proUntil: isPro(acc) ? acc!.proUntil : null, admin, lawyer, ...region }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (body.action === 'region') {
    // Fuqaro hududini tanladi (yoki tanlovni olib tashladi): advokat so'rovi avval shu hududdagi advokatlarga boradi
    const tgId = verifySession(body.session);
    if (!tgId) return Response.json({ error: 'session' }, { status: 401 });
    // null — «hudud tanlanmagan» degan aniq tanlov; qolgan hamma narsa ro'yxatdagi hududlardan biri bo'lishi shart (maydonning yo'qligi ham xato)
    const region = regionKey(body.region);
    if (!region && body.region !== null) return Response.json({ error: 'region' }, { status: 400 });
    // Chegara yozuvlarni sanaydi: yaroqsiz so'rov bazaga yetib bormaydi va odamning chegarasini yemaydi
    if (await limited(tgId, REGION_LIMIT)) return tooMany();
    // Yozishdan oldin hisob o'qilmaydi: bu so'rov bazaga bitta yozuv bo'lib qoladi. Yozuv tasdiqlanmasa «saqlandi» deyilmaydi —
    // aks holda ilova hududni saqlangan deb ko'rsatar, keyingi ochilishda esa eskisi qaytib chiqardi
    if (!(await setAccountRegion(tgId, region))) return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    return Response.json({ ok: true, region }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const viaMiniApp = typeof body.initData === 'string';
  const user = viaMiniApp ? verifyInitData(body.initData!) : body.widget ? verifyWidget(body.widget) : null;
  if (!user) return Response.json({ error: "Telegram tasdig'i o'tmadi. Qaytadan urinib ko'ring." }, { status: 401 });
  if (await limited(user.id, SIGN_IN_LIMIT)) return tooMany();
  // Hisob yozilayotgan paytda o'qiladi: kirish shu sabab sekinlashmaydi
  const lawyer = lawyerOf(user.id);
  // Hudud hisob yozilayotganda o'qilgan hujjatning o'zidan olinadi: kirishga alohida o'qish qo'shilmaydi. Hisob yozilmagan bo'lsa (baza
  // javob bermadi) — null: ilova kirgandan keyin baribir `me` ni so'raydi
  let region: string | null = null;
  try {
    region = regionKey((await upsertAccount(user, viaMiniApp ? 'miniapp' : 'widget', typeof body.uid === 'string' ? body.uid : undefined)).region);
  } catch (e) {
    console.error('auth store', String(e).slice(0, 200));
  }
  return Response.json(
    { user: { id: user.id, name: displayName(user), username: user.username ?? null, lawyer: await lawyer, region }, session: makeSession(user.id) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
