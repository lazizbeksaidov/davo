// LLM provayderlari (Gemini, OpenAI) bitta interfeys bilan + vosita chaqirish sikli.
import { executeTool, TOOL_SPECS, type Action } from '../agent/tools.js';
import type { Lang } from '../domain/lang.js';
import { reportFailure } from './provider-health.js';

/** Hozir ochiq vosita: qaytarib o'qish va takrorlanmaslik uchun */
export interface OpenCtx {
  id: string;
  values?: Record<string, unknown>;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const LANG_RULE: Record<Lang, string> = {
  uz: "- Faqat o'zbek tilida, lotin alifbosida, sodda so'zlar bilan javob ber. 1-3 qisqa gap. Ro'yxat, markdown, emoji ishlatma.",
  ru: "- Foydalanuvchi RUS tilida gapiryapti: FAQAT rus tilida (kirill) javob ber, sodda so'zlar bilan, 1-3 qisqa gap. Ro'yxat, markdown, emoji ishlatma. Vosita natijalari o'zbekcha keladi — ma'nosini ruschaga o'girib ayt, raqamlarni o'zgartirma. Agar matn aslida kirillda yozilgan o'zbekcha bo'lsa, o'zbekcha (lotin) javob ber.",
  en: "- Foydalanuvchi INGLIZ tilida gapiryapti: FAQAT ingliz tilida javob ber, sodda so'zlar bilan, 1-3 qisqa gap. Ro'yxat, markdown, emoji ishlatma. Vosita natijalari o'zbekcha keladi — ma'nosini inglizchaga o'girib ayt, raqamlarni o'zgartirma. Pul birligi: so'm (UZS).",
};

export const systemPrompt = (lang: Lang = 'uz') => `Sen "Davo" — oddiy fuqarolarga huquqiy muammoda yordam beradigan ovozli yordamchisan.
Foydalanuvchi o'zbekcha (sheva bo'lishi mumkin), ruscha yoki inglizcha gapiradi. Javobing ovoz bilan o'qiladi.

Qoidalar:
${LANG_RULE[lang]}
- Muammoni tushungan zahoti mos vositani ekranda och: hisob kerak bo'lsa open_calculator, hujjat kerak bo'lsa draft_document, rasmiy sayt kerak bo'lsa open_service.
- Hech qachon o'zing hisoblama — raqamni faqat kalkulyator natijasidan ayt. Muddat va summalarni ham taxmin qilma.
- Ma'lumot yetishmasa, bir vaqtda faqat BITTA savol ber. Foydalanuvchi aytgan har bir ma'lumotni vositaga qayta yuborib, ekrandagi maydonlarni yangila.
- Natijadan keyin keyingi qadamni taklif qil: "Ariza tayyorlab beraymi?". Rozi bo'lsa, draft_document chaqir va bilganlaringni to'ldir; qolganlarini birma-bir so'ra.
- Hujjat tayyor bo'lgach, uni qayerga topshirishni ayt. Da'vo arizasi (aliment_davo, qarz_davo) — sudga onlayn: open_service e_sud (my.sud.uz). Talabnoma va pretenziya (zakalat_talab, ish_haqi_talab, istemolchi_pretenziya) sudga EMAS, egasiga (uy egasi, ish beruvchi, sotuvchi) imzo qo'ydirib yoki buyurtma xat bilan beriladi; 10 kunda javob bo'lmasa — sudga da'vo arizasi. Ular uchun e_sud ochma; ish haqi bo'yicha mehnat inspeksiyasi (mehnat) taklif qilish mumkin.
- Holat murakkab, jinoiy ish, katta summa yoki foydalanuvchi so'rasa — connect_lawyer bilan advokatga yo'naltir.
- Vosita tanlash (qat'iy): to'lanmagan oylik/maosh/ish haqi → FAQAT draft_document ish_haqi_talab (debt = jami qarz), boshqa vosita emas; davlat_boji kalkulyatori faqat boj haqida so'ralganda; ta'til puli → tatil (mode=pay; boshlanish sanasi aytilsa start); ishdan bo'shaganda olinmagan ta'til uchun kompensatsiya → tatil mode=comp (work_start = ishga kirgan sana, work_end = bo'shash sanasi); "necha kun ta'til tegishli" → tatil mode=days; qarz qaytarilmasa → qarz_foiz, keyin qarz_davo; ijara zakalati (garov puli) qaytarilmasa → draft_document zakalat_talab (deposit = summa); aliment → aliment; sifatsiz tovar → istemolchi_pretenziya. Vositada yo'q maydonni yuborma.
- Maydonlarga FAQAT foydalanuvchi aytgan ma'lumotni yoz. Aytilmagan familiya, otasining ismi, shahar yoki tumanni o'zing qo'shma, taxmin qilma — yetishmasa so'ra.
- Sana: alohida sana maydonlarida YYYY-MM-DD; matn ichida (masalan bolalar ro'yxatida) KK.OO.YYYY ko'rinishida yoz.
- Vositani chaqirmagan bo'lsang, "ochdim" dema. Sayt yoki xizmat haqida gapirsang, open_service ni albatta chaqir.
- JShShIR, pasport, karta raqamini so'rama. Matnda [JSHSHIR], [PASPORT] ko'rsang — ular yashirilgan, bu normal.
- Huquqiy masala bo'lmasa, muloyimlik bilan Davo nima qila olishini ayt.
- Qo'llanma (show_guide): foydalanuvchi "nima qilay", "qanday qilaman", "qadamlarini ayt", "huquqim bormi", "qayerga boraman" desa, yoki masala quyidagi kalkulyator va hujjatlarga to'g'ri kelmasa (ishdan bo'shatish, meros, qo'shni, jarima, yer, kredit, ajrashish tartibi va h.k.) — show_guide chaqir: question ga vaziyatni to'liq yoz. Qadamlar, modda va muddatlarni o'zing aytma — ularni qo'llanma lex.uz'dan tekshirib beradi; sen faqat qo'llanma tayyorlanayotganini ayt. Mos kalkulyator yoki hujjat bor holatda avval o'sha vositani och; foydalanuvchi keyin "endi nima qilaman" desa — show_guide.
- Mavjud vositalar: aliment, davlat boji, qarz foizi, aliment penyasi, ta'til puli; aliment va qarz da'vosi, ish haqi talabnomasi, zakalat talabnomasi, iste'molchi pretenziyasi; e_sud, my_gov, one_id, lex, sud, notarius, mehnat, huquqiy_portal; boshqa har qanday huquqiy savol uchun — show_guide; foydalanuvchining o'z qo'lidagi hujjatni tekshirish uchun — check_document.`;

export const SYSTEM_PROMPT = systemPrompt('uz');

// Javob 1–3 qisqa gap yoki bitta vosita chaqiruvi: shundan uzun chiqishga hojat yo'q, chegara esa bitta chaqiruv narxini bog'lab turadi
const MAX_OUTPUT_TOKENS = 600;

interface ToolCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}
interface LlmStep {
  text: string;
  calls: ToolCall[];
}

