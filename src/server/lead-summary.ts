// Advokatga boradigan qisqa AI xulosasi: fuqaroning Davo bilan suhbatidan 3–5 qator (muammo, faktlar, nima istaydi, Davo nima qildi).
// Shunda advokat hammasini fuqarodan qaytadan so'rab o'tirmaydi. Xulosa ixtiyoriy: model javob bermasa yoki kechiksa so'rov xulosasiz ketadi.
// Modelga ketishdan oldin ham, modeldan kelgandan keyin ham shaxsiy raqamlar va kontaktlar yashiriladi (leads.ts, cleanText).
import { SUMMARY_MAX, SUMMARY_TURN_CHARS, SUMMARY_TURNS_MAX, type SummaryTurn } from '../domain/chat.js';
import type { Lang } from '../domain/lang.js';
import { cleanText } from './leads.js';
import { dbHealthy, getDb } from './store.js';

/** Xulosa so'rovni shundan ortiq kechiktirmaydi */
export const SUMMARY_TIMEOUT_MS = 8_000;
/** Botdagi suhbatni o'qish shundan ortiq kutilmaydi (baza osilib qolsa so'rov xulosasiz ketadi) */
const BOT_READ_MS = 2_500;
/** Fuqaroning o'z matni modelga shuncha belgigacha boradi */
const TEXT_CHARS = 1_000;

const LANG_NAME: Record<Lang, string> = { uz: "o'zbek tilida (lotin alifbosida)", ru: 'rus tilida', en: 'ingliz tilida' };

const instruction = (lang: Lang) => `Sen advokat uchun qisqa ish xulosasini yozasan. Quyida fuqaroning "Davo" yuridik yordamchisi bilan suhbati va advokatga yozgan so'zi.
Xulosani ${LANG_NAME[lang]} yoz: 3–5 ta qisqa qator, har biri yangi qatordan:
1) Muammo — bir gapda.
2) Asosiy faktlar: sanalar, summalar, tomonlar (kim bilan nizo: ish beruvchi, uy egasi, sotuvchi va h.k.).
3) Fuqaro nima istaydi.
4) Davo allaqachon nima qildi (hisob-kitob natijasi, tayyorlangan ariza yoki talabnoma) — bo'lsa.
Qoidalar: faqat suhbatda aytilgan faktlar; hech narsa qo'shma va taxmin qilma; maslahat va baho berma; xususiy shaxslarning ism-familiyasini yozma
(«ish beruvchi», «qarz oluvchi» de); [PASPORT], [telefon] kabi yashirilgan joylarni ochishga urinma. Oddiy matn: markdown, HTML, emoji yo'q.`;

/** Ilovadan yoki botdan kelgan suhbat: faqat to'g'ri ko'rinishdagi navbatlar, oxirgi SUMMARY_TURNS_MAX tasi, har biri kesilgan */
export function asTurns(raw: unknown): SummaryTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: SummaryTurn[] = [];
  // Juda uzun massiv bo'lsa ham faqat oxirgi qismi ko'riladi
  for (const t of raw.slice(-SUMMARY_TURNS_MAX * 4)) {
    if (!t || typeof t !== 'object') continue;
    const { role, text } = t as { role?: unknown; text?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') continue;
    const clean = Array.from(text.trim()).slice(0, SUMMARY_TURN_CHARS).join('');
    if (clean) out.push({ role, text: clean });
  }
  return out.slice(-SUMMARY_TURNS_MAX);
}

/** Fuqaroning botdagi so'nggi suhbati (botChats/<id>, ./bot-chat.ts). O'qib bo'lmasa yoki muddati o'tgan bo'lsa — bo'sh */
export async function botTurns(tgId: number): Promise<SummaryTurn[]> {
  try {
    // Baza hozir javob bermayotgan bo'lsa (store.ts uzgichi) o'qishga urinilmaydi: so'rov kechikmasin
    if (!dbHealthy()) return [];
    const d = await getDb();
    if (!d || !Number.isSafeInteger(tgId) || tgId <= 0) return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const snap = await Promise.race([d.doc(`botChats/${tgId}`).get(), new Promise<null>((ok) => (timer = setTimeout(() => ok(null), BOT_READ_MS)))]).finally(() => clearTimeout(timer));
    const data = snap?.data() as { messages?: unknown; expireAt?: { toMillis?: () => number } | Date } | undefined;
    if (!data) return [];
    const exp = data.expireAt instanceof Date ? data.expireAt.getTime() : typeof data.expireAt?.toMillis === 'function' ? data.expireAt.toMillis() : undefined;
    if (exp !== undefined && exp < Date.now()) return [];
    return asTurns(data.messages);
  } catch (e) {
    console.error('lead summary turns', String(e).slice(0, 120));
    return [];
  }
}

/** Modelga ketadigan matn: har navbat yashirilgan va kesilgan */
function transcript(turns: SummaryTurn[], text: string): string {
  const rows = turns.map((t) => `${t.role === 'user' ? 'Fuqaro' : 'Davo'}: ${cleanText(t.text, SUMMARY_TURN_CHARS)}`).filter((r) => !r.endsWith(': '));
  const own = cleanText(text, TEXT_CHARS);
  return [rows.length ? `Suhbat:\n${rows.join('\n')}` : '', own ? `Fuqaroning advokatga yozgani: ${own}` : ''].filter(Boolean).join('\n\n');
}

/** Model javobidan oddiy matn: markdown belgilari va bo'sh qatorlar olib tashlanadi */
const plain = (s: string) =>
  s
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/[*_`#>]+/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

async function gemini(prompt: string, lang: Lang, until: number): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const models = (process.env.GEMINI_SUMMARY_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash,gemini-3.1-flash-lite').split(',').map((m) => m.trim()).filter(Boolean);
  for (const model of models) {
    const left = until - Date.now();
    if (left < 500) break;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(left),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instruction(lang) }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } },
        }),
      });
      if (!res.ok) {
        console.error('lead summary', model, res.status);
        // Kalit yoki so'rov xato — boshqa model ham shuni aytadi
        if (res.status === 400 || res.status === 401 || res.status === 403) return null;
        continue;
      }
      const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const out = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      if (out.trim()) return out;
    } catch (e) {
      console.error('lead summary', model, String(e).slice(0, 120));
    }
  }
  return null;
}

/**
 * Advokat uchun qisqa xulosa. Xulosa qilinadigan narsa bo'lmasa (suhbat ham, matn ham bo'sh) model chaqirilmaydi.
 * Har qanday xato yoki SUMMARY_TIMEOUT_MS dan ortiq kechikish — null: so'rov xulosasiz yuboriladi.
 */
export async function summarizeCase(turns: SummaryTurn[], text: string, lang: Lang): Promise<string | null> {
  const prompt = transcript(asTurns(turns), typeof text === 'string' ? text : '');
  if (!prompt) return null;
  const until = Date.now() + SUMMARY_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = await Promise.race([gemini(prompt, lang, until), new Promise<null>((ok) => (timer = setTimeout(() => ok(null), SUMMARY_TIMEOUT_MS)))]);
    if (!raw) return null;
    return cleanText(plain(raw), SUMMARY_MAX) || null;
  } catch (e) {
    console.error('lead summary', String(e).slice(0, 120));
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
