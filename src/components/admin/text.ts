// Admin panel matnlari uch tilda: panel hakamlarga ham ko'rsatiladi, taqdimot esa rus yoki ingliz tilida bo'ladi.
import type { Lang } from '../../domain/lang';

export interface AdminText {
  title: string;
  live: string;
  updated: (time: string) => string;
  refresh: string;
  logout: string;
  theme: string;
  language: string;
  present: string;
  presentHint: string;
  kpi: { telegram: string; browsers: string; questions: string; payments: string };
  todayPlus: (n: string) => string;
  today: (n: string) => string;
  sources: (bot: string, mini: string, site: string) => string;
  revenue: (sum: string) => string;
  chart: { title: string; sub: string; active: string; fresh: string; questions: string; table: string; date: string; tools: string; voice: string };
  activity: { title: string; today: string; yesterday: string; days14: string; questions: string; tools: string; documents: string; analyses: string; live: string; voiceMin: string };
  tools: { title: string; empty: string };
  lawyers: { title: string; approved: string; verified: string; pending: string; requests: string; taken: string };
  paid: { title: string; gemini: string; answers: string; live: string; guides: string; analyses: string; voice: string };
  money: { title: string; payers: string; proActive: string; pending: string; revenue: string; referrals: string };
  users: { title: string; name: string; telegram: string; source: string; first: string; last: string; actions: string; none: string; bot: string; site: string; wantsPro: string };
  payments: { title: string; id: string; who: string; amount: string; status: string; time: string; none: string; approved: string; rejected: string; pending: string };
  login: { title: string; login: string; password: string; submit: string; show: string; hide: string; bad: string; many: string; network: string; notConfigured: string; hint: string; notAdmin: string; expired: string; reopen: string; opening: string };
  failed: (code: string) => string;
  noDb: string;
  currency: string;
}

