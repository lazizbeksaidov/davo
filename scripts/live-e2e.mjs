// Jonli suhbatni boshidan oxirigacha tekshirish (mikrofonsiz):  node scripts/live-e2e.mjs <sayt-manzili> [wav-fayl]
// /api/live dan token oladi (haqiqiy sozlama bilan), 16 kHz PCM audio yuboradi va nima qaytganini ko'rsatadi.
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173';
const WAV = process.argv[3];
const uid = 'e2e-test-' + Math.random().toString(36).slice(2, 10);

const r = await fetch(`${BASE}/api/live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', uid }) });
const tok = await r.json();
console.log('start:', r.status, tok.token ? `sid ok, ${tok.seconds}s, tier ${tok.tier}, model ${tok.model}` : JSON.stringify(tok));
if (!tok.token) process.exit(1);

// WAV (16-bit mono) → 16 kHz PCM
function wavTo16k(path) {
  const b = readFileSync(path);
  const rate = b.readUInt32LE(24);
  const data = b.subarray(44);
  const src = new Int16Array(data.buffer, data.byteOffset, data.length >> 1);
  const ratio = rate / 16000;
  const out = new Int16Array(Math.floor(src.length / ratio));
  for (let i = 0; i < out.length; i++) out[i] = src[Math.floor(i * ratio)];
  return out;
}

const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tok.token)}`);
ws.binaryType = 'arraybuffer';
const send = (o) => ws.send(JSON.stringify(o));
let heard = '', said = '', audio = 0, calls = [], t0 = 0, firstAudio = 0, turns = 0;
const finish = async (why) => {
  console.log('--- tugadi:', why);
  console.log('eshitdi :', heard.trim());
  console.log('vosita  :', JSON.stringify(calls));
  console.log('aytdi   :', said.trim());
  console.log('audio   :', (audio / 48000).toFixed(1), 's | birinchi ovozgacha:', firstAudio, 'ms');
  try { ws.close(); } catch {}
  const e = await fetch(`${BASE}/api/live`, { method: 'POST', body: JSON.stringify({ action: 'end', sid: tok.sid, uid }) });
  console.log('end:', e.status);
  process.exit(0);
};
ws.onopen = () => send({ setup: { model: `models/${tok.model}` } });
ws.onclose = (e) => finish(`close ${e.code} ${String(e.reason).slice(0, 120)}`);
ws.onmessage = async (ev) => {
  const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data));
  if (msg.setupComplete) {
    if (!WAV) {
      t0 = Date.now();
      return send({ clientContent: { turns: [{ role: 'user', parts: [{ text: "Qo'shnimga 10 million qarz bergandim, 1-sentabrda qaytarishi kerak edi, qaytarmayapti." }] }], turnComplete: true } });
    }
    const pcm = wavTo16k(WAV);
    for (let i = 0; i < pcm.length; i += 1600) {
      const c = pcm.subarray(i, i + 1600);
      send({ realtimeInput: { audio: { data: Buffer.from(c.buffer, c.byteOffset, c.byteLength).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
      await new Promise((r) => setTimeout(r, 100)); // real vaqt tezligida
    }
    const silence = Buffer.alloc(3200).toString('base64');
    for (let i = 0; i < 20; i++) { send({ realtimeInput: { audio: { data: silence, mimeType: 'audio/pcm;rate=16000' } } }); await new Promise((r) => setTimeout(r, 100)); }
    t0 = Date.now();
    return;
  }
  const sc = msg.serverContent;
  if (sc) {
    for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data) { if (!firstAudio && t0) firstAudio = Date.now() - t0; audio += p.inlineData.data.length * 0.75; }
    if (sc.inputTranscription?.text) heard += sc.inputTranscription.text;
    if (sc.outputTranscription?.text) said += sc.outputTranscription.text;
    if (sc.turnComplete && ++turns && audio > 0) setTimeout(() => finish('javob to\'liq'), 400);
  }
  if (msg.toolCall?.functionCalls) {
    for (const fc of msg.toolCall.functionCalls) calls.push({ name: fc.name, args: fc.args });
    send({ toolResponse: { functionResponses: msg.toolCall.functionCalls.map((fc) => ({ id: fc.id, name: fc.name, response: { result: { ochildi: true, yetishmayapti: [] } } })) } });
  }
};
setTimeout(() => finish('timeout'), 45_000);
