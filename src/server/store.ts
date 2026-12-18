// Firestore bilan ishlash (firebase-admin). FIREBASE_SERVICE_ACCOUNT (JSON) bo'lmasa — hamma funksiya jim o'tadi.
// Saqlanadigan narsa minimal: anonim foydalanuvchi ID, hodisa turi, vosita nomi. Matn, ism, raqamlar saqlanmaydi.
import type { Firestore } from 'firebase-admin/firestore';

let db: Firestore | null | undefined;

async function getDb(): Promise<Firestore | null> {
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

export const EVENT_TYPES = ['visit', 'message_text', 'message_voice', 'tool_open', 'doc_download', 'doc_print', 'service_open', 'lawyer_request', 'agent_request', 'agent_fallback', 'rate_limited'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const day = (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10); // Toshkent vaqti

/** Hodisani kunlik hisoblagichga qo'shadi va foydalanuvchini belgilaydi */
export async function recordEvent(type: EventType, opts: { uid?: string; detail?: string } = {}) {
  const d = await getDb();
  if (!d) return;
  const { FieldValue } = await import('firebase-admin/firestore');
  const today = day();
  const batch = d.batch();
  // set(..., {merge}) ichida nuqtali kalit oddiy nom bo'lib qoladi, shuning uchun ichma-ich obyekt ishlatiladi
  const inc: Record<string, unknown> = { date: today, events: { [type]: FieldValue.increment(1) } };
  if (opts.detail) inc.details = { [type]: { [opts.detail.replace(/[^a-z0-9_]/gi, '_').slice(0, 40)]: FieldValue.increment(1) } };
  batch.set(d.doc(`daily/${today}`), inc, { merge: true });
  if (opts.uid && /^[a-z0-9-]{8,64}$/i.test(opts.uid)) {
    const uref = d.doc(`users/${opts.uid}`);
    batch.set(uref, { lastSeen: Date.now(), lastDay: today, events: FieldValue.increment(1) }, { merge: true });
    // Kunlik faol foydalanuvchilar: har kuni bir marta
    batch.set(d.doc(`daily/${today}/active/${opts.uid}`), { t: Date.now() }, { merge: true });
  }
  await batch.commit();
}

/** Yangi foydalanuvchini birinchi marta ko'rganda firstSeen yozadi */
export async function touchUser(uid: string) {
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
  days: { date: string; newUsers: number; activeUsers: number; events: Record<string, number> }[];
  tools: Record<string, number>;
}

export async function readStats(lastDays = 14): Promise<Stats> {
  const d = await getDb();
  if (!d) return { enabled: false, totalUsers: 0, days: [], tools: {} };
  const dates = Array.from({ length: lastDays }, (_, i) => day(Date.now() - i * 86_400_000));
  const [total, ...docs] = await Promise.all([d.collection('users').count().get(), ...dates.map((dt) => d.doc(`daily/${dt}`).get())]);
  const actives = await Promise.all(dates.map((dt) => d.collection(`daily/${dt}/active`).count().get()));
  const tools: Record<string, number> = {};
  const days = docs.map((snap, i) => {
    const data = (snap.data() || {}) as { newUsers?: number; events?: Record<string, number>; details?: Record<string, Record<string, number>> };
    for (const [k, v] of Object.entries(data.details?.tool_open || {})) tools[k] = (tools[k] || 0) + v;
    return { date: dates[i], newUsers: data.newUsers || 0, activeUsers: actives[i].data().count, events: data.events || {} };
  });
  return { enabled: true, totalUsers: total.data().count, days, tools };
}
