// Fuqaro va advokat yozishmasi matnlari uch tilda (andoza: ../cabinet/text.ts). Vaqt yozuvlari («5 daqiqa oldin») kabinet matnidan olinadi.
import type { Lang } from '../../domain/lang';

export interface ChatText {
  entry: { title: string; sub: string; open: string };
  list: {
    title: string;
    close: string;
    loading: string;
    emptyTitle: string;
    empty: string;
    failedTitle: string;
    failed: string;
    retry: string;
    waiting: string;
    noMessages: string;
    lastMine: string;
    client: string;
    lawyer: string;
  };
  view: {
    back: string;
    waitingTitle: string;
    request: string;
    summary: string;
    summaryNote: string;
    noText: string;
    empty: string;
    openNote: string;
    placeholder: string;
    send: string;
    sending: string;
    failed: string;
    retry: string;
    remove: string;
    notTaken: string;
    busy: string;
    offline: string;
    goneTitle: string;
    gone: string;
    forbiddenTitle: string;
    forbidden: string;
    authTitle: string;
    auth: string;
    login: string;
    loginReason: string;
    errorTitle: string;
    error: string;
    loading: string;
    verified: string;
    counter: (n: number, max: number) => string;
    today: string;
  };
  /** Advokat kabinetidagi tugma va AI xulosasi */
  lead: { chat: string; summary: string };
  /** So'rov yuborilgandan keyingi qator */
  follow: string;
}

