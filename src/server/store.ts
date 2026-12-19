// Firestore bilan ishlash (firebase-admin). FIREBASE_SERVICE_ACCOUNT (JSON) bo'lmasa — hamma funksiya jim o'tadi.
// Saqlanadigan narsa minimal: anonim foydalanuvchi ID, hodisa turi, vosita nomi. Matn, ism, raqamlar saqlanmaydi.
import type { Firestore } from 'firebase-admin/firestore';

let db: Firestore | null | undefined;

export async function getDb(): Promise<Firestore | null> {
  if (db !== undefined) return db;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return (db = null);
  try {
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(raw)) });
    db = getFirestore(app);
  } catch (e) {
    console.error('firestore init failed', String(e).slice(0, 200));
    db = null;
  }
  return db;
}

export const storeEnabled = async () => !!(await getDb());

export const EVENT_TYPES = ['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request', 'agent_request', 'agent_fallback', 'rate_limited', 'signup', 'login', 'doc_telegram', 'bot_start', 'stt_fail', 'live_start', 'live_limit', 'sub_interest', 'payment', 'bot_text', 'bot_voice', 'guide', 'guide_fail', 'onboard', 'analyze', 'analyze_fail', 'lawyer_lead', 'referral', 'lab'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const day = (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10); // Toshkent vaqti
export const toshkentDay = day;

/** Hodisani kunlik hisoblagichga qo'shadi va foydalanuvchini belgilaydi */
export async function recordEvent(type: EventType, opts: { uid?: string; detail?: string } = {}) {
  if (process.env.DAVO_NO_STATS) return; // mahalliy sinovlar haqiqiy statistikani buzmasin
  const d = await getDb();
  if (!d) return;
  const { FieldValue } = await import('firebase-admin/firestore');
  const today = day();
  const batch = d.batch();
  // set(..., {merge}) ichida nuqtali kalit oddiy nom bo'lib qoladi, shuning uchun ichma-ich obyekt ishlatiladi
  const inc: Record<string, unknown> = { date: today, events: { [type]: FieldValue.increment(1) } };
  if (opts.detail) inc.details = { [type]: { [opts.detail.replace(/[^a-z0-9_]/gi, '_').slice(0, 40)]: FieldValue.increment(1) } };
  batch.set(d.doc(`daily/${today}`), inc, { merge: true });
  if (type === 'visit' && opts.uid && /^[a-z0-9-]{8,64}$/i.test(opts.uid)) {
    const uref = d.doc(`users/${opts.uid}`);
    batch.set(uref, { lastSeen: Date.now(), lastDay: today, events: FieldValue.increment(1) }, { merge: true });
    // Kunlik faol foydalanuvchilar: har kuni bir marta
    batch.set(d.doc(`daily/${today}/active/${opts.uid}`), { t: Date.now() }, { merge: true });
  }
  await batch.commit();
}

/** Yangi foydalanuvchini birinchi marta ko'rganda firstSeen yozadi */
export async function touchUser(uid: string) {
  if (process.env.DAVO_NO_STATS) return;
  const d = await getDb();
  if (!d || !/^[a-z0-9-]{8,64}$/i.test(uid)) return;
  const ref = d.doc(`users/${uid}`);
  await d.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || !snap.get('firstSeen')) {
      tx.set(ref, { firstSeen: Date.now(), firstDay: day() }, { merge: true });
      const { FieldValue } = await import('firebase-admin/firestore');
      tx.set(d.doc(`daily/${day()}`), { newUsers: FieldValue.increment(1), date: day() }, { merge: true });
    }
  });
}

export type AccountSource = 'widget' | 'miniapp' | 'bot';

/** Telegram orqali ro'yxatdan o'tgan foydalanuvchi. Faqat ism, username va vaqtlar saqlanadi. */
export async function upsertAccount(u: { id: number; first_name?: string; last_name?: string; username?: string }, source: AccountSource, uid?: string): Promise<{ isNew: boolean }> {
  const d = await getDb();
  if (!d) return { isNew: false };
  const { FieldValue } = await import('firebase-admin/firestore');
  const ref = d.doc(`accounts/${u.id}`);
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 80);
  return d.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const isNew = !snap.exists;
    // Hisob boshqa yozuv bilan (faollik hisoblagichi, toifa) yaratilib qolgan bo'lsa ham birinchi kirish vaqti va joyi yoziladi
    const blank = !isNew && typeof snap.get('firstSeen') !== 'number';
    // `seen` — odam shu joydan kamida bir marta kirgan (bot, Mini App, sayt); `source` — birinchi kirgan joyi
    const data: Record<string, unknown> = { id: u.id, name, username: u.username || null, lastSeen: Date.now(), lastSource: source, seen: { [source]: true } };
    if (uid && /^[a-z0-9-]{8,64}$/i.test(uid)) data.uid = uid;
    if (isNew) Object.assign(data, { firstSeen: Date.now(), firstDay: day(), source, events: 0 });
    else if (blank) Object.assign(data, { firstSeen: Date.now(), firstDay: day(), source });
    tx.set(ref, data, { merge: true });
    tx.set(d.doc(`daily/${day()}`), { date: day(), events: { [isNew ? 'signup' : 'login']: FieldValue.increment(1) } }, { merge: true });
    return { isNew };
  });
}

/** Kirishda tanlangan toifa: fuqaro, advokat/yurist yoki tadbirkor */
export async function setAccountRole(tgId: number, role: string) {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ role }, { merge: true });
}