export const ADMIN_TEXT: Record<Lang, AdminText> = {
  uz: {
    title: 'Jonli statistika',
    live: 'jonli',
    updated: (t) => `yangilandi ${t}`,
    refresh: 'Yangilash',
    logout: 'Chiqish',
    theme: 'Tun yoki kun rejimi',
    language: 'Til',
    present: 'Taqdimot rejimi',
    presentHint: 'Taqdimot rejimi: ism va loginlar yashirilgan',
    kpi: { telegram: 'Telegram orqali kirganlar', browsers: 'Saytni ochgan brauzerlar', questions: 'Savollar, 14 kun', payments: "Tasdiqlangan to'lovlar" },
    todayPlus: (n) => `bugun +${n}`,
    today: (n) => `bugun ${n}`,
    sources: (b, m, s) => `kirgan joyi: bot ${b} · Mini App ${m} · sayt ${s}`,
    revenue: (s) => `14 kunda ${s}`,
    chart: { title: 'Kunlik faol foydalanuvchilar', sub: '14 kun · saytni shu kuni ochgan alohida brauzerlar', active: 'Faol', fresh: 'Yangi', questions: 'Savollar', table: "Jadval ko'rinishi", date: 'Sana', tools: 'Vositalar', voice: 'Ovoz, daq.' },
    activity: { title: 'Faollik', today: 'Bugun', yesterday: 'Kecha', days14: '14 kun', questions: 'Savollar', tools: 'Ochilgan vositalar (ilovada)', documents: "Hujjatlar (yuklab olingan, chop etilgan, Telegram'ga yuborilgan)", analyses: 'Hujjat tahlili', live: 'Jonli suhbatlar', voiceMin: 'Jonli suhbat, daqiqa' },
    tools: { title: "Eng ko'p ochilgan vositalar", empty: "Hali ma'lumot yo'q" },
    lawyers: { title: 'Advokatlar', approved: "Ro'yxatda", verified: "Reyestr bo'yicha tasdiqlangan", pending: 'Arizasi kutmoqda', requests: "Fuqarolardan so'rov", taken: 'Advokat qabul qilgan' },
    paid: { title: "Bugungi to'lovli chaqiruvlar (taxmin)", gemini: 'Gemini sarfi', answers: 'Javoblar (sayt va bot)', live: 'Jonli suhbat, daqiqa', guides: "Qo'llanmalar", analyses: 'Hujjat tahlili', voice: 'Ovoz chiqarish · nutqni tanish' },
    money: { title: "Obuna va to'lovlar", payers: "To'lagan foydalanuvchilar", proActive: "PRO faol (advokatlarga sovg'a oy bilan)", pending: 'Kutayotgan cheklar', revenue: 'Tushum, 14 kun', referrals: 'Taklif orqali kelganlar' },
    users: { title: "Ro'yxatdan o'tganlar", name: 'Ism', telegram: 'Telegram', source: 'Birinchi kirgan joyi', first: "Ro'yxatdan o'tgan", last: 'Oxirgi faollik', actions: 'Harakatlar', none: "Hali hech kim ro'yxatdan o'tmagan.", bot: 'Bot', site: 'Sayt', wantsPro: "obuna so'radi" },
    payments: { title: "To'lovlar", id: 'Chek №', who: 'Kim', amount: 'Summa', status: 'Holat', time: 'Vaqt', none: "Hali to'lov yo'q. Cheklar Telegram botda tasdiqlanadi.", approved: 'Tasdiqlangan', rejected: 'Rad etilgan', pending: 'Kutmoqda' },
    login: {
      title: 'Admin kirish',
      login: 'Login',
      password: 'Parol',
      submit: 'Kirish',
      show: "Parolni ko'rsatish",
      hide: 'Parolni yashirish',
      bad: "Login yoki parol noto'g'ri.",
      many: "Juda ko'p urinish. Bir necha daqiqadan keyin qayta urinib ko'ring.",
      network: "Serverga ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.",
      notConfigured: "Parol hali o'rnatilmagan. Terminalda: node scripts/set-admin-login.mjs",
      hint: "Telegram botda /admin → «To'liq panel» tugmasi panelni parolsiz ochadi.",
      notAdmin: 'Bu Telegram hisobi admin emas. Login va parol bilan kiring.',
      expired: 'Sessiya muddati tugadi. Qaytadan kiring.',
      reopen: "Telegram oynasi eskirgan. Panelni botdagi «To'liq panel» tugmasi bilan qayta oching yoki login va parol bilan kiring.",
      opening: 'Telegram orqali kirilmoqda…',
    },
    failed: (c) => `Ma'lumotni olib bo'lmadi (${c}). «Yangilash»ni bosing.`,
    noDb: "Ma'lumotlar bazasi ulanmagan.",
    currency: "so'm",
  },
  ru: {
    title: 'Статистика в реальном времени',
    live: 'онлайн',
    updated: (t) => `обновлено ${t}`,
    refresh: 'Обновить',
    logout: 'Выйти',
    theme: 'Тёмная или светлая тема',
    language: 'Язык',
    present: 'Режим показа',
    presentHint: 'Режим показа: имена и логины скрыты',
    kpi: { telegram: 'Вошли через Telegram', browsers: 'Уникальные браузеры', questions: 'Вопросы за 14 дней', payments: 'Подтверждённые оплаты' },
    todayPlus: (n) => `сегодня +${n}`,
    today: (n) => `сегодня ${n}`,
    sources: (b, m, s) => `где входили: бот ${b} · Mini App ${m} · сайт ${s}`,
    revenue: (s) => `за 14 дней ${s}`,
    chart: { title: 'Активные пользователи по дням', sub: '14 дней · уникальные браузеры, открывшие сайт за день', active: 'Активные', fresh: 'Новые', questions: 'Вопросы', table: 'В виде таблицы', date: 'Дата', tools: 'Инструменты', voice: 'Голос, мин.' },
    activity: { title: 'Активность', today: 'Сегодня', yesterday: 'Вчера', days14: '14 дней', questions: 'Вопросы', tools: 'Открытые инструменты (в приложении)', documents: 'Документы (скачано, распечатано, отправлено в Telegram)', analyses: 'Анализ документов', live: 'Живые разговоры', voiceMin: 'Живой разговор, мин.' },
    tools: { title: 'Самые используемые инструменты', empty: 'Пока нет данных' },
    lawyers: { title: 'Адвокаты', approved: 'В каталоге', verified: 'Проверены по реестру', pending: 'Заявки на проверке', requests: 'Запросы от граждан', taken: 'Приняты адвокатом' },
    paid: { title: 'Платные вызовы за сегодня (оценка)', gemini: 'Расход Gemini', answers: 'Ответы (сайт и бот)', live: 'Живой разговор, мин.', guides: 'Инструкции', analyses: 'Анализ документов', voice: 'Озвучка · распознавание' },
    money: { title: 'Подписка и оплаты', payers: 'Платящие пользователи', proActive: 'PRO активен (с подарочным месяцем адвокатам)', pending: 'Чеки на проверке', revenue: 'Выручка за 14 дней', referrals: 'Пришли по приглашению' },
    users: { title: 'Зарегистрированные', name: 'Имя', telegram: 'Telegram', source: 'Первый вход', first: 'Регистрация', last: 'Последняя активность', actions: 'Действия', none: 'Пока никто не зарегистрировался.', bot: 'Бот', site: 'Сайт', wantsPro: 'просил подписку' },
    payments: { title: 'Оплаты', id: 'Чек №', who: 'Кто', amount: 'Сумма', status: 'Статус', time: 'Время', none: 'Оплат пока нет. Чеки подтверждаются в Telegram-боте.', approved: 'Подтверждена', rejected: 'Отклонена', pending: 'Ожидает' },
    login: {
      title: 'Вход для администратора',
      login: 'Логин',
      password: 'Пароль',
      submit: 'Войти',
      show: 'Показать пароль',
      hide: 'Скрыть пароль',
      bad: 'Неверный логин или пароль.',
      many: 'Слишком много попыток. Повторите через несколько минут.',
      network: 'Не удалось связаться с сервером. Проверьте интернет и повторите.',
      notConfigured: 'Пароль ещё не задан. В терминале: node scripts/set-admin-login.mjs',
      hint: 'В Telegram-боте команда /admin → «To‘liq panel» открывает панель без пароля.',
      notAdmin: 'Этот аккаунт Telegram не администратор. Войдите по логину и паролю.',
      expired: 'Сессия истекла. Войдите снова.',
      reopen: 'Окно Telegram устарело. Откройте панель заново кнопкой «To‘liq panel» в боте или войдите по логину и паролю.',
      opening: 'Вход через Telegram…',
    },
    failed: (c) => `Не удалось получить данные (${c}). Нажмите «Обновить».`,
    noDb: 'База данных не подключена.',
    currency: 'сум',
  },
  en: {
    title: 'Live statistics',
    live: 'live',
    updated: (t) => `updated ${t}`,
    refresh: 'Refresh',
    logout: 'Sign out',
    theme: 'Dark or light theme',
    language: 'Language',
    present: 'Presentation mode',
    presentHint: 'Presentation mode: names and usernames are hidden',
    kpi: { telegram: 'Signed in with Telegram', browsers: 'Unique browsers', questions: 'Questions, 14 days', payments: 'Confirmed payments' },
    todayPlus: (n) => `today +${n}`,
    today: (n) => `today ${n}`,
    sources: (b, m, s) => `signed in at: bot ${b} · Mini App ${m} · site ${s}`,
    revenue: (s) => `${s} in 14 days`,
    chart: { title: 'Daily active users', sub: '14 days · unique browsers that opened the site each day', active: 'Active', fresh: 'New', questions: 'Questions', table: 'Table view', date: 'Date', tools: 'Tools', voice: 'Voice, min' },
    activity: { title: 'Activity', today: 'Today', yesterday: 'Yesterday', days14: '14 days', questions: 'Questions', tools: 'Tools opened (in the app)', documents: 'Documents (downloaded, printed, sent to Telegram)', analyses: 'Document checks', live: 'Live voice sessions', voiceMin: 'Live voice, minutes' },
    tools: { title: 'Most used tools', empty: 'No data yet' },
    lawyers: { title: 'Advocates', approved: 'Listed', verified: 'Verified in the registry', pending: 'Applications pending', requests: 'Requests from citizens', taken: 'Accepted by an advocate' },
    paid: { title: 'Paid calls today (estimate)', gemini: 'Gemini spend', answers: 'Answers (site and bot)', live: 'Live voice, minutes', guides: 'Guides', analyses: 'Document checks', voice: 'Speech out · speech in' },
    money: { title: 'Subscription and payments', payers: 'Paying users', proActive: 'PRO active (incl. advocates’ gift month)', pending: 'Receipts pending', revenue: 'Revenue, 14 days', referrals: 'Joined by invitation' },
    users: { title: 'Registered users', name: 'Name', telegram: 'Telegram', source: 'First sign-in', first: 'Registered', last: 'Last active', actions: 'Actions', none: 'Nobody has registered yet.', bot: 'Bot', site: 'Site', wantsPro: 'asked for a plan' },
    payments: { title: 'Payments', id: 'Receipt no.', who: 'Who', amount: 'Amount', status: 'Status', time: 'Time', none: 'No payments yet. Receipts are approved in the Telegram bot.', approved: 'Confirmed', rejected: 'Rejected', pending: 'Pending' },
    login: {
      title: 'Admin sign-in',
      login: 'Login',
      password: 'Password',
      submit: 'Sign in',
      show: 'Show password',
      hide: 'Hide password',
      bad: 'Wrong login or password.',
      many: 'Too many attempts. Try again in a few minutes.',
      network: 'Could not reach the server. Check the connection and try again.',
      notConfigured: 'No password is set yet. In a terminal: node scripts/set-admin-login.mjs',
      hint: 'In the Telegram bot, /admin → “To‘liq panel” opens this panel without a password.',
      notAdmin: 'This Telegram account is not an admin. Sign in with login and password.',
      expired: 'The session has expired. Sign in again.',
      reopen: 'This Telegram window is out of date. Reopen the panel with the “To‘liq panel” button in the bot, or sign in with login and password.',
      opening: 'Signing in with Telegram…',
    },
    failed: (c) => `Could not load the data (${c}). Press Refresh.`,
    noDb: 'The database is not connected.',
    currency: 'UZS',
  },
};