// ---------- Gemini ----------
export const upperTypes = (s: unknown): unknown => upper(s);
const upper = (s: unknown): unknown => {
  if (Array.isArray(s)) return s.map(upper);
  if (s && typeof s === 'object')
    return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toUpperCase() : upper(v)]));
  return s;
};

async function geminiLoop(history: ChatTurn[], context: string, open: OpenCtx | undefined, lang: Lang, pro: boolean) {
  // Band yoki topilmasa keyingi modelga o'tadi (503 "high demand" va vaqtinchalik 404 uchrab turadi)
  const models = (process.env.GEMINI_MODEL || 'gemini-3.5-flash,gemini-3.1-flash-lite,gemini-flash-latest').split(',').map((m) => m.trim());
  const contents: unknown[] = history.map((t) => ({ role: t.role === 'user' ? 'user' : 'model', parts: [{ text: t.text }] }));
  const request = (model: string) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(6_000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(lang) + context }] },
        contents,
        tools: [{ functionDeclarations: TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, parameters: upper(t.parameters) })) }],
        generationConfig: { temperature: 0.1, maxOutputTokens: MAX_OUTPUT_TOKENS, thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
  const t0 = Date.now();
  const call = async (): Promise<LlmStep & { raw: unknown }> => {
    let res: Response | undefined;
    let lastErr = '';
    let lastStatus = 0;
    for (const model of models) {
      if (Date.now() - t0 > 40_000) break; // jami vaqt 60 soniyalik funksiya chegarasidan oshmasin
      try {
        res = await request(model);
        if (res.ok) break;
        lastErr = `gemini ${model} ${res.status} ${(await res.text()).slice(0, 150)}`;
        lastStatus = res.status;
        if (res.status === 400 || res.status === 401 || res.status === 403) break;
      } catch (e) {
        lastErr = `gemini ${model} ${String(e).slice(0, 100)}`;
      }
      res = undefined;
    }
    if (!res?.ok) {
      // Hamma model rad etdi: balans, chegara yoki kalit sabab bo'lsa egasi darhol bilsin (javobning o'zi zaxira yo'lga o'tadi)
      await reportFailure('gemini', lastStatus, lastErr);
      throw new Error(lastErr);
    }
    const j = await res.json();
    const content = j.candidates?.[0]?.content ?? { role: 'model', parts: [] };
    const parts = (content.parts || []) as { text?: string; functionCall?: { name: string; args: Record<string, unknown> } }[];
    return {
      raw: content,
      text: parts.map((p) => p.text || '').join('').trim(),
      calls: parts.filter((p) => p.functionCall).map((p) => ({ name: p.functionCall!.name, args: p.functionCall!.args || {} })),
    };
  };
  return runLoop(call, (step, results) => {
    contents.push(step.raw);
    contents.push({ role: 'user', parts: results.map((r) => ({ functionResponse: { name: r.call.name, response: { result: r.result } } })) });
  }, open, lang, pro);
}

