// Botni sozlash:  node scripts/telegram-setup.mjs          (profil rasmini ham yangilash:  --photo)
// Kutayotgan (hali yetkazilmagan) xabarlar saqlanadi: foydalanuvchi yuborgan savol yoki chek yo'qolmasin. Ataylab tozalash:  --drop
// Webhook, menyu tugmasi (Mini App), buyruqlar va tavsif. Token faqat .env dan o'qiladi.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
const TOKEN = env.TELEGRAM_BOT_TOKEN;
const APP_URL = env.APP_URL || 'https://davoai.uz';
// Webhook Vercel'ning o'z manzilida qoladi: domen yoki DNS'da nosozlik bo'lsa ham bot xabarlarni olaveradi
const WEBHOOK_BASE = env.WEBHOOK_BASE || 'https://davo-rho.vercel.app';
if (!TOKEN) throw new Error('TELEGRAM_BOT_TOKEN .env da yo\'q');

const secret = createHash('sha256').update(TOKEN + ':davo-webhook').digest('hex').slice(0, 48);
const call = async (method, body) => {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json();
  console.log(method.padEnd(24), j.ok ? 'ok' : `XATO: ${j.description}`);
  return j;
};

await call('setWebhook', { url: `${WEBHOOK_BASE}/api/telegram`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: process.argv.includes('--drop') });
// Menyu tugmasi manziliga ?v= qo'shiladi: Telegram eski sahifani keshdan ko'rsatmasin. Katta dizayn o'zgarishidan keyin skriptni qayta ishga tushiring.
// Manzil — /app: bosh sahifa (/) brauzer uchun tanishtiruv sahifasi, menyu esa doim ilovani ochishi kerak
await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Davo', web_app: { url: `${APP_URL}/app?v=${Date.now().toString(36)}` } } });
await call('setMyCommands', { commands: [{ command: 'start', description: 'Davoni ochish' }, { command: 'til', description: 'Til · Язык · Language' }, { command: 'obuna', description: 'Obuna va to\'lov' }, { command: 'hisob', description: 'Hisobim' }, { command: 'yangi', description: 'Yangi suhbat' }, { command: 'taklif', description: "Do'stlarni taklif qilish — 50% chegirma" }, { command: 'advokat', description: "Advokatlar ro'yxatiga qo'shilish" }, { command: 'kabinet', description: 'Advokat kabineti' }, { command: 'murojaat', description: 'Adminga yozish: /murojaat matn' }] });
await call('setMyDescription', { description: "Huquqiy muammoingizni o'zbekcha ayting — Davo hisoblaydi, ariza yozadi va kerakli davlat xizmatiga yo'naltiradi.\n\nBu ma'lumot uchun, yuridik maslahat emas." });
await call('setMyShortDescription', { short_description: "Huquqiy muammoingizni yozing yoki ovozli xabar yuboring — hisoblayman, ariza tayyorlayman." });
// Profil rasmi: faqat --photo bilan (har safar qayta yuklamaslik uchun)
if (process.argv.includes('--photo')) {
  const form = new FormData();
  form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
  form.append('avatar', new Blob([readFileSync(new URL('../public/img/bot-avatar.jpg', import.meta.url))], { type: 'image/jpeg' }), 'avatar.jpg');
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/setMyProfilePhoto`, { method: 'POST', body: form });
  const j = await res.json();
  console.log('setMyProfilePhoto'.padEnd(24), j.ok ? 'ok' : `XATO: ${j.description}`);
}

const info = await call('getWebhookInfo', {});
console.log('webhook:', info.result?.url, '| kutayotgan:', info.result?.pending_update_count, '| oxirgi xato:', info.result?.last_error_message || 'yo\'q');
