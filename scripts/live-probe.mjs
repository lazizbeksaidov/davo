// Gemini Live protokolini tekshirish (diagnostika):  node scripts/live-probe.mjs [model] [ovoz] [til kodi]
// Bir martalik token oladi, WebSocket ochadi, matnli savol yuboradi va kelgan xabar turlarini sanaydi.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const MODEL = process.argv[2] || 'gemini-3.8-live';
const VOICE = process.argv[3] || 'Sulafat';
const LANG_CODE = process.argv[4]; // masalan ru-RU yoki en-US: shu til kodi qabul qilinishini tekshirish uchun
const iso = (ms) => new Date(Date.now() + ms).toISOString();

const setup = {
  model: `models/${MODEL}`,
  generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } } },
  systemInstruction: { parts: [{ text: "Sen Davo — o'zbekcha huquqiy yordamchisan. Qisqa javob ber. Hisob kerak bo'lsa open_calculator vositasini chaqir." }] },
  tools: [{ functionDeclarations: [{ name: 'open_calculator', description: 'Aliment kalkulyatorini ochadi', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' }, income: { type: 'STRING' }, children: { type: 'STRING' } }, required: ['id'] } }] }],
  inputAudioTranscription: LANG_CODE ? { languageCodes: [LANG_CODE] } : {},
  outputAudioTranscription: {},
};

const t0 = Date.now();
const res = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
  method: 'POST',
  headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ uses: 1, expireTime: iso(90_000), newSessionExpireTime: iso(60_000), bidiGenerateContentSetup: setup }),
});
const tok = await res.json();
console.log('token:', res.status, tok.name ? `ok (${Date.now() - t0} ms)` : JSON.stringify(tok).slice(0, 300));
if (!tok.name) process.exit(1);

const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tok.name)}`);
ws.binaryType = 'arraybuffer';
const seen = {};
let audioBytes = 0, said = '', firstAudio = 0, sentAt = 0;
const send = (o) => ws.send(JSON.stringify(o));
ws.onopen = () => send({ setup: { model: `models/${MODEL}` } });
ws.onclose = (e) => { console.log('close:', e.code, String(e.reason).slice(0, 200)); summary(); };
ws.onerror = (e) => console.log('ws error', e.message || '');
ws.onmessage = (ev) => {
  const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data));
  for (const k of Object.keys(msg)) seen[k] = (seen[k] || 0) + 1;
  if (msg.setupComplete) {
    console.log('setupComplete', Date.now() - t0, 'ms');
    sentAt = Date.now();
    send({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'Ajrashdim, oyligim 5 million, 2 ta bolam bor. Aliment qancha?' }] }], turnComplete: true } });
  }
  const sc = msg.serverContent;
  if (sc) {
    for (const k of Object.keys(sc)) seen['sc.' + k] = (seen['sc.' + k] || 0) + 1;
    for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data) { if (!firstAudio) firstAudio = Date.now() - sentAt; audioBytes += p.inlineData.data.length * 0.75; seen['mime:' + p.inlineData.mimeType] = 1; }
    if (sc.outputTranscription?.text) said += sc.outputTranscription.text;
    if (sc.turnComplete && seen.toolCall && audioBytes > 0) setTimeout(() => ws.close(), 300);
  }
  if (msg.toolCall?.functionCalls) {
    console.log('toolCall:', JSON.stringify(msg.toolCall.functionCalls).slice(0, 300), `(${Date.now() - sentAt} ms)`);
    sentAt = Date.now();
    send({ toolResponse: { functionResponses: msg.toolCall.functionCalls.map((fc) => ({ id: fc.id, name: fc.name, response: { result: { natija: "1 666 667 so'm", izoh: "Daromadning 1/3 qismi" } } })) } });
  }
};
function summary() {
  console.log('xabar turlari:', JSON.stringify(seen));
  console.log('birinchi audio:', firstAudio, 'ms | audio:', (audioBytes / 48000).toFixed(1), 's | aytdi:', said.slice(0, 200));
  process.exit(0);
}
setTimeout(() => { console.log('timeout'); ws.close(); }, 40_000);
