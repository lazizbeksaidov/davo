// To'lovli xizmatlar (Gemini, ElevenLabs) balans, chegara yoki kalit sababli xato bera boshlasa — adminlarga botda ogohlantirish.
// Xizmat jim to'xtab qolmasin: egasi buni namoyish paytida emas, birinchi xatodayoq bilsin va balansni to'ldirsin.
// Har xizmat bo'yicha 30 daqiqada bitta xabar (hisob bazada — barcha serverlar uchun umumiy; baza yo'q bo'lsa shu server xotirasida).
import { adminIds } from './billing.js';
import { incrementWindow } from './store.js';
import { tg } from './telegram.js';

export type Provider = 'gemini' | 'elevenlabs_tts' | 'elevenlabs_stt';

const WINDOW_SEC = 1800;
const INFO: Record<Provider, { name: string; where: string; now: string }> = {
  gemini: {
    name: 'Gemini',
    where: "Balans yoki loyihaning oylik chegarasi tugagan bo'lishi mumkin: aistudio.google.com/billing va aistudio.google.com/spend",
    now: "Davo savollarga sodda zaxira javob beryapti; jonli suhbat, qo'llanma va hujjat tahlili ishlamasligi mumkin.",
  },
  elevenlabs_tts: {
    name: 'ElevenLabs (ovoz chiqarish)',
    where: "Kredit tugagan yoki bir vaqtda juda ko'p so'rov: elevenlabs.io/app/subscription",
    now: "Davo javoblarni matn bilan ko'rsatyapti (ovozsiz); jonli suhbat Gemini ovozida davom etadi.",
  },
  elevenlabs_stt: {
    name: 'ElevenLabs (nutqni tanish)',
    where: "Kredit tugagan yoki kalitda ruxsat yo'q: shu kalit ochilgan ElevenLabs hisobining «Usage» sahifasi",
    now: 'Davo nutqni Gemini orqali tanib turibdi — foydalanuvchi sezmaydi, lekin Gemini sarfi biroz oshadi.',
  },
};

/** O'zi tuzalmaydigan xato: pul, chegara yoki kalit (vaqtinchalik 5xx va uzilishlar bunga kirmaydi) */
export const needsOwner = (status: number) => status === 401 || status === 402 || status === 403 || status === 429;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const lastSent = new Map<Provider, number>();

/** Shu oynada birinchi xabarmi */
async function firstInWindow(provider: Provider, now: number): Promise<boolean> {
  const bucket = Math.floor(now / (WINDOW_SEC * 1000));
  const n = await incrementWindow(`alert:${provider}:${bucket}`, WINDOW_SEC).catch(() => null);
  if (n !== null) return n === 1;
  if (now - (lastSent.get(provider) ?? 0) < WINDOW_SEC * 1000) return false;
  lastSent.set(provider, now);
  return true;
}

/**
 * Xizmat xato qaytardi. Pul, chegara yoki kalit bilan bog'liq bo'lsa — adminlarga xabar (30 daqiqada bir marta).
 * Hech qachon xato tashlamaydi va javobni kechiktirmaslik uchun 3 soniyadan uzoq kutmaydi.
 */
export async function reportFailure(provider: Provider, status: number, body = '', now = Date.now()): Promise<void> {
  if (!needsOwner(status)) return;
  try {
    await Promise.race([
      (async () => {
        if (!(await firstInWindow(provider, now))) return;
        const i = INFO[provider];
        const text = `⚠️ <b>${i.name} xato beryapti</b> (${status})\n${i.where}\n\n<code>${esc(body.replace(/\s+/g, ' ').slice(0, 180))}</code>\n\n${i.now}`;
        for (const id of await adminIds()) await tg('sendMessage', { chat_id: id, text, parse_mode: 'HTML', disable_web_page_preview: true }).catch(() => {});
      })(),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch (e) {
    console.error('provider alert', String(e).slice(0, 120));
  }
}

/** Sinovlar uchun */
export const resetAlerts = () => lastSent.clear();
