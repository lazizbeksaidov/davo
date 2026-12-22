// Admin uchun jonli hisobot. Botdagi «Statistika» ekrani va saytdagi /admin paneli shu bitta manbadan oladi,
// shuning uchun ikkala joyda ham sonlar bir xil chiqadi. Shaxsiy ma'lumot yo'q: faqat sonlar.
import { CALCULATORS } from '../domain/calculators/index.js';
import { DOCUMENTS } from '../domain/documents.js';
import { billingSummary, formatSum, type BillingSummary } from './billing.js';
import { getDb, readStats, toshkentDay, type Stats } from './store.js';

export interface Counts {
  /** Foydalanuvchi bergan savollar: saytda va botda, yozma va ovozli */
  questions: number;
  /** Ochilgan vositalar: kalkulyator, ariza, hujjat tahlili oynasi, qo'llanma (botdagi hisob-kitoblar kirmaydi) */
  tools: number;
  /** Yuklab olingan, chop etilgan yoki Telegram'ga yuborilgan hujjatlar */
  documents: number;
  /** Hujjat tahlillari */
  analyses: number;
  /** Jonli suhbatlar soni */
  live: number;
  voiceMin: number;
}

export interface AdminReport {
  at: number;
  users: {
    /** Telegram orqali kirgan yoki botni ishga tushirgan hisoblar */
    telegram: number;
    today: number;
    yesterday: number;
    /** Shu joydan kamida bir marta kirgan hisoblar: bot, Mini App, sayt. Bir odam bir nechtasida sanalishi mumkin */
    bot: number;
    miniapp: number;
    site: number;
    /** Saytni ochgan alohida brauzerlar (anonim) */
    browsers: number;
    browsersToday: number;
    activeToday: number;
  };
  activity: { today: Counts; yesterday: Counts; days14: Counts };
  money: {
    /** Kamida bir marta to'lagan foydalanuvchilar */
    payers: number;
    /** PRO hozir faol hisoblar: to'laganlar va advokatlarga berilgan bepul oy */
    proActive: number;
    pending: number;
    paid14d: number;
    revenue14d: number;
    /** Tasdiqlangan to'lovlar soni (hamma vaqt uchun) */
    paidTotal: number;
  };
  /**
   * Bugungi to'lovli chaqiruvlar va Gemini sarfining taxmini (aniq son faqat aistudio.google.com/spend da, bir necha soat kechikib chiqadi).
   * answers — sayt va botdagi javoblar; voice — ovoz chiqarish; heard — nutqni tanish; liveMin — jonli suhbat daqiqalari.
   */
  paid: { answers: number; guides: number; analyses: number; voice: number; heard: number; liveMin: number; geminiUsd: number };
  /** verified — ro'yxatdagilardan Adliya vazirligi reyestri bo'yicha tasdiqlanganlari; requests — fuqarolardan kelgan advokat so'rovlari; taken — ulardan advokat qabul qilganlari */
  lawyers: { approved: number; verified: number; pending: number; requests: number; taken: number };
  referrals: number;
  topTools: { id: string; title: string; n: number }[];
}

/** Bazadan alohida sanab olinadigan sonlar (qolganlari readStats va billingSummary ichida bor) */
export interface Tally {
  accToday: number;
  accSinceYesterday: number;
  bot: number;
  miniapp: number;
  site: number;
  payers: number;
  paidTotal: number;
  lawApproved: number;
  /** Ro'yxatdagi va reyestr bo'yicha tasdiqlangan advokatlar */
  lawVerified: number;
  lawPending: number;
  lawRequests: number;
  /** Yangi tartibdagi so'rovlar (`leads` to'plami) va ulardan qabul qilinganlari */
  leads: number;
  leadsTaken: number;
  /** Bugungi umumiy hisoblagichlar (ratelimit.ts dagi kunlik chegaralar shu sonlarga qo'yilgan) */
  budget: { agent: number; guide: number; tts: number; stt: number; analyze: number };
  referrals: number;
}

