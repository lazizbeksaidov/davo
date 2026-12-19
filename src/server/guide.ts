// Qadam-baqadam qo'llanma: model Google qidiruvi bilan lex.uz'dagi amaldagi hujjatni topadi va javobni shunga tayanib tuzadi.
// Usul: sohani aniqlash → rasmiy manbadan qidirish → faqat amaldagi normani olish → tuzilgan javob → manbalar ro'yxati.
import { parseGuide, type Guide, type GuideSource } from '../domain/guide.js';
import type { Lang } from '../domain/lang.js';
import { linkActs } from '../domain/legal-acts.js';
import { reportFailure } from './provider-health.js';

const LANG_NAME: Record<Lang, string> = { uz: "o'zbek tilida (lotin alifbosi)", ru: 'на русском языке', en: 'in English' };

const instruction = (lang: Lang, today: string) => `Sen O'zbekiston amaldagi qonunchiligi bo'yicha oddiy fuqarolarga amaliy yo'l-yo'riq beradigan yordamchisan. Bugungi sana: ${today}.

Ish tartibi:
1. Savol qaysi sohaga tegishli ekanini aniqla (mehnat, oila, fuqarolik, uy-joy, iste'molchi, ma'muriy, jinoyat va h.k.).
2. Google qidiruvi bilan avvalo lex.uz dan, kerak bo'lsa my.gov.uz, sud.uz, adliya va boshqa rasmiy saytlardan tegishli hujjatni top.
3. Hujjat AMALDA ekanini tekshir. Kuchini yo'qotgan yoki eski tahrirdagi hujjatga tayanma — yangisini qidir.
4. Faqat qidiruvda topganingga tayan. Modda raqamini faqat manbada ko'rgan bo'lsang yoz; ishonching komil bo'lmasa, modda raqamisiz yoz. Muddat, summa va foizni o'ylab topma.
5. Har bir qadamda KIM, QAYERGA, NIMA bilan murojaat qilishi aniq bo'lsin. Onlayn imkoniyat bo'lsa (my.gov.uz, my.sud.uz) ayt.
6. Shaxsiy ma'lumot so'rama. Savol huquqiy bo'lmasa (tibbiyot, investitsiya, siyosat) — summary da buni ayt va bitta qadamda mutaxassisga yo'naltir.

Javobni FAQAT shu JSON ko'rinishida qaytar (markdown, izoh va boshqa matnsiz):
{"summary":"2-3 gap: vaziyatga to'g'ridan-to'g'ri javob","steps":[{"title":"qisqa sarlavha","detail":"1-3 gap: nima qilish, qayerga, nima bilan"}],"documents":["kerakli hujjat"],"where":"asosiy murojaat joyi","deadline":"qonundagi muddat, bo'lmasa bo'sh satr","basis":["Hujjat nomi, modda — nima haqida"],"conclusion":"bir gaplik xulosa"}
steps: 3 tadan 6 tagacha, tartib bilan. Barcha matnlarni ${LANG_NAME[lang]} yoz; qonun nomlarini rasmiy nomida qoldirish mumkin.`;

interface Chunk {
  web?: { uri?: string; title?: string };
}

/** Qidiruv qaytargan vaqtinchalik havolani haqiqiy manzilga aylantiradi (lex.uz/... ko'rinsin) */
async function resolve(url: string): Promise<string> {
  // Faqat qidiruv xizmatining o'z yo'naltiruvchi manzili: server ixtiyoriy manzilga so'rov yubormasin
  if (!url.startsWith('https://vertexaisearch.cloud.google.com/')) return url;
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(2500) });
    const to = res.headers.get('location');
    return to && /^https?:\/\//.test(to) ? to : url;
  } catch {
    return url;
  }
}

const OFFICIAL = /(^|\.)(lex\.uz|gov\.uz|sud\.uz|adliya\.uz|advice\.uz|minjust\.uz|norma\.uz|mehnat\.uz|egov\.uz|e-notarius\.uz|huquqiyportal\.uz|cbu\.uz|soliq\.uz)$/;
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

