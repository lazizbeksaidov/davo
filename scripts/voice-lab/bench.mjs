// Avtomatik benchmark:  node --env-file=.env scripts/voice-lab/bench.mjs [outDir]
// 1) Test gaplarni TTS bilan audioga aylantiradi (ElevenLabs va Gemini ovozlari).
// 2) Har bir audioni barcha STT'larga beradi: aniqlik (WER) va kechikish.
// 3) TTS kechikishini 3 marta o'lchaydi va audio fayllarni eshitish uchun saqlaydi.
// Eslatma: sintetik ovoz haqiqiy sheva emas — sheva bo'yicha yakuniy hukm jonli ovoz bilan (index.html).
import { mkdir, writeFile } from 'node:fs/promises';
import { STT, TTS, timed } from './providers.mjs';

const OUT = process.argv[2] || 'voice-lab-out';
const SENTENCES = [
  { id: 'aliment', text: "Ajrashdim, oyligim 5 million, 2 ta bolam bor. Aliment qancha bo'ladi?" },
  { id: 'qarz', text: "Qo'shnimga 10 million so'm qarz berganman, 3 oydan beri qaytarmayapti." },
  { id: 'mehnat_sheva', text: "Akajon, mani ishdan bo'shatvorishdi, oxirgi oyligimni ham bermay yuribdi, endi nima qilay?" },
  { id: 'ijara_sheva', text: "Uyni ijaraga obergandim, egasi zakalatni qaytarmayapti-ku, sudga bersam bo'ladimi?" },
  { id: 'mib', text: "MIB dan xat keldi, oyligimdan 25 foiz ushlab qolinar ekan." },
];
const SOURCE_VOICES = ['elevenlabs:eleven_v4_turbo', 'gemini:gemini-3.8-flash-tts'];

const norm = (s) =>
  s.toLowerCase().replace(/[‘’ʻʼ`´]/g, "'").replace(/[^a-z0-9'\s]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);

function wer(ref, hyp) {
  const r = norm(ref), h = norm(hyp);
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++)
    for (let j = 1; j <= h.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / r.length;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

await mkdir(OUT, { recursive: true });

// --- 1. audio tayyorlash ---
const clips = [];
for (const v of SOURCE_VOICES) {
  for (const s of SENTENCES) {
    const r = await timed(() => TTS[v](s.text));
    if (r.error) { console.error('source', v, s.id, r.error); continue; }
    const ext = r.out.mime === 'audio/wav' ? 'wav' : 'mp3';
    await writeFile(`${OUT}/src_${v.split(':')[0]}_${s.id}.${ext}`, r.out.audio);
    clips.push({ ...s, voice: v, ...r.out });
  }
}
console.log(`Audio: ${clips.length} ta`);

// --- 2. STT ---
const stt = {};
for (const p of Object.keys(STT)) stt[p] = { wers: [], ms: [], errors: 0, samples: [] };
await Promise.all(
  Object.entries(STT).map(async ([p, fn]) => {
    for (const c of clips) {
      const r = await timed(() => fn(c.audio, c.mime));
      if (r.error) { stt[p].errors++; stt[p].lastError = r.error; continue; }
      stt[p].wers.push(wer(c.text, r.out));
      stt[p].ms.push(r.ms);
      stt[p].samples.push({ id: c.id, voice: c.voice.split(':')[0], ref: c.text, hyp: r.out });
    }
  }),
);

// --- 3. TTS kechikishi ---
const REPLY = "Har oy taxminan 1 666 666 so'm to'lanadi. Ariza tayyorlab beraymi? Bu ma'lumot uchun, yuridik maslahat emas.";
const tts = {};
for (const [p, fn] of Object.entries(TTS)) {
  tts[p] = { ms: [], errors: 0 };
  for (let i = 0; i < 3; i++) {
    const r = await timed(() => fn(REPLY));
    if (r.error) { tts[p].errors++; tts[p].lastError = r.error; continue; }
    tts[p].ms.push(r.ms);
    if (i === 0) await writeFile(`${OUT}/reply_${p.replace(/[:.]/g, '_')}.${r.out.mime === 'audio/wav' ? 'wav' : 'mp3'}`, r.out.audio);
  }
}

// --- natija ---
console.log('\nSTT:');
for (const [p, s] of Object.entries(stt)) {
  const avg = s.wers.length ? (s.wers.reduce((a, b) => a + b, 0) / s.wers.length) * 100 : NaN;
  console.log(`  ${p.padEnd(32)} WER ${avg.toFixed(1).padStart(5)}%   median ${String(median(s.ms) ?? '-').padStart(5)} ms   xato ${s.errors}${s.lastError ? '  (' + s.lastError.slice(0, 120) + ')' : ''}`);
}
console.log('\nTTS:');
for (const [p, s] of Object.entries(tts))
  console.log(`  ${p.padEnd(32)} median ${String(median(s.ms) ?? '-').padStart(5)} ms   xato ${s.errors}${s.lastError ? '  (' + s.lastError.slice(0, 120) + ')' : ''}`);

await writeFile(`${OUT}/results.json`, JSON.stringify({ stt, tts }, null, 2));
console.log(`\nFayllar: ${OUT}`);
