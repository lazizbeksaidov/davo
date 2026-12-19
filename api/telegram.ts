// POST /api/telegram — Telegram bot webhook. So'rov Telegram'dan kelganini maxfiy sarlavha tasdiqlaydi.
import { handleUpdate, sayLate, type Run, type Update } from '../src/server/bot.js';
import { safeEq, telegramEnabled, webhookSecret } from '../src/server/telegram.js';

// Funksiya 60 soniyada to'xtatiladi (vercel.json). 50 soniyada ish tugamagan bo'lsa, qolgan vaqt odamga xabar berishga ketadi:
// aks holda u hech qanday javob olmaydi, Telegram esa shu yangilanishni qayta yubormaydi
const DEADLINE_MS = 50_000;
// Kechikish xabarining o'zi ham funksiyani ushlab qolmasin
const NOTICE_MS = 6_000;

/** `ms` dan keyin 'late' beradigan taymer; ish oldin tugasa `stop()` bilan o'chiriladi */
function alarm(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => (timer = setTimeout(() => resolve('late'), ms)));
  return { late, stop: () => clearTimeout(timer) };
}

export async function POST(req: Request) {
  if (!telegramEnabled()) return new Response(null, { status: 503 });
  if (!safeEq(req.headers.get('x-telegram-bot-api-secret-token') || '', webhookSecret())) return new Response(null, { status: 401 });
  const run: Run = { until: Date.now() + DEADLINE_MS };
  const deadline = alarm(DEADLINE_MS);
  let update: Update | undefined;
  let failed = false;
  try {
    update = (await req.json()) as Update;
    const work = handleUpdate(update, run).then(() => 'done' as const);
    if ((await Promise.race([work, deadline.late])) === 'late') {
      failed = true;
      console.error('telegram webhook: 50 soniyada tugamadi', update.update_id);
      // Ish fonda davom etishi mumkin: keyingi xatosi ham yozib qo'yiladi
      work.catch((e) => console.error('telegram webhook (kechikkan)', String(e).slice(0, 300)));
    }
  } catch (e) {
    failed = true;
    console.error('telegram webhook', String(e).slice(0, 300));
  } finally {
    deadline.stop();
  }
  // Odam javobsiz qolmasin: bitta qisqa xabar. Javob allaqachon yetgan bo'lsa (run.answered) — yuborilmaydi
  if (failed && update && !run.answered) {
    const notice = alarm(NOTICE_MS);
    await Promise.race([sayLate(update).catch(() => {}), notice.late]);
    notice.stop();
  }
  // Telegram qayta yubormasligi uchun har doim 200
  return new Response(null, { status: 200 });
}
