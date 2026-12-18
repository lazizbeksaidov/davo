// Davo voice lab — mahalliy test server.  Ishga tushirish:  node --env-file=.env scripts/voice-lab/server.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { STT, TTS, timed } from './providers.mjs';

const PORT = Number(process.env.PORT || 5178);
const PAGE = new URL('./index.html', import.meta.url);
const MAX_AUDIO = 10 * 1024 * 1024;

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_AUDIO) throw new Error('too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, await readFile(PAGE), 'text/html; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/api/providers') return send(res, 200, { stt: Object.keys(STT), tts: Object.keys(TTS) });

      if (req.method === 'POST' && url.pathname === '/api/stt') {
        const fn = STT[url.searchParams.get('p')];
        if (!fn) return send(res, 400, { error: 'unknown provider' });
        const audio = await body(req);
        const mime = String(req.headers['content-type'] || 'audio/webm');
        return send(res, 200, await timed(() => fn(audio, mime)));
      }

      if (req.method === 'POST' && url.pathname === '/api/tts') {
        const fn = TTS[url.searchParams.get('p')];
        if (!fn) return send(res, 400, { error: 'unknown provider' });
        const { text } = JSON.parse((await body(req)).toString('utf8') || '{}');
        if (!text || text.length > 600) return send(res, 400, { error: 'text 1..600' });
        const r = await timed(() => fn(text));
        if (r.error) return send(res, 502, r);
        res.writeHead(200, { 'Content-Type': r.out.mime, 'X-Latency-Ms': String(r.ms), 'Cache-Control': 'no-store' });
        return res.end(r.out.audio);
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 500, { error: String(e.message || e) });
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Voice lab: http://localhost:${PORT}`));