const DAY_MS = 86_400_000;
/** Toshkent vaqti bilan kun boshlanishi (UTC+5, yozgi vaqt yo'q) */
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00+05:00`);

type Day = Stats['days'][number];
const ev = (d: Day | undefined, k: string) => d?.events?.[k] || 0;

/** Bir kundagi savollar: ilova va botdagi matnli hamda ovozli savollar. Jonli suhbatni boshlash savol emas — u alohida qatorda */
export const questionsOf = (d: Day | undefined) => ev(d, 'message_text') + Math.max(0, ev(d, 'message_voice') - (d?.liveVoice || 0)) + ev(d, 'bot_text') + ev(d, 'bot_voice');

export function countsOf(days: (Day | undefined)[]): Counts {
  const sum = (f: (d: Day | undefined) => number) => days.reduce((a, d) => a + f(d), 0);
  return {
    questions: sum(questionsOf),
    tools: sum((d) => ev(d, 'tool_open')),
    documents: sum((d) => ev(d, 'doc_download') + ev(d, 'doc_print') + ev(d, 'doc_telegram')),
    analyses: sum((d) => ev(d, 'analyze')),
    live: sum((d) => ev(d, 'live_start')),
    voiceMin: Math.round(sum((d) => d?.voiceSec || 0) / 60),
  };
}

/**
 * Bitta chaqiruvning taxminiy narxi (AQSh dollari), hisob-faktura emas. liveMin — 18–21.12.2026 dagi haqiqiy Gemini hisobidan:
 * jonli ovozga tushgan summa / gaplashilgan daqiqalar ≈ 0,037 (QQSsiz); qolganlari 19.12.2026 dagi chama.
 */
export const UNIT_USD = { liveMin: 0.04, answer: 0.004, guide: 0.04, analysis: 0.02 } as const;

const TOOL_TITLES: Record<string, string> = { analysis: 'Hujjat tahlili', guide: "Qo'llanma" };
/** Vosita nomi; ro'yxatda yo'q identifikator (masalan, advokat yo'nalishi) vosita emas — reytingga kirmaydi */
const toolTitle = (id: string): string | undefined => (Object.hasOwn(CALCULATORS, id) ? CALCULATORS[id].title : Object.hasOwn(DOCUMENTS, id) ? DOCUMENTS[id].title : Object.hasOwn(TOOL_TITLES, id) ? TOOL_TITLES[id] : undefined);

/** Sof yig'uvchi: bazadan o'qilgan qismlardan hisobot tuzadi (sinovda bazasiz tekshiriladi) */
export function buildReport(stats: Stats, billing: BillingSummary, t: Tally, now = Date.now()): AdminReport {
  const [today, yesterday] = stats.days; // readStats kunlarni bugundan orqaga qarab beradi
  return {
    at: now,
    users: {
      telegram: stats.registered,
      today: t.accToday,
      yesterday: Math.max(0, t.accSinceYesterday - t.accToday),
      bot: t.bot,
      miniapp: t.miniapp,
      site: t.site,
      browsers: stats.totalUsers,
      browsersToday: today?.newUsers || 0,
      activeToday: today?.activeUsers || 0,
    },
    activity: { today: countsOf([today]), yesterday: countsOf([yesterday]), days14: countsOf(stats.days) },
    money: { payers: t.payers, proActive: billing.subscribers, pending: billing.pending, paid14d: billing.paid14d, revenue14d: billing.revenue14d, paidTotal: t.paidTotal },
    // Eski tartibda har fuqaroga bitta yozuv turardi, yangisida har so'rovga bitta: kattasi olinadi, hech biri yo'qolmaydi
    // Zaxira sanoq (faqat `verified` bo'yicha) ro'yxatdan chiqarilganlarni ham olishi mumkin: ro'yxatdagilardan ko'p ko'rsatilmaydi
    lawyers: { approved: t.lawApproved, verified: Math.min(t.lawVerified, t.lawApproved), pending: t.lawPending, requests: Math.max(t.lawRequests, t.leads), taken: t.leadsTaken },
    referrals: t.referrals,
    paid: paidOf(today, t.budget),
    topTools: Object.entries(stats.tools)
      .flatMap(([id, n]) => {
        const title = toolTitle(id);
        return title ? [{ id, title, n }] : [];
      })
      .sort((a, b) => b.n - a.n)
      .slice(0, 6),
  };
}

function paidOf(today: Day | undefined, b: Tally['budget']): AdminReport['paid'] {
  // Botdagi javoblar umumiy hisoblagichga kirmaydi (ular /api/agent orqali o'tmaydi) — hodisalardan qo'shiladi
  const answers = b.agent + ev(today, 'bot_text') + ev(today, 'bot_voice');
  const liveMin = Math.round((today?.voiceSec || 0) / 6) / 10;
  const usd = liveMin * UNIT_USD.liveMin + answers * UNIT_USD.answer + b.guide * UNIT_USD.guide + b.analyze * UNIT_USD.analysis;
  return { answers, guides: b.guide, analyses: b.analyze, voice: b.tts, heard: b.stt, liveMin, geminiUsd: Math.round(usd * 10) / 10 };
}

const ZERO: Tally = { accToday: 0, accSinceYesterday: 0, bot: 0, miniapp: 0, site: 0, payers: 0, paidTotal: 0, lawApproved: 0, lawVerified: 0, lawPending: 0, lawRequests: 0, leads: 0, leadsTaken: 0, referrals: 0, budget: { agent: 0, guide: 0, tts: 0, stt: 0, analyze: 0 } };

async function tally(now: number): Promise<Tally> {
  const d = await getDb();
  if (!d) return ZERO;
  const today = dayStart(toshkentDay(now));
  const acc = d.collection('accounts');
  const law = d.collection('lawyers');
  const n = async (q: { count(): { get(): Promise<{ data(): { count: number } }> } }) => (await q.count().get()).data().count;
  const { Filter } = await import('firebase-admin/firestore');
  // Shu joydan kirganlar: birinchi kirishi shu yerda bo'lganlar yoki keyin shu yerdan ham kirganlar (`seen` yangi maydon, eski hisoblarda yo'q)
  const used = (s: string) => n(acc.where(Filter.or(Filter.where('source', '==', s), Filter.where(`seen.${s}`, '==', true)))).catch(() => n(acc.where('source', '==', s)));
  // Faqat tenglik shartlari: baza ularni bitta maydonli indekslardan birlashtiradi, murakkab indeks kerak emas.
  // Baza baribir rad etsa — bitta maydon bo'yicha sanoq (buildReport uni ro'yxatdagilar soni bilan cheklaydi)
  const verified = () => n(law.where('status', '==', 'approved').where('verified', '==', true)).catch(() => n(law.where('verified', '==', true)));
  const [accToday, accSinceYesterday, bot, miniapp, site, payers, paidTotal, lawApproved, lawVerified, lawPending, lawRequests, leads, leadsTaken, referrals] = await Promise.all([
    n(acc.where('firstSeen', '>=', today)),
    n(acc.where('firstSeen', '>=', today - DAY_MS)),
    used('bot'),
    used('miniapp'),
    used('widget'),
    n(acc.where('paidTotal', '>', 0)),
    n(d.collection('payments').where('status', '==', 'approved')),
    n(law.where('status', '==', 'approved')),
    verified(),
    n(law.where('status', '==', 'pending')),
    n(d.collection('lawyerRequests')),
    n(d.collection('leads')),
    n(d.collection('leads').where('status', '==', 'taken')),
    n(d.collection('referrals')),
  ]);
  const day = toshkentDay(now);
  const spent = async (name: keyof Tally['budget']) => ((await d.doc(`ratelimit/budget:${name}:${day}`).get()).get('n') as number | undefined) || 0;
  const [agent, guide, tts, stt, analyze] = await Promise.all([spent('agent'), spent('guide'), spent('tts'), spent('stt'), spent('analyze')]);
  return { accToday, accSinceYesterday, bot, miniapp, site, payers, paidTotal, lawApproved, lawVerified, lawPending, lawRequests, leads, leadsTaken, referrals, budget: { agent, guide, tts, stt, analyze } };
}

/**
 * Hisobot. `pre` berilsa, statistika va to'lovlar qayta o'qilmaydi (/api/stats ularni o'zi ham qaytaradi).
 * Bot uchun hisoblar ro'yxati o'qilmaydi: unga faqat sonlar kerak.
 */
export async function adminReport(pre?: { stats: Stats; billing: BillingSummary }, now = Date.now()): Promise<AdminReport> {
  const [stats, billing, t] = await Promise.all([pre?.stats ?? readStats(14, { accounts: 0 }), pre?.billing ?? billingSummary(), tally(now)]);
  return buildReport(stats, billing, t, now);
}

const stamp = (ms: number) => {
  const iso = new Date(ms + 5 * 3_600_000).toISOString(); // Toshkent vaqti
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}, ${iso.slice(11, 19)}`;
};
const num = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/[\u00a0\u202f,]/g, ' ');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Botdagi «Statistika» xabari (Telegram HTML) */
export function statsText(r: AdminReport): string {
  const a = r.activity;
  const row = (label: string, k: keyof Counts, unit = '') => `${label}: <b>${num(a.today[k])}</b> · ${num(a.yesterday[k])} · ${num(a.days14[k])}${unit}`;
  const tools = r.topTools.length ? r.topTools.map((x) => `${esc(x.title)} — ${num(x.n)}`).join('\n') : "hali ma'lumot yo'q";
  return [
    `📊 <b>Davo statistikasi</b>`,
    `<i>${stamp(r.at)} · jonli ma'lumot</i>`,
    '',
    `👥 <b>Foydalanuvchilar</b>`,
    `Telegram orqali kirganlar: <b>${num(r.users.telegram)}</b> (bugun +${num(r.users.today)}, kecha +${num(r.users.yesterday)})`,
    `Kirgan joyi: bot ${num(r.users.bot)} · Mini App ${num(r.users.miniapp)} · sayt ${num(r.users.site)}`,
    `Saytni ochgan brauzerlar: <b>${num(r.users.browsers)}</b> (bugun +${num(r.users.browsersToday)}, bugun faol ${num(r.users.activeToday)})`,
    '',
    `💬 <b>Faollik</b> — bugun · kecha · 14 kun`,
    row('Savollar', 'questions'),
    row('Ochilgan vositalar (ilovada)', 'tools'),
    row('Hujjatlar (yuklab olingan, yuborilgan)', 'documents'),
    row('Hujjat tahlili', 'analyses'),
    row('Jonli suhbat', 'live', ' marta'),
    row('Jonli suhbat vaqti', 'voiceMin', ' daqiqa'),
    '',
    `💸 <b>Bugungi to'lovli chaqiruvlar</b>`,
    `Javob ${num(r.paid.answers)} · qo'llanma ${num(r.paid.guides)} · hujjat tahlili ${num(r.paid.analyses)} · ovoz ${num(r.paid.voice)} · nutqni tanish ${num(r.paid.heard)} · jonli suhbat ${String(r.paid.liveMin).replace('.', ',')} daq`,
    `Gemini sarfi taxminan <b>${String(r.paid.geminiUsd).replace('.', ',')} $</b> (aniq son: aistudio.google.com/spend)`,
    '',
    `💳 <b>To'lovlar</b>`,
    `To'lagan foydalanuvchilar: <b>${num(r.money.payers)}</b>`,
    `Tasdiqlangan to'lovlar: <b>${num(r.money.paidTotal)}</b> ta (14 kunda ${num(r.money.paid14d)} ta, ${formatSum(r.money.revenue14d)})`,
    `PRO faol: <b>${num(r.money.proActive)}</b> (advokatlarga berilgan bepul oy bilan)`,
    `Kutayotgan cheklar: <b>${num(r.money.pending)}</b>`,
    '',
    `⚖️ <b>Advokatlar</b>`,
    `Ro'yxatda: <b>${num(r.lawyers.approved)}</b> · arizasi kutmoqda: <b>${num(r.lawyers.pending)}</b> · reyestr bo'yicha tasdiqlangan: <b>${num(r.lawyers.verified)}</b>`,
    `Fuqarolardan advokat so'rovi: <b>${num(r.lawyers.requests)}</b> · advokat qabul qilgan: <b>${num(r.lawyers.taken)}</b>`,
    '',
    `🎁 Taklif orqali kelganlar: <b>${num(r.referrals)}</b>`,
    '',
    `🧰 <b>Eng ko'p ochilgan</b>`,
    tools,
  ].join('\n');
}
