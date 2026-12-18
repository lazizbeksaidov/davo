// Tarjima lug'atini yangilash:  node scripts/i18n-build.mjs
// 1) Kalitlarni yig'adi: src/i18n-keys.ts (kalkulyator, hujjat, xizmat matnlari) + manba kodidagi t('...') chaqiruvlari.
// 2) Lug'atda (src/i18n-dict.json) yo'q kalitlarni Gemini bilan rus va ingliz tiliga o'giradi ("#" — raqam o'rni, saqlanadi).
// 3) Lug'atni yozadi. Natijani ko'zdan kechirib, kerak bo'lsa JSON'da qo'lda tuzating — qayta ishga tushirilganda ustidan yozilmaydi.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { createServer } from 'vite';

const ROOT = new URL('..', import.meta.url).pathname;
const DICT = join(ROOT, 'src/i18n-dict.json');
const env = parseEnv(readFileSync(join(ROOT, '.env'), 'utf8'));

const server = await createServer({ root: ROOT, server: { middlewareMode: true }, logLevel: 'silent', appType: 'custom' });
const { collectKeys } = await server.ssrLoadModule('/src/i18n-keys.ts');
const keys = new Set(collectKeys());
await server.close();

// Koddagi t('...') va t("...") (andozasiz satrlar)
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : /\.(tsx?|ts)$/.test(f) ? [join(dir, f)] : []));
const NUM = /\d+(?:[ \u00a0.,]\d+)*/g;
for (const file of walk(join(ROOT, 'src'))) {
  if (/\/server\/|i18n/.test(file)) continue;
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/\bt\(\s*(?:'((?:[^'\\]|\\.)+)'|"((?:[^"\\]|\\.)+)")\s*\)/g)) {
    const raw = (m[1] ?? m[2]).replace(/\\'/g, "'").replace(/\\"/g, '"');
    keys.add(raw.replace(NUM, '#'));
  }
}

const dict = JSON.parse(readFileSync(DICT, 'utf8'));
const missing = [...keys].filter((k) => !dict[k]);
console.log(`kalitlar: ${keys.size}, tarjima kerak: ${missing.length}`);

const SYSTEM = `You translate UI strings of "Davo", a legal-help app for citizens of Uzbekistan, from Uzbek (Latin) into Russian and English.
Rules:
- Return ONLY a JSON array; item i is ["<russian>", "<english>"] for input item i. Same length and order as the input.
- "#" marks a number placeholder: keep every "#" (same count, same order) exactly as it is. Do not add or remove any.
- Keep it short and natural for buttons and labels; plain language, no legalese beyond what the source has.
- Legal terms: use the standard terms of Uzbekistan's legislation in Russian (e.g. Mehnat kodeksi = Трудовой кодекс, Oila kodeksi = Семейный кодекс, Fuqarolik kodeksi = Гражданский кодекс, davlat boji = государственная пошлина, da'vo arizasi = исковое заявление, talabnoma = претензия/требование, aliment = алименты, BHM = БРВ, MIB = БПИ, modda = статья). English: Labour Code, Family Code, Civil Code, state duty (court fee), statement of claim, alimony.
- Currency "so'm" → "сум" in Russian, "UZS" in English. "kun" → "дн." / "days" when it follows a number.
- Do not translate proper names of sites (my.gov.uz, lex.uz, OneID) or the brand "Davo".
- Never invent facts or numbers; translate only what is written.`;

async function translate(batch) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(batch) }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  if (!res.ok) throw new Error(`gemini ${res.status} ${(await res.text()).slice(0, 200)}`);
  const text = (await res.json()).candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
  const out = JSON.parse(text);
  if (!Array.isArray(out) || out.length !== batch.length) throw new Error(`uzunlik mos emas: ${out?.length} / ${batch.length}`);
  return out;
}

const hashes = (s) => (s.match(/#/g) || []).length;
let added = 0;
for (let i = 0; i < missing.length; i += 40) {
  const batch = missing.slice(i, i + 40);
  let out;
  try {
    out = await translate(batch);
  } catch (e) {
    console.log('partiya xato, bittalab urinaman:', String(e).slice(0, 120));
    out = [];
    for (const k of batch) out.push(await translate([k]).then((x) => x[0], () => null));
  }
  batch.forEach((k, j) => {
    const v = out[j];
    // "#" soni mos kelmasa tarjima olinmaydi (raqamlar adashib ketmasin) — o'zbekchasi ko'rinadi
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && hashes(v[0]) === hashes(k) && hashes(v[1]) === hashes(k)) {
      dict[k] = [v[0], v[1]];
      added++;
    } else console.log('  olinmadi:', k.slice(0, 70));
  });
  console.log(`  ${Math.min(i + 40, missing.length)} / ${missing.length}`);
}
const sorted = Object.fromEntries(Object.entries(dict).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(DICT, JSON.stringify(sorted, null, 1) + '\n');
console.log(`qo'shildi: ${added}; lug'atda jami: ${Object.keys(sorted).length}`);
process.exit(0);
