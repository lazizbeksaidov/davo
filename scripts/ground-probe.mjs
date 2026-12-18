// Sinov: Gemini "Google Search" bilan lex.uz dan manba topa oladimi?  node scripts/ground-probe.mjs "savol"
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const question = process.argv[2] || "Ish beruvchi 2 oydan beri oylik bermayapti. Qonun bo'yicha nima qilish kerak?";
const model = process.argv[3] || 'gemini-3.5-flash';
const t0 = Date.now();
const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
  body: JSON.stringify({
    systemInstruction: { parts: [{ text: "O'zbekiston amaldagi qonunchiligi bo'yicha qisqa javob ber. Faqat lex.uz dagi amaldagi hujjatlarga tayan, modda raqamini ayt." }] },
    contents: [{ role: 'user', parts: [{ text: question }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.1, thinkingConfig: { thinkingBudget: 0 } },
  }),
});
const j = await res.json();
console.log('status', res.status, 'ms', Date.now() - t0);
if (!res.ok) console.log(JSON.stringify(j).slice(0, 400));
const c = j.candidates?.[0];
console.log((c?.content?.parts || []).map((p) => p.text || '').join('').slice(0, 900));
const g = c?.groundingMetadata;
console.log('queries:', g?.webSearchQueries);
for (const ch of g?.groundingChunks || []) console.log(' -', ch.web?.title, '|', (ch.web?.uri || '').slice(0, 70));