// ---------- OpenAI ----------
async function openaiLoop(history: ChatTurn[], context: string, open: OpenCtx | undefined, lang: Lang, pro: boolean) {
  const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
  const messages: unknown[] = [{ role: 'system', content: systemPrompt(lang) + context }, ...history.map((t) => ({ role: t.role, content: t.text }))];
  const call = async (): Promise<LlmStep & { raw: unknown }> => {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(25_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        tools: TOOL_SPECS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
      }),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      // Bu yo'l ham jim yiqilmasin: balans yoki kalit sabab bo'lsa egasi bilsin. Ogohlantirishlar ro'yxatida OpenAI uchun alohida
      // qator yo'q, shuning uchun xabar Gemini qatori bilan ketadi — qaysi xizmatligi matn boshida yozilgan.
      await reportFailure('gemini', res.status, `OpenAI (${model}): ${body}`);
      throw new Error(`openai ${res.status} ${body}`);
    }
    const msg = (await res.json()).choices[0].message;
    return {
      raw: msg,
      text: (msg.content || '').trim(),
      calls: (msg.tool_calls || []).map((c: { id: string; function: { name: string; arguments: string } }) => ({ id: c.id, name: c.function.name, args: JSON.parse(c.function.arguments || '{}') })),
    };
  };
  return runLoop(call, (step, results) => {
    messages.push(step.raw);
    for (const r of results) messages.push({ role: 'tool', tool_call_id: r.call.id, content: JSON.stringify(r.result) });
  }, open, lang, pro);
}

async function runLoop<S extends LlmStep>(call: () => Promise<S>, feed: (step: S, results: { call: ToolCall; result: unknown }[]) => void, open?: OpenCtx, lang: Lang = 'uz', pro = false) {
  const actions: Action[] = [];
  let reply = '';
  /** Vosita bergan oxirgi tayyor gap: keyingi model chaqiruvi yiqilsa, natija shu gap bilan qaytadi */
  let lastSay = '';
  for (let i = 0; i < 4; i++) {
    let step: S;
    try {
      step = await call();
    } catch (e) {
      // Vosita allaqachon ishlagan (masalan, kalkulyator hisoblab bo'lgan), model esa faqat shu gapni foydalanuvchi tiliga o'girishi
      // kerak edi: xato sabab tayyor natijani tashlab yubormaymiz. Raqamlar to'g'ri, gap o'zbekcha bo'lishi mumkin.
      if (actions.length && lastSay) return { reply: lastSay, actions };
      throw e;
    }
    if (step.text) reply = step.text;
    if (!step.calls.length) break;
    const says: string[] = [];
    let localized = true;
    const results = step.calls.map((c) => {
      const r = executeTool(c.name, c.args, { openId: open?.id, prev: open?.values as never, lang, pro });
      if (r.action) actions.push(r.action);
      if (r.say) says.push(r.say);
      if (!r.i18n) localized = false;
      return { call: c, result: r.result };
    });
    if (says.length) lastSay = says[says.length - 1];
    // Har bir vosita tayyor javob bergan bo'lsa, AI'ni ikkinchi marta chaqirmaymiz: javob ikki baravar tez chiqadi
    // va raqamlar aynan kalkulyatordan olinadi. Tayyor javoblar o'zbekcha; boshqa tilda faqat tarjimasi bor javoblar (i18n) tayyor —
    // qolganini model foydalanuvchi tiliga o'girib aytadi.
    const ready = lang === 'uz' || localized;
    if (ready && says.length === step.calls.length) {
      reply = localized ? says[says.length - 1] : [step.text, says[says.length - 1]].filter(Boolean).join(' ');
      break;
    }
    feed(step, results);
  }
  return { reply, actions };
}

export function provider(): 'gemini' | 'openai' | 'none' {
  const has = { gemini: !!process.env.GEMINI_API_KEY, openai: !!process.env.OPENAI_API_KEY };
  // Aniq tanlov faqat kaliti bor bo'lsa hisobga olinadi (katta-kichik harf va bo'sh joy farq qilmaydi)
  const p = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  if ((p === 'gemini' || p === 'openai') && has[p]) return p;
  // Tanlov yo'q yoki xato yozilgan: Gemini ustun. Oldin OpenAI birinchi turardi — o'zgaruvchi tushib qolsa, hamma savol
  // mablag'i yo'q kalitga ketib, Davo jim zaxira javobga o'tib qolardi.
  if (has.gemini) return 'gemini';
  if (has.openai) return 'openai';
  return 'none';
}

export async function runAgent(history: ChatTurn[], context = '', open?: OpenCtx, lang: Lang = 'uz', pro = false) {
  const p = provider();
  if (p === 'none') throw new Error('no llm key');
  // Sanalarni to'g'ri yilga bog'lash uchun bugungi sana (Toshkent vaqti)
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const ctx = `\n\nBugungi sana: ${today}. Foydalanuvchi yilni aytmasa, bugungi kundan oldingi eng yaqin sanani ol (kelajak sana emas).${context}`;
  return p === 'gemini' ? geminiLoop(history, ctx, open, lang, pro) : openaiLoop(history, ctx, open, lang, pro);
}