async function sources(chunks: Chunk[]): Promise<GuideSource[]> {
  const seen = new Set<string>();
  const picked = chunks.filter((c) => c.web?.uri && !seen.has(c.web.uri) && seen.add(c.web.uri)).slice(0, 8);
  const resolved = await Promise.all(picked.map(async (c) => ({ title: c.web!.title || '', url: await resolve(c.web!.uri!) })));
  const out: GuideSource[] = [];
  for (const s of resolved) {
    const h = host(s.url);
    if (!h || !s.url.startsWith('https://') || h.includes('vertexaisearch') || out.some((o) => o.url === s.url)) continue;
    out.push({ title: h || s.title, url: s.url });
  }
  // Rasmiy sayt topilgan bo'lsa, faqat rasmiylar ko'rsatiladi (vikipediya va bloglar emas)
  // Faqat rasmiy saytlar manba sifatida ko'rsatiladi: blog yoki vikipediya "tekshirildi" degan belgini bermaydi
  return out.filter((o) => OFFICIAL.test(host(o.url))).slice(0, 5);
}

const NUDGE = "\n\n(Javob yozishdan oldin albatta Google qidiruvi bilan lex.uz dan tegishli amaldagi hujjatni top va faqat o'shanga tayan.)";

async function attempt(model: string, key: string, question: string, lang: Lang, today: string): Promise<Guide | null> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    signal: AbortSignal.timeout(22_000), // ikki urinish ham 60 soniyalik funksiya chegarasiga sig'ishi kerak
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instruction(lang, today) }] },
      contents: [{ role: 'user', parts: [{ text: question }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.1, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 160);
    await reportFailure('gemini', res.status, body); // balans yoki chegara sabab bo'lsa egasi darhol bilsin
    throw new Error(`${res.status} ${body}`);
  }
  const c = (await res.json()).candidates?.[0];
  const text = ((c?.content?.parts || []) as { text?: string }[]).map((p) => p.text || '').join('');
  const guide = parseGuide(text);
  if (!guide) throw new Error(`unparsable ${text.slice(0, 100)}`);
  guide.sources = await sources((c?.groundingMetadata?.groundingChunks || []) as Chunk[]);
  // Tilga olingan kodeks va qonunlarga to'g'ridan-to'g'ri havola: qidiruv manba qaytarmagan bo'lsa ham odam matnni ocha oladi
  guide.acts = linkActs(guide.basis, lang);
  return guide;
}

/**
 * Savolga qo'llanma. Xato yoki yaroqsiz javobda null.
 * Model qidiruvsiz (xotiradan) javob bergan bo'lsa, bir marta qayta so'raladi: manbasiz qo'llanma faqat oxirgi chora.
 */
export async function researchGuide(question: string, lang: Lang, opts: { retry?: boolean } = {}): Promise<Guide | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const models = (process.env.GEMINI_GUIDE_MODEL || 'gemini-3.5-flash,gemini-flash-latest').split(',').map((m) => m.trim());
  let unsourced: Guide | null = null;
  const t0 = Date.now();
  for (const model of models) {
    for (const q of [question, question + NUDGE]) {
      // Funksiya 60 soniyada to'xtatiladi: yangi urinishga 25 soniya qolmagan bo'lsa, bor natija qaytariladi
      if (Date.now() - t0 > 28_000) return unsourced;
      // Manbasiz javob bor: qayta so'rash faqat birinchi urinish tez tugagan bo'lsa (va bot uchun umuman emas)
      if (unsourced && (opts.retry === false || Date.now() - t0 > 14_000)) return unsourced;
      try {
        const guide = await attempt(model, key, q, lang, today);
        if (guide?.sources.length) return guide;
        unsourced ??= guide;
      } catch (e) {
        console.error('guide', model, String(e).slice(0, 200));
        break; // shu modelda xato — keyingisiga
      }
    }
    if (unsourced) break;
  }
  return unsourced;
}
