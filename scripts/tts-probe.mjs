// ElevenLabs oqimli ovozini tekshirish (diagnostika):  node scripts/tts-probe.mjs [model]
// Bir martalik token oladi, matnni bo'laklab yuboradi, birinchi ovozgacha vaqtni o'lchaydi va WAV saqlaydi.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const MODEL = process.argv[2] || env.ELEVENLABS_MODEL || 'eleven_v4_turbo';
const VOICE = env.ELEVENLABS_VOICE_ID || '3g40VN0XUbQEzYe1O6Br';
const OUT = process.argv[3];

const tr = await fetch('https://api.elevenlabs.io/v1/single-use-token/ttd_websocket', { method: 'POST', headers: { 'xi-api-key': env.ELEVENLABS_API_KEY } });
const { token } = await tr.json();
console.log('token:', tr.status, token ? 'ok' : 'yo\'q');
const q = new URLSearchParams({ model_id: MODEL, language_code: 'uz', output_format: 'pcm_24000', single_use_token: token });
const ws = new WebSocket(`wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input?${q}`);
const parts = ["Ikki nafar farzandingiz uchun har oy taxminan ", "bir million olti yuz oltmish olti ming so'm aliment to'lanadi. ", "Ariza tayyorlab beraymi?"];
const chunks = []; let t0 = 0, first = 0, finals = 0; const seen = {};
ws.onopen = async () => {
  ws.send(JSON.stringify({ voices: [VOICE] }));
  t0 = Date.now();
  for (const [i, text] of parts.entries()) {
    ws.send(JSON.stringify({ inputs: [{ text, voice_id: VOICE, new_turn: i === 0 }] }));
    if (/[.!?]\s*$/.test(text)) ws.send(JSON.stringify({ flush: true }));
    await new Promise((r) => setTimeout(r, 250));
  }
};
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  for (const k of Object.keys(m)) seen[k] = (seen[k] || 0) + 1;
  if (m.audio) { if (!first) first = Date.now() - t0; chunks.push(Buffer.from(m.audio, 'base64')); }
  if (m.is_final_audio_for_turn && ++finals === 2) done('ikkala bo\'lak tugadi');
  if (m.error) done('xato: ' + JSON.stringify(m).slice(0, 200));
};
ws.onerror = (e) => done('ws error ' + (e.message || ''));
ws.onclose = (e) => done(`close ${e.code} ${String(e.reason).slice(0, 120)}`);
const timer = setTimeout(() => done('timeout'), 25000);
function done(why) {
  clearTimeout(timer);
  const pcm = Buffer.concat(chunks);
  console.log(why, '| xabarlar:', JSON.stringify(seen), '| birinchi ovoz:', first, 'ms | jami:', (pcm.length / 48000).toFixed(1), 's | hammasi', Date.now() - t0, 'ms');
  if (OUT && pcm.length) {
    const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
    writeFileSync(OUT, Buffer.concat([h, pcm])); console.log('saqlandi:', OUT);
  }
  process.exit(0);
}