export const CHAT_TEXT: Record<Lang, ChatText> = {
  uz: {
    entry: { title: 'Suhbatlarim', sub: "Advokat va mijoz o'rtasidagi yozishmalar", open: 'Suhbatlarimni ochish' },
    list: {
      title: 'Suhbatlarim',
      close: 'Yopish',
      loading: 'Suhbatlar yuklanmoqda…',
      emptyTitle: "Hozircha suhbat yo'q",
      empty: "Advokatga so'rov qoldiring. Advokat qabul qilgach, shu yerda u bilan yozishasiz.",
      failedTitle: "Suhbatlarni yuklab bo'lmadi",
      failed: "Aloqa yo'q yoki server javob bermadi. Birozdan keyin qayta urinib ko'ring.",
      retry: 'Qayta urinish',
      waiting: 'Advokat hali qabul qilmagan',
      noMessages: "Hali xabar yo'q — birinchi bo'lib yozing",
      lastMine: 'Siz yozdingiz',
      client: 'Mijoz',
      lawyer: 'Advokat',
    },
    view: {
      back: 'Orqaga',
      waitingTitle: 'Advokat kutilmoqda',
      request: "So'rov",
      summary: 'AI xulosa',
      summaryNote: "Davo bilan suhbatdan avtomatik tayyorlangan. Xato bo'lishi mumkin.",
      noText: "Matn yozilmagan — faqat yo'nalish tanlangan.",
      empty: "Hali xabar yo'q. Salomlashib, vaziyatni qisqacha yozing.",
      openNote: "Advokat so'rovni hali qabul qilmagan. Qabul qilgach, shu yerda yozishish mumkin bo'ladi — bot sizga xabar beradi.",
      placeholder: 'Xabar yozing…',
      send: 'Yuborish',
      sending: 'Yuborilmoqda',
      failed: 'Yuborilmadi',
      retry: 'Qayta yuborish',
      remove: "O'chirish",
      notTaken: "So'rov hali qabul qilinmagan — xabar yuborilmadi.",
      busy: "Juda tez yozilyapti. Birozdan keyin qayta yuboring.",
      offline: 'Aloqa uzildi. Yangi xabarlar aloqa tiklangach keladi.',
      goneTitle: "Suhbat topilmadi",
      gone: "Bu so'rov o'chirilgan yoki muddati tugagan.",
      forbiddenTitle: "Bu suhbat sizniki emas",
      forbidden: "Suhbatni faqat so'rov egasi va uni qabul qilgan advokat ko'radi. Boshqa Telegram hisobi bilan kirgan bo'lishingiz mumkin.",
      authTitle: 'Kirish kerak',
      auth: "Suhbatni ko'rish uchun Telegram orqali kiring.",
      login: 'Telegram orqali kirish',
      loginReason: "Advokat bilan yozishmani ochish uchun Telegram orqali kiring.",
      errorTitle: "Suhbatni yuklab bo'lmadi",
      error: "Aloqa yo'q yoki server javob bermadi. Birozdan keyin qayta urinib ko'ring.",
      loading: 'Suhbat yuklanmoqda…',
      verified: "Reyestr bo'yicha tasdiqlangan",
      counter: (n, max) => `${n} / ${max}`,
      today: 'Bugun',
    },
    lead: { chat: 'Chat', summary: 'AI xulosa' },
    follow: "Advokat qabul qilgach, u bilan «Suhbatlarim» bo'limida yozishasiz.",
  },
  ru: {
    entry: { title: 'Мои переписки', sub: 'Переписка адвоката и клиента в Davo', open: 'Открыть мои переписки' },
    list: {
      title: 'Мои переписки',
      close: 'Закрыть',
      loading: 'Загружаем переписки…',
      emptyTitle: 'Пока нет переписок',
      empty: 'Оставьте запрос адвокату. Когда адвокат его примет, вы переписываетесь здесь.',
      failedTitle: 'Не удалось загрузить переписки',
      failed: 'Нет связи или сервер не ответил. Попробуйте ещё раз чуть позже.',
      retry: 'Повторить',
      waiting: 'Адвокат ещё не принял запрос',
      noMessages: 'Сообщений пока нет — напишите первым',
      lastMine: 'Вы написали',
      client: 'Клиент',
      lawyer: 'Адвокат',
    },
    view: {
      back: 'Назад',
      waitingTitle: 'Ждём адвоката',
      request: 'Запрос',
      summary: 'AI-резюме',
      summaryNote: 'Составлено автоматически по разговору с Davo. Возможны неточности.',
      noText: 'Текста нет — выбрано только направление.',
      empty: 'Сообщений пока нет. Поздоровайтесь и коротко опишите ситуацию.',
      openNote: 'Адвокат ещё не принял запрос. После этого здесь можно будет переписываться — бот вам сообщит.',
      placeholder: 'Напишите сообщение…',
      send: 'Отправить',
      sending: 'Отправляется',
      failed: 'Не отправлено',
      retry: 'Отправить снова',
      remove: 'Удалить',
      notTaken: 'Запрос ещё не принят — сообщение не отправлено.',
      busy: 'Слишком часто. Отправьте чуть позже.',
      offline: 'Связь прервалась. Новые сообщения придут, когда она восстановится.',
      goneTitle: 'Переписка не найдена',
      gone: 'Этот запрос удалён или его срок истёк.',
      forbiddenTitle: 'Это не ваша переписка',
      forbidden: 'Переписку видят только автор запроса и принявший его адвокат. Возможно, вы вошли с другого аккаунта Telegram.',
      authTitle: 'Нужно войти',
      auth: 'Чтобы открыть переписку, войдите через Telegram.',
      login: 'Войти через Telegram',
      loginReason: 'Войдите через Telegram, чтобы открыть переписку с адвокатом.',
      errorTitle: 'Не удалось загрузить переписку',
      error: 'Нет связи или сервер не ответил. Попробуйте ещё раз чуть позже.',
      loading: 'Загружаем переписку…',
      verified: 'Проверен по реестру Минюста',
      counter: (n, max) => `${n} / ${max}`,
      today: 'Сегодня',
    },
    lead: { chat: 'Чат', summary: 'AI-резюме' },
    follow: 'Когда адвокат примет запрос, переписывайтесь с ним в разделе «Мои переписки».',
  },
  en: {
    entry: { title: 'My conversations', sub: 'Lawyer–client messages inside Davo', open: 'Open my conversations' },
    list: {
      title: 'My conversations',
      close: 'Close',
      loading: 'Loading conversations…',
      emptyTitle: 'No conversations yet',
      empty: 'Send a request to a lawyer. Once a lawyer accepts it, you chat here.',
      failedTitle: 'Could not load conversations',
      failed: 'No connection or the server did not respond. Please try again a bit later.',
      retry: 'Try again',
      waiting: 'No lawyer has accepted yet',
      noMessages: 'No messages yet — say hello first',
      lastMine: 'You wrote',
      client: 'Client',
      lawyer: 'Lawyer',
    },
    view: {
      back: 'Back',
      waitingTitle: 'Waiting for a lawyer',
      request: 'Request',
      summary: 'AI summary',
      summaryNote: 'Prepared automatically from the conversation with Davo. It may contain mistakes.',
      noText: 'No text — only the area of law was chosen.',
      empty: 'No messages yet. Say hello and briefly describe the situation.',
      openNote: 'No lawyer has accepted the request yet. Once one does, you can chat here — the bot will let you know.',
      placeholder: 'Write a message…',
      send: 'Send',
      sending: 'Sending',
      failed: 'Not sent',
      retry: 'Send again',
      remove: 'Remove',
      notTaken: 'The request has not been accepted yet — the message was not sent.',
      busy: 'Too many messages. Please send again in a moment.',
      offline: 'Connection lost. New messages will arrive once it is back.',
      goneTitle: 'Conversation not found',
      gone: 'This request was deleted or has expired.',
      forbiddenTitle: 'This is not your conversation',
      forbidden: 'Only the person who made the request and the lawyer who accepted it can see this conversation. You may be signed in with another Telegram account.',
      authTitle: 'Sign-in required',
      auth: 'Sign in with Telegram to open the conversation.',
      login: 'Sign in with Telegram',
      loginReason: 'Sign in with Telegram to open your conversation with the lawyer.',
      errorTitle: 'Could not load the conversation',
      error: 'No connection or the server did not respond. Please try again a bit later.',
      loading: 'Loading conversation…',
      verified: 'Verified in the Ministry of Justice registry',
      counter: (n, max) => `${n} / ${max}`,
      today: 'Today',
    },
    lead: { chat: 'Chat', summary: 'AI summary' },
    follow: 'Once a lawyer accepts, you chat with them in “My conversations”.',
  },
};
