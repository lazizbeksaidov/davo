// Admin uchun jonli hisobot. Botdagi «Statistika» ekrani va saytdagi /admin paneli shu bitta manbadan oladi,
// shuning uchun ikkala joyda ham sonlar bir xil chiqadi. Shaxsiy ma'lumot yo'q: faqat sonlar.
import { CALCULATORS } from '../domain/calculators/index.js';
import { DOCUMENTS } from '../domain/documents.js';
import { billingSummary, formatSum, type BillingSummary } from './billing.js';
import { getDb, readStats, toshkentDay, type Stats } from './store.js';

export interface Counts {
  /** Foydalanuvchi bergan savollar: saytda va botda, yozma va ovozli */
  questions: number;
  /** Ochilgan kalkulyator va arizalar */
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
    bot: number;
    miniapp: number;
    site: number;
    /** Saytni ochgan alohida brauzerlar (anonim) */
    browsers: number;
    browsersToday: number;
    activeToday: number;
  };
  activity: { today: Counts; yesterday: Counts; days14: Counts };
  money: { subscribers: number; pending: number; paid14d: number; revenue14d: number; paidTotal: number };
  lawyers: { approved: number; pending: number; requests: number };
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
  paidTotal: number;
  lawApproved: number;
  lawPending: number;
  lawRequests: number;
  referrals: number;
}

const DAY_MS = 86_400_000;
/** Toshkent vaqti bilan kun boshlanishi (UTC+5, yozgi vaqt yo'q) */
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00+05:00`);

type Day = Stats['days'][number];
const ev = (d: Day | undefined, k: string) => d?.events?.[k] || 0;

export function countsOf(days: (Day | undefined)[]): Counts {
  const sum = (f: (d: Day | undefined) => number) => days.reduce((a, d) => a + f(d), 0);
  return {
    questions: sum((d) => ev(d, 'message_text') + ev(d, 'message_voice') + ev(d, 'bot_text') + ev(d, 'bot_voice')),
    tools: sum((d) => ev(d, 'tool_open')),
    documents: sum((d) => ev(d, 'doc_download') + ev(d, 'doc_print') + ev(d, 'doc_telegram')),
    analyses: sum((d) => ev(d, 'analyze')),
    live: sum((d) => ev(d, 'live_start')),
    voiceMin: Math.round(sum((d) => d?.voiceSec || 0) / 60),
  };
}

const TOOL_TITLES: Record<string, string> = { analysis: 'Hujjat tahlili' };
const toolTitle = (id: string) => (Object.hasOwn(CALCULATORS, id) ? CALCULATORS[id].title : Object.hasOwn(DOCUMENTS, id) ? DOCUMENTS[id].title : Object.hasOwn(TOOL_TITLES, id) ? TOOL_TITLES[id] : id);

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
    money: { subscribers: billing.subscribers, pending: billing.pending, paid14d: billing.paid14d, revenue14d: billing.revenue14d, paidTotal: t.paidTotal },
    lawyers: { approved: t.lawApproved, pending: t.lawPending, requests: t.lawRequests },
    referrals: t.referrals,
    topTools: Object.entries(stats.tools)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([id, n]) => ({ id, title: toolTitle(id), n })),
  };
}

const ZERO: Tally = { accToday: 0, accSinceYesterday: 0, bot: 0, miniapp: 0, site: 0, paidTotal: 0, lawApproved: 0, lawPending: 0, lawRequests: 0, referrals: 0 };

async function tally(now: number): Promise<Tally> {
  const d = await getDb();
  if (!d) return ZERO;
  const today = dayStart(toshkentDay(now));
  const acc = d.collection('accounts');
  const law = d.collection('lawyers');
  const n = async (q: { count(): { get(): Promise<{ data(): { count: number } }> } }) => (await q.count().get()).data().count;
  const [accToday, accSinceYesterday, bot, miniapp, site, paidTotal, lawApproved, lawPending, lawRequests, referrals] = await Promise.all([
    n(acc.where('firstSeen', '>=', today)),
    n(acc.where('firstSeen', '>=', today - DAY_MS)),
    n(acc.where('source', '==', 'bot')),
    n(acc.where('source', '==', 'miniapp')),
    n(acc.where('source', '==', 'widget')),
    n(d.collection('payments').where('status', '==', 'approved')),
    n(law.where('status', '==', 'approved')),
    n(law.where('status', '==', 'pending')),
    n(d.collection('lawyerRequests')),
    n(d.collection('referrals')),
  ]);
  return { accToday, accSinceYesterday, bot, miniapp, site, paidTotal, lawApproved, lawPending, lawRequests, referrals };
}

/** Hisobot. `pre` berilsa, statistika va to'lovlar qayta o'qilmaydi (/api/stats ularni o'zi ham qaytaradi). */
export async function adminReport(pre?: { stats: Stats; billing: BillingSummary }, now = Date.now()): Promise<AdminReport> {
  const [stats, billing, t] = await Promise.all([pre?.stats ?? readStats(14), pre?.billing ?? billingSummary(), tally(now)]);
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
    `bot ${num(r.users.bot)} · Mini App ${num(r.users.miniapp)} · sayt ${num(r.users.site)}`,
    `Saytni ochgan brauzerlar: <b>${num(r.users.browsers)}</b> (bugun +${num(r.users.browsersToday)}, bugun faol ${num(r.users.activeToday)})`,
    '',
    `💬 <b>Faollik</b> — bugun · kecha · 14 kun`,
    row('Savollar', 'questions'),
    row('Hisob-kitob va arizalar', 'tools'),
    row('Hujjatlar', 'documents'),
    row('Hujjat tahlili', 'analyses'),
    row('Jonli suhbat', 'live', ' marta'),
    row('Jonli suhbat vaqti', 'voiceMin', ' daqiqa'),
    '',
    `💳 <b>To'lovlar</b>`,
    `Faol obunachilar: <b>${num(r.money.subscribers)}</b>`,
    `Tasdiqlangan to'lovlar: <b>${num(r.money.paidTotal)}</b> ta (14 kunda ${num(r.money.paid14d)} ta, ${formatSum(r.money.revenue14d)})`,
    `Kutayotgan cheklar: <b>${num(r.money.pending)}</b>`,
    '',
    `⚖️ <b>Advokatlar</b>`,
    `Ro'yxatda: <b>${num(r.lawyers.approved)}</b> · arizasi kutmoqda: <b>${num(r.lawyers.pending)}</b>`,
    `Fuqarolardan advokat so'rovi: <b>${num(r.lawyers.requests)}</b>`,
    '',
    `🎁 Taklif orqali kelganlar: <b>${num(r.referrals)}</b>`,
    '',
    `🧰 <b>Eng ko'p ochilgan</b>`,
    tools,
  ].join('\n');
}
