// POST /api/telegram — Telegram bot webhook. So'rov Telegram'dan kelganini maxfiy sarlavha tasdiqlaydi.
import { handleUpdate, type Update } from '../src/server/bot.js';
import { safeEq, telegramEnabled, webhookSecret } from '../src/server/telegram.js';

export async function POST(req: Request) {
  if (!telegramEnabled()) return new Response(null, { status: 503 });
  if (!safeEq(req.headers.get('x-telegram-bot-api-secret-token') || '', webhookSecret())) return new Response(null, { status: 401 });
  try {
    await handleUpdate((await req.json()) as Update);
  } catch (e) {
    console.error('telegram webhook', String(e).slice(0, 300));
  }
  // Telegram qayta yubormasligi uchun har doim 200
  return new Response(null, { status: 200 });
}
