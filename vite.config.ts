import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { IncomingMessage } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { landingPlugin } from './config/landing-plugin.ts';

// Mahalliy rivojlantirishda /api/* so'rovlarini Vercel funksiyalarining o'ziga yo'naltiradi
// (production'da xuddi shu fayllar Vercel serverless funksiyasi bo'lib ishlaydi).
function devApi(): Plugin {
  return {
    name: 'davo-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        const m = url.pathname.match(/^\/api\/([a-z-]+)$/);
        if (!m) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
          const handler = mod[req.method || 'GET'];
          if (typeof handler !== 'function') {
            res.statusCode = 405;
            return res.end();
          }
          const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : new Uint8Array(await readBody(req));
          const request = new Request(url, { method: req.method, headers: req.headers as HeadersInit, body });
          const response: Response = await handler(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'server' }));
        }
      });
    },
  };
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export default defineConfig(({ mode }) => {
  // .env fayli shell muhitidagi eski kalitlardan ustun tursin (faqat mahalliy rivojlantirish uchun)
  const fileEnv = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
  // Testlar haqiqiy xizmatlarga (Firestore, AI, Telegram) tegmasligi uchun test rejimida kalitlar yuklanmaydi
  if (mode !== 'test') Object.assign(process.env, loadEnv(mode, process.cwd(), ''), fileEnv);
  // Mahalliy server haqiqiy bazaga statistika yozmaydi (aks holda sinovlar foydalanuvchi sonini shishiradi)
  if (mode === 'development') process.env.DAVO_NO_STATS = '1';
  return {
    // landingPlugin: bitta index.html ham ilova, ham tanishtiruv sahifasi (uch tilda) bo'lib chiqadi
    plugins: [react(), tailwindcss(), devApi(), landingPlugin()],
    server: { port: 5173 },
    test: { include: ['tests/**/*.test.ts'] },
  };
});