/** Advokat mijoz so'rovlarini olishga rozi (ro'yxat ochilganda xabar berish uchun) */
export async function markLawyerLead(tgId: number) {
  const d = await getDb();
  if (d) await d.doc(`accounts/${tgId}`).set({ lawyerLead: true, lawyerLeadAt: Date.now() }, { merge: true });
}

/** Hisoblar soni: maydon qiymati bo'yicha (admin hisoboti uchun) */
export async function countAccounts(field: 'role' | 'lawyerLead', value: string | boolean): Promise<number> {
  const d = await getDb();
  if (!d) return 0;
  return (await d.collection('accounts').where(field, '==', value).count().get()).data().count;
}

/** Ro'yxatdan o'tgan foydalanuvchining faolligi */
export async function touchAccount(tgId: number) {
  const d = await getDb();
  if (!d) return;
  const { FieldValue } = await import('firebase-admin/firestore');
  await d.doc(`accounts/${tgId}`).set({ lastSeen: Date.now(), events: FieldValue.increment(1) }, { merge: true });
}

/** Cheklov uchun umumiy hisoblagich. Firestore yo'q bo'lsa null qaytaradi. */
export async function incrementWindow(key: string, windowSec: number): Promise<number | null> {
  const d = await getDb();
  if (!d) return null;
  const { FieldValue } = await import('firebase-admin/firestore');
  const ref = d.doc(`ratelimit/${key.replace(/[/.]/g, '_')}`);
  await ref.set({ n: FieldValue.increment(1), expireAt: new Date(Date.now() + windowSec * 2000) }, { merge: true });
  const snap = await ref.get();
  return (snap.get('n') as number) ?? 1;
}

export interface Stats {
  enabled: boolean;
  totalUsers: number;
  /** `liveVoice` — message_voice hodisasining «jonli suhbat boshlandi» belgisi bilan kelgan qismi (bu savol emas) */
  days: { date: string; newUsers: number; activeUsers: number; voiceSec: number; events: Record<string, number>; liveVoice?: number }[];
  tools: Record<string, number>;
  registered: number;
  accounts: { id: number; name: string; username: string | null; source: string; firstSeen: number; lastSeen: number; events: number; wantsPro: boolean; plan: string | null }[];
}

/** O'tgan kunlar o'zgarmaydi: ularning hujjati va faollar soni shu server xotirasida saqlanadi, bazadan qayta o'qilmaydi */
const pastDays = new Map<string, { day: Stats['days'][number]; tools: Record<string, number> }>();

/**
 * Statistika. Bepul rejada baza kuniga 50 ming o'qish beradi, shuning uchun o'qishlar tejaladi:
 * o'tgan kunlar xotiradan olinadi, hisoblar ro'yxati esa cheklangan (`accounts: 0` — umuman o'qilmaydi, bot uchun).
 */
export async function readStats(lastDays = 14, opts: { accounts?: number } = {}): Promise<Stats> {
  const d = await getDb();
  if (!d) return { enabled: false, totalUsers: 0, days: [], tools: {}, registered: 0, accounts: [] };
  const limit = opts.accounts ?? 50;
  const today = day();
  const dates = Array.from({ length: lastDays }, (_, i) => day(Date.now() - i * 86_400_000));
  const fresh = dates.filter((dt) => dt === today || !pastDays.has(dt));
  const [total, registered, accSnap, docs, actives] = await Promise.all([
    d.collection('users').count().get(),
    d.collection('accounts').count().get(),
    limit > 0 ? d.collection('accounts').orderBy('firstSeen', 'desc').limit(limit).get() : null,
    Promise.all(fresh.map((dt) => d.doc(`daily/${dt}`).get())),
    Promise.all(fresh.map((dt) => d.collection(`daily/${dt}/active`).count().get())),
  ]);
  const loaded = new Map<string, { day: Stats['days'][number]; tools: Record<string, number> }>();
  fresh.forEach((dt, i) => {
    const data = (docs[i].data() || {}) as { newUsers?: number; voiceSec?: number; events?: Record<string, number>; details?: Record<string, Record<string, number>> };
    const entry = {
      day: { date: dt, newUsers: data.newUsers || 0, activeUsers: actives[i].data().count, voiceSec: Math.max(0, data.voiceSec || 0), events: data.events || {}, liveVoice: data.details?.message_voice?.live || 0 },
      tools: { ...(data.details?.tool_open || {}) },
    };
    loaded.set(dt, entry);
    if (dt !== today) pastDays.set(dt, entry);
  });
  if (pastDays.size > 60) for (const k of [...pastDays.keys()].slice(0, pastDays.size - 60)) pastDays.delete(k);
  const tools: Record<string, number> = {};
  const days = dates.map((dt) => {
    const entry = loaded.get(dt) ?? pastDays.get(dt)!;
    for (const [k, v] of Object.entries(entry.tools)) tools[k] = (tools[k] || 0) + v;
    return entry.day;
  });
  const accounts = (accSnap?.docs ?? []).map((a) => {
    const x = a.data();
    return { id: x.id as number, name: (x.name as string) || '', username: (x.username as string) || null, source: (x.source as string) || '', firstSeen: (x.firstSeen as number) || 0, lastSeen: (x.lastSeen as number) || 0, events: (x.events as number) || 0, wantsPro: !!x.wantsPro, plan: (x.plan as string) || null };
  });
  return { enabled: true, totalUsers: total.data().count, days, tools, registered: registered.data().count, accounts };
}
