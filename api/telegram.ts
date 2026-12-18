// POST /api/telegram — Telegram bot webhook. Bot faqat "kirish eshigi": /start → Davo ilovasini ochish tugmasi.
import { recordEvent, upsertAccount } from '../src/server/store.js';
import { APP_URL, telegramEnabled, tg, webhookSecret } from '../src/server/telegram.js';

interface Update {
  message?: { chat: { id: number; type: string }; from?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }; text?: string };
}

const WELCOME =
  "Assalomu alaykum! Men Davo — huquqiy muammoda yordam beradigan ovozli yordamchiman.\n\n" +
  "Muammoingizni o'zbekcha ayting: hisoblab beraman, ariza yozaman va kerakli davlat xizmatiga yo'naltiraman.\n\n" +
  "Boshlash uchun pastdagi tugmani bosing 👇\n\n" +
  "Bu ma'lumot uchun, yuridik maslahat emas.";

export async function POST(req: Request) {
  if (!telegramEnabled()) return new Response(null, { status: 503 });
  if (req.headers.get('x-telegram-bot-api-secret-token') !== webhookSecret()) return new Response(null, { status: 401 });
  let update: Update;
  try {
    update = await req.json();
  } catch {
    return new Response(null, { status: 200 });
  }
  const msg = update.message;
  if (msg && msg.chat.type === 'private' && msg.from && !msg.from.is_bot) {
    try {
      const isStart = (msg.text || '').startsWith('/start');
      if (isStart) {
        await upsertAccount(msg.from, 'bot');
        await recordEvent('bot_start');
      }
      await tg('sendMessage', {
        chat_id: msg.chat.id,
        text: isStart ? WELCOME : "Savolingizni Davo ilovasida ovoz bilan yoki yozib ayting — u yerda hisoblab, ariza tayyorlab beraman.",
        reply_markup: { inline_keyboard: [[{ text: '🎙 Davoni ochish', web_app: { url: APP_URL } }]] },
      });
    } catch (e) {
      console.error('telegram webhook', String(e).slice(0, 200));
    }
  }
  // Telegram qayta yubormasligi uchun har doim 200
  return new Response(null, { status: 200 });
}
