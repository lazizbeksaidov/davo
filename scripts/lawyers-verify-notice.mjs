// Ro'yxatdagi, reyestr bo'yicha hali tasdiqlanmagan advokatlardan tasdiq so'rash:
//   node scripts/lawyers-verify-notice.mjs          — faqat sanaydi (hech kimga yozilmaydi)
//   node scripts/lawyers-verify-notice.mjs --send   — haqiqatan yuboradi (avval xabar olganlarga qayta yozilmaydi; ularga ham: --send --again)
// Xabar matni va yuborish tartibi — src/server/bot-lawyers.ts (notifyUnverified). Bu yerda faqat ishga tushirish.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const ROOT = new URL('..', import.meta.url).pathname;
const ENV = join(ROOT, '.env');

// .env qatorlari (KALIT=QIYMAT) process.env ga yoziladi. Qiymatlar hech qachon chiqarilmaydi. Muhitda bor kalit ustidan yozilmaydi
if (existsSync(ENV)) {
  for (const line of readFileSync(ENV, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('=');
    if (eq < 1) continue;
    const key = s.slice(0, eq).replace(/^export\s+/, '').trim();
    let value = s.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

const send = process.argv.includes('--send');
// --again — avval xabar olganlarga ham qayta yuborish (odatda ikkinchi ishga tushirishda ularga yozilmaydi)
const again = process.argv.includes('--again');
// Sozlama yo'q bo'lsa ro'yxat bo'sh chiqadi va «Jami: 0» hech kimga xabar kerak emasdek ko'rinadi: aniq xato bilan to'xtaymiz
const missing = ['FIREBASE_SERVICE_ACCOUNT', 'TELEGRAM_BOT_TOKEN'].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Xato: ${missing.join(', ')} sozlanmagan (.env). Hech narsa o'qilmadi va yuborilmadi.`);
  process.exit(1);
}
// Vite — faqat TypeScript modulini yuklash uchun (server ochilmaydi)
const server = await createServer({ root: ROOT, server: { middlewareMode: true }, logLevel: 'silent', appType: 'custom' });
let code = 0;
try {
  const { notifyUnverified } = await server.ssrLoadModule('/src/server/bot-lawyers.ts');
  const r = await notifyUnverified({ send, again });
  if (!send) console.log("Sinov (hech kimga yozilmadi). Yuborish uchun: --send. Xabardagi tugmani faqat yangi bot kodi tushunadi — avval deploy qiling.");
  console.log(`Jami: ${r.total} · ro'yxatda ko'rinmaydiganlar: ${r.hidden} · yuborildi: ${r.sent} · yetmadi: ${r.failed} · avval yuborilgan (o'tkazib yuborildi): ${r.skipped}`);
  // Hech kimga yetmagan yuborish muvaffaqiyat emas
  if (send && r.failed > 0 && r.sent === 0) code = 1;
} catch (e) {
  console.error('Xato:', String(e?.message || e).slice(0, 200));
  code = 1;
} finally {
  await server.close();
}
process.exit(code);
