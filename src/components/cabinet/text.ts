// Fuqaro so'rovi va advokat kabineti matnlari uch tilda (andoza: ../admin/text.ts). Sonlar funksiya orqali beriladi:
// so'rov nechta advokatga borishi serverdagi sozlamadan (LEAD_BATCH) kelib chiqadi, matnga qo'lda yozilmaydi.
import type { Lang } from '../../domain/lang';

export interface CabinetText {
  tabs: { label: string; cabinet: string; directory: string };
  login: string;
  /** Reyestr belgisi: ro'yxatdagi kartochkada ham, kabinetda ham bir xil yozuv */
  mark: string;
  need: {
    heroTitle: string;
    heroSub: (n: number) => string;
    open: string;
    title: string;
    close: string;
    area: string;
    optional: string;
    areaHint: string;
    region: string;
    regionAny: string;
    /** Hudud tanlanganda select ostidagi qator */
    regionHint: string;
    text: string;
    placeholder: string;
    privacy: string;
    submit: string;
    sending: string;
    retry: string;
    empty: string;
    busy: string;
    failed: string;
    loginReason: string;
    loginNote: string;
    sentTitle: string;
    sent: (n: number) => string;
    queuedTitle: string;
    queued: string;
    againTitle: string;
    again: string;
    backToText: string;
    where: (bot: string) => string;
    verify: string;
    done: string;
    viaBot: string;
  };
  cab: {
    loading: string;
    listed: string;
    refresh: string;
    updated: (time: string) => string;
    pushNote: string;
    statsLabel: string;
    stats: { received: string; taken: string; open: string };
    requests: string;
    anyArea: string;
    anyRegion: string;
    noText: string;
    state: { new: string; mine: string; taken: string };
    take: string;
    taking: string;
    takeHint: string;
    accepted: string;
    client: string;
    clientLoading: string;
    write: string;
    noUsername: string;
    takenAt: (time: string) => string;
    takenByOther: string;
    lostRace: string;
    gone: string;
    notYours: string;
    /** Yashirin profil so'rovni qabul qila olmaydi: avval reyestr bo'yicha tasdiqlash kerak */
    takeHidden: string;
    takeLimit: (n: number) => string;
    takeBusy: string;
    takeFailed: string;
    emptyTitle: string;
    emptySub: string;
    howTitle: string;
    how: (n: number) => string[];
    footnote: string;
    stale: string;
    failedTitle: string;
    failed: string;
    retry: string;
    authTitle: string;
    auth: string;
    loginReason: string;
    onlyListed: string;
    hiddenPill: string;
    reg: { title: string; fullName: string; firm: string; licType: string; since: string; source: string };
    verify: { reviewTitle: string; review: string; hiddenTitle: string; hidden: string; offerTitle: string; offer: string; button: string };
  };
  list: { failedTitle: string; failed: string; retry: string };
  pending: { title: string; text: string };
  ago: { now: string; min: (n: number) => string; hour: (n: number) => string; day: (n: number) => string };
}

/** Ruscha son kelishigi: 1 запрос, 2–4 запроса, 5 va undan ko'p (11–14 ham) — запросов */
const ruRequests = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'запрос' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'запроса' : 'запросов');

export const CABINET_TEXT: Record<Lang, CabinetText> = {
  uz: {
    tabs: { label: "Bo'lim", cabinet: 'Kabinet', directory: 'Advokatlar' },
    login: 'Telegram orqali kirish',
    mark: "Reyestr bo'yicha tasdiqlangan",
    need: {
      heroTitle: 'Advokat kerakmi?',
      heroSub: (n) => `Muammoingizni yozing — so'rovingiz ${n} tagacha mos advokatga boradi. Birinchi qabul qilgani sizga Telegramda yozadi.`,
      open: "So'rov qoldirish",
      title: "Advokatga so'rov",
      close: 'Yopish',
      area: "Yo'nalish",
      optional: 'ixtiyoriy',
      areaHint: "Aniq bilmasangiz, tanlamasangiz ham bo'ladi.",
      region: 'Hudud',
      regionAny: "Farqi yo'q",
      regionHint: "So'rov avval shu hududdagi advokatlarga boradi.",
      text: 'Muammoingiz',
      placeholder: "Masalan: ish beruvchi ikki oydan beri oylik bermayapti. Nima qilsam bo'ladi?",
      privacy: "Ism va Telegram manzilingiz faqat so'rovni qabul qilgan advokatga ko'rinadi. Pasport va JShShIR raqamlarini yozmang. Telefon raqami, @username, Telegram havolasi va e-pochta manzili matndan yashiriladi — advokat sizga Telegramda yozadi.",
      submit: "So'rovni yuborish",
      sending: 'Yuborilmoqda…',
      retry: 'Qayta yuborish',
      empty: "Yo'nalishni tanlang yoki muammoingizni qisqacha yozing.",
      busy: "Juda ko'p so'rov yuborildi. Birozdan keyin qayta urinib ko'ring.",
      failed: "Yuborib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.",
      loginReason: "So'rovni yuborish uchun Telegram orqali kiring — advokat sizga o'sha yerda yozadi. Yozganlaringiz saqlanib turadi.",
      loginNote: 'Yuborish uchun Telegram orqali kiring. Yozganlaringiz saqlangan.',
      sentTitle: "So'rov yuborildi",
      sent: (n) => `So'rovingiz ${n} ta advokatga yuborildi. Birinchi qabul qilgan advokat sizga Telegram orqali yozadi.`,
      queuedTitle: "So'rov qabul qilindi",
      queued: "So'rovingiz bizga yetib keldi, lekin hozircha hech bir advokatga yetib bormadi. Advokat qabul qilsa, bot sizga xabar beradi.",
      againTitle: "Sizda ochiq so'rov bor",
      again: "Bugun yuborgan so'rovingiz hali ochiq — yangisi yuborilmadi. Advokat qabul qilsa, bot sizga xabar beradi.",
      backToText: 'Matnga qaytish',
      where: (bot) => `Xabar Telegramda @${bot} botidan keladi.`,
      verify: "Ro'yxatdagi belgili advokatlar Adliya vazirligi reyestri bo'yicha tekshirilgan. Belgisi yo'q advokatdan kelishishdan oldin guvohnomasini so'rang. Hech kimga oldindan pul o'tkazmang.",
      done: 'Yaxshi',
      viaBot: "Yoki so'rovni Telegram botda qoldiring",
    },
    cab: {
      loading: 'Kabinet yuklanmoqda…',
      listed: "Ro'yxatda",
      refresh: 'Yangilash',
      updated: (time) => `Yangilandi ${time}`,
      pushNote: "Yangi so'rov kelganda bot Telegramda xabar yuboradi.",
      statsLabel: "So'rovlar soni",
      stats: { received: 'Kelgan', taken: 'Qabul qilingan', open: 'Ochiq' },
      requests: "So'rovlar",
      anyArea: "Yo'nalish ko'rsatilmagan",
      anyRegion: "Hudud ko'rsatilmagan",
      noText: 'Mijoz izoh yozmagan.',
      state: { new: 'Yangi', mine: 'Sizda', taken: 'Band' },
      take: 'Qabul qilaman',
      taking: 'Qabul qilinmoqda…',
      takeHint: 'Qabul qilsangiz, mijozning ismi va Telegram manzili ochiladi.',
      accepted: 'Qabul qilindi. Bot mijozga ismingiz va Telegram manzilingizni yuboradi.',
      client: 'Mijoz',
      clientLoading: 'Mijoz kontakti yuklanmoqda…',
      write: 'Telegramda yozish',
      noUsername: "Mijozda username yo'q. Havola ochilmasa, bot yuborgan xabardagi kontaktdan foydalaning.",
      takenAt: (time) => `Qabul qilingan: ${time}`,
      takenByOther: 'Boshqa advokat qabul qildi',
      lostRace: "Boshqa advokat qabul qilib bo'ldi",
      gone: "Bu so'rov endi mavjud emas.",
      notYours: "Bu so'rov sizga yuborilmagan.",
      takeHidden: "Profilingiz ro'yxatda ko'rinmayapti, shuning uchun so'rovni qabul qilib bo'lmaydi. Avval botda reyestr orqali tasdiqlang.",
      takeLimit: (n) => `Bugun ${n} ta so'rov qabul qildingiz — bu kunlik chegara. Qolganini ertaga qabul qilasiz.`,
      takeBusy: "Juda tez-tez bosildi. Birozdan keyin urinib ko'ring.",
      takeFailed: "Qabul qilib bo'lmadi. Qayta urinib ko'ring.",
      emptyTitle: "Hozircha so'rov yo'q",
      emptySub: "Yangi so'rov kelganda bot xabar beradi va u shu yerda paydo bo'ladi.",
      howTitle: "So'rovlar qanday keladi",
      how: (n) => [
        "Fuqaro ilovada yoki botda so'rov qoldiradi.",
        `So'rov navbat bilan ${n} tagacha advokatga boradi: yo'nalishi mos, avval shu hududdagilar, eng uzoq kutgani birinchi.`,
        "Birinchi bo'lib qabul qilgan advokat mijozning kontaktini oladi.",
      ],
      footnote: "Mijozning ismi va kontakti faqat siz qabul qilgan so'rovda ko'rinadi.",
      stale: "Yangilab bo'lmadi — oldingi ma'lumot ko'rsatilmoqda.",
      failedTitle: "Kabinetni yuklab bo'lmadi",
      failed: "Internetni tekshirib, qayta urinib ko'ring.",
      retry: 'Qayta urinish',
      authTitle: 'Sessiya muddati tugadi',
      auth: 'Kabinetni ochish uchun Telegram orqali qaytadan kiring.',
      loginReason: 'Advokat kabinetini ochish uchun Telegram orqali kiring.',
      onlyListed: "Kabinet ro'yxatdagi advokatlar uchun ochiladi.",
      hiddenPill: "Ro'yxatda ko'rinmaydi",
      reg: {
        title: "Reyestrdagi ma'lumot",
        fullName: 'F.I.Sh.',
        firm: 'Advokatlik tuzilmasi',
        licType: 'Litsenziya turi',
        since: 'Litsenziya berilgan',
        source: "Adliya vazirligining ochiq reyestridan olingan (e-advokat.uz). Tekshiruv paytidagi holat.",
      },
      verify: {
        reviewTitle: "Arizangiz qo'lda ko'rib chiqilmoqda",
        review: "Reyestrda shu ism-familiyali advokat topildi, lekin Telegram raqamingiz bo'yicha sizni avtomatik tasdiqlab bo'lmadi. Admin arizani qo'lda ko'rib chiqadi, natijani bot xabar qiladi.",
        hiddenTitle: "Profilingiz ro'yxatda ko'rinmayapti",
        hidden: "Ismingiz to'liq yozilmagan, shuning uchun profilingiz ochiq ro'yxatda ko'rinmaydi va unga so'rov kelmaydi. Botda reyestr orqali tasdiqlang — ismingiz reyestrdagidek ko'rsatiladi.",
        offerTitle: 'Profilingizni reyestr orqali tasdiqlang',
        offer: "Tasdiqlangan advokatlar ro'yxatda birinchi turadi va so'rovlarni ham birinchi oladi. Botda telefon raqamingizni yuborasiz — tekshiruv odatda bir daqiqadan kam vaqt oladi.",
        button: 'Botda tasdiqlash',
      },
    },
    list: { failedTitle: "Ro'yxatni yuklab bo'lmadi", failed: "Aloqa yo'q yoki server javob bermadi. Birozdan keyin qayta urinib ko'ring.", retry: 'Qayta urinish' },
    pending: { title: "Arizangiz ko'rib chiqilmoqda", text: "Tasdiqlangach, ro'yxatga chiqasiz va so'rovlar kabinetingizga kela boshlaydi. Natijani bot xabar qiladi. Botda reyestr tekshiruvidan hali o'tmagan bo'lsangiz, /advokat ni yuboring — usiz ariza tasdiqlanmaydi." },
    ago: { now: 'hozirgina', min: (n) => `${n} daqiqa oldin`, hour: (n) => `${n} soat oldin`, day: (n) => `${n} kun oldin` },
  },
  ru: {
    tabs: { label: 'Раздел', cabinet: 'Кабинет', directory: 'Адвокаты' },
    login: 'Войти через Telegram',
    mark: 'Проверен по реестру Минюста',
    need: {
      heroTitle: 'Нужен адвокат?',
      heroSub: (n) => `Опишите проблему — запрос получат до ${n} подходящих адвокатов. Первый, кто его примет, напишет вам в Telegram.`,
      open: 'Оставить запрос',
      title: 'Запрос адвокату',
      close: 'Закрыть',
      area: 'Направление',
      optional: 'необязательно',
      areaHint: 'Если не уверены, можно не выбирать.',
      region: 'Регион',
      regionAny: 'Не важно',
      regionHint: 'Запрос сначала получат адвокаты этого региона.',
      text: 'Ваша проблема',
      placeholder: 'Например: работодатель два месяца не платит зарплату. Что можно сделать?',
      privacy: 'Ваше имя и адрес в Telegram увидит только адвокат, принявший запрос. Не пишите номера паспорта и ПИНФЛ. Номер телефона, @username, ссылка на Telegram и e-mail в тексте скрываются — адвокат напишет вам в Telegram.',
      submit: 'Отправить запрос',
      sending: 'Отправляем…',
      retry: 'Отправить ещё раз',
      empty: 'Выберите направление или коротко опишите проблему.',
      busy: 'Слишком много запросов. Попробуйте чуть позже.',
      failed: 'Не удалось отправить. Проверьте интернет и попробуйте ещё раз.',
      loginReason: 'Чтобы отправить запрос, войдите через Telegram — адвокат напишет вам туда. Написанный текст сохранится.',
      loginNote: 'Чтобы отправить, войдите через Telegram. Текст сохранён.',
      sentTitle: 'Запрос отправлен',
      sent: (n) => `Ваш запрос отправлен ${n} ${n === 1 ? 'адвокату' : 'адвокатам'}. Первый, кто его примет, напишет вам в Telegram.`,
      queuedTitle: 'Запрос принят',
      queued: 'Мы получили ваш запрос, но пока он не дошёл ни до одного адвоката. Если адвокат его примет, бот вам сообщит.',
      againTitle: 'У вас есть открытый запрос',
      again: 'Запрос, который вы отправили сегодня, ещё открыт — новый не отправлен. Если адвокат его примет, бот вам сообщит.',
      backToText: 'Вернуться к тексту',
      where: (bot) => `Сообщение придёт в Telegram от бота @${bot}.`,
      verify: 'Адвокаты с отметкой в каталоге проверены по реестру Минюста. Адвоката без отметки до договорённости попросите показать удостоверение. Никому не переводите деньги заранее.',
      done: 'Хорошо',
      viaBot: 'Или оставьте запрос в Telegram-боте',
    },
    cab: {
      loading: 'Кабинет загружается…',
      listed: 'В каталоге',
      refresh: 'Обновить',
      updated: (time) => `Обновлено ${time}`,
      pushNote: 'Когда приходит новый запрос, бот пишет вам в Telegram.',
      statsLabel: 'Число запросов',
      stats: { received: 'Получено', taken: 'Принято', open: 'Открыто' },
      requests: 'Запросы',
      anyArea: 'Направление не указано',
      anyRegion: 'Регион не указан',
      noText: 'Клиент не оставил описания.',
      state: { new: 'Новый', mine: 'Ваш', taken: 'Занят' },
      take: 'Принимаю',
      taking: 'Принимаем…',
      takeHint: 'После принятия откроются имя клиента и его адрес в Telegram.',
      accepted: 'Принято. Бот отправит клиенту ваше имя и адрес в Telegram.',
      client: 'Клиент',
      clientLoading: 'Контакт клиента загружается…',
      write: 'Написать в Telegram',
      noUsername: 'У клиента нет username. Если ссылка не открывается, воспользуйтесь контактом из сообщения бота.',
      takenAt: (time) => `Принят: ${time}`,
      takenByOther: 'Запрос принял другой адвокат',
      lostRace: 'Другой адвокат уже принял этот запрос',
      gone: 'Этого запроса больше нет.',
      notYours: 'Этот запрос вам не отправляли.',
      takeHidden: 'Ваш профиль не виден в каталоге, поэтому принять запрос нельзя. Сначала подтвердите профиль по реестру в боте.',
      takeLimit: (n) => `Сегодня вы приняли ${n} ${ruRequests(n)} — это дневной лимит. Остальные сможете принять завтра.`,
      takeBusy: 'Слишком часто. Попробуйте чуть позже.',
      takeFailed: 'Не удалось принять. Попробуйте ещё раз.',
      emptyTitle: 'Запросов пока нет',
      emptySub: 'Когда придёт новый запрос, бот сообщит об этом, и он появится здесь.',
      howTitle: 'Как приходят запросы',
      how: (n) => [
        'Гражданин оставляет запрос в приложении или в боте.',
        `Запрос по очереди получают до ${n} адвокатов: по направлению, сначала из того же региона, первым — тот, кто дольше ждал.`,
        'Контакт клиента получает адвокат, который первым принял запрос.',
      ],
      footnote: 'Имя и контакт клиента видны только в запросах, которые приняли вы.',
      stale: 'Не удалось обновить — показаны прежние данные.',
      failedTitle: 'Не удалось загрузить кабинет',
      failed: 'Проверьте интернет и попробуйте ещё раз.',
      retry: 'Повторить',
      authTitle: 'Сессия истекла',
      auth: 'Чтобы открыть кабинет, войдите через Telegram ещё раз.',
      loginReason: 'Войдите через Telegram, чтобы открыть кабинет адвоката.',
      onlyListed: 'Кабинет открывается для адвокатов из каталога.',
      hiddenPill: 'Не виден в каталоге',
      reg: {
        title: 'Данные реестра',
        fullName: 'Ф.И.О.',
        firm: 'Адвокатское формирование',
        licType: 'Вид лицензии',
        since: 'Лицензия выдана',
        source: 'Из открытого реестра Министерства юстиции (e-advokat.uz). Данные на момент проверки.',
      },
      verify: {
        reviewTitle: 'Заявка проверяется вручную',
        review: 'В реестре найден адвокат с такими фамилией и именем, но автоматически подтвердить вас по номеру Telegram не удалось. Администратор проверит заявку вручную, о решении сообщит бот.',
        hiddenTitle: 'Ваш профиль не виден в каталоге',
        hidden: 'Имя в профиле указано не полностью, поэтому профиль не показывается в каталоге и запросы на него не приходят. Подтвердите профиль по реестру в боте — имя будет показано как в реестре.',
        offerTitle: 'Подтвердите профиль по реестру',
        offer: 'Проверенные адвокаты стоят в каталоге первыми и первыми получают запросы. В боте нужно отправить свой номер телефона — проверка обычно занимает меньше минуты.',
        button: 'Подтвердить в боте',
      },
    },
    list: { failedTitle: 'Не удалось загрузить список', failed: 'Нет связи или сервер не ответил. Попробуйте ещё раз чуть позже.', retry: 'Повторить' },
    pending: { title: 'Ваша заявка на рассмотрении', text: 'После подтверждения вы появитесь в каталоге, а запросы начнут приходить в ваш кабинет. О решении сообщит бот. Если вы ещё не прошли проверку по реестру в боте, отправьте /advokat — без неё заявка не подтверждается.' },
    ago: { now: 'только что', min: (n) => `${n} мин назад`, hour: (n) => `${n} ч назад`, day: (n) => `${n} дн. назад` },
  },
  en: {
    // Inglizcha nomi botdagi tugma va /cabinet buyrug'i bilan bir xil: «Cabinet»
    tabs: { label: 'Section', cabinet: 'Cabinet', directory: 'Lawyers' },
    login: 'Sign in with Telegram',
    mark: 'Verified in the Ministry of Justice registry',
    need: {
      heroTitle: 'Need a lawyer?',
      heroSub: (n) => `Describe your problem — up to ${n} matching lawyers get the request. The first one to accept writes to you on Telegram.`,
      open: 'Leave a request',
      title: 'Request a lawyer',
      close: 'Close',
      area: 'Area of law',
      optional: 'optional',
      areaHint: 'Not sure? You can leave it empty.',
      region: 'Region',
      regionAny: 'Any region',
      regionHint: 'The request goes to lawyers in this region first.',
      text: 'Your problem',
      placeholder: 'For example: my employer has not paid my salary for two months. What can I do?',
      privacy: 'Your name and Telegram address are shown only to the lawyer who accepts the request. Do not write passport or PINFL numbers. A phone number, @username, Telegram link or e-mail address in the text is hidden — the lawyer will write to you on Telegram.',
      submit: 'Send the request',
      sending: 'Sending…',
      retry: 'Send again',
      empty: 'Choose an area or briefly describe your problem.',
      busy: 'Too many requests. Please try again a little later.',
      failed: 'Could not send. Check your connection and try again.',
      loginReason: 'Sign in with Telegram to send the request — the lawyer will write to you there. What you typed is kept.',
      loginNote: 'Sign in with Telegram to send. Your text is saved.',
      sentTitle: 'Request sent',
      sent: (n) => `Your request was sent to ${n} ${n === 1 ? 'lawyer' : 'lawyers'}. The first one to accept will write to you on Telegram.`,
      queuedTitle: 'Request received',
      queued: 'We have received your request, but it has not reached any lawyer yet. If a lawyer accepts it, the bot will tell you.',
      againTitle: 'You have an open request',
      again: 'The request you sent today is still open — the new one was not sent. If a lawyer accepts it, the bot will tell you.',
      backToText: 'Back to my text',
      where: (bot) => `The message arrives on Telegram from the @${bot} bot.`,
      verify: 'Lawyers with the mark in the list were checked in the Ministry of Justice registry. Ask a lawyer without the mark to show their licence before you agree on anything. Do not send money in advance to anyone.',
      done: 'OK',
      viaBot: 'Or leave the request in the Telegram bot',
    },
    cab: {
      loading: 'Loading the cabinet…',
      listed: 'Listed',
      refresh: 'Refresh',
      updated: (time) => `Updated ${time}`,
      pushNote: 'When a new request arrives, the bot messages you on Telegram.',
      statsLabel: 'Request counts',
      stats: { received: 'Received', taken: 'Accepted', open: 'Open' },
      requests: 'Requests',
      anyArea: 'Area not specified',
      anyRegion: 'Region not specified',
      noText: 'The client left no description.',
      state: { new: 'New', mine: 'Yours', taken: 'Taken' },
      take: 'Accept',
      taking: 'Accepting…',
      takeHint: "Once you accept, the client's name and Telegram address are revealed.",
      accepted: 'Accepted. The bot sends the client your name and Telegram address.',
      client: 'Client',
      clientLoading: "Loading the client's contact…",
      write: 'Write on Telegram',
      noUsername: "The client has no username. If the link does not open, use the contact in the bot's message.",
      takenAt: (time) => `Accepted: ${time}`,
      takenByOther: 'Another lawyer accepted it',
      lostRace: 'Another lawyer has already accepted it',
      gone: 'This request no longer exists.',
      notYours: 'This request was not sent to you.',
      takeHidden: 'Your profile is not shown in the list, so the request cannot be accepted. Confirm it through the registry in the bot first.',
      takeLimit: (n) => `You have accepted ${n} ${n === 1 ? 'request' : 'requests'} today — that is the daily limit. You can accept the rest tomorrow.`,
      takeBusy: 'Too many attempts. Try again a little later.',
      takeFailed: 'Could not accept. Try again.',
      emptyTitle: 'No requests yet',
      emptySub: 'When a new request arrives, the bot notifies you and it appears here.',
      howTitle: 'How requests arrive',
      how: (n) => [
        'A citizen leaves a request in the app or in the bot.',
        `Up to ${n} lawyers receive it by rotation: matching area, same region first, whoever has waited longest first.`,
        "The first lawyer to accept gets the client's contact.",
      ],
      footnote: "A client's name and contact are visible only in the requests you accepted.",
      stale: 'Could not refresh — showing earlier data.',
      failedTitle: 'Could not load the cabinet',
      failed: 'Check your connection and try again.',
      retry: 'Try again',
      authTitle: 'Your session has expired',
      auth: 'Sign in with Telegram again to open the cabinet.',
      loginReason: 'Sign in with Telegram to open the lawyer cabinet.',
      onlyListed: 'The cabinet opens for listed lawyers.',
      hiddenPill: 'Not shown in the list',
      reg: {
        title: 'Registry details',
        fullName: 'Full name',
        firm: 'Law office',
        licType: 'Licence type',
        since: 'Licence issued',
        source: 'From the open registry of the Ministry of Justice (e-advokat.uz), as at the time of the check.',
      },
      verify: {
        reviewTitle: 'Your application is being reviewed by hand',
        review: 'An advocate with this name was found in the registry, but we could not confirm you automatically by your Telegram number. An admin will review the application by hand; the bot will tell you the result.',
        hiddenTitle: 'Your profile is not shown in the list',
        hidden: 'Your name is not written in full, so your profile is not shown in the public list and receives no requests. Confirm it through the registry in the bot — your name will then be shown as in the registry.',
        offerTitle: 'Confirm your profile through the registry',
        offer: 'Verified lawyers appear first in the list and receive requests first. In the bot you send your phone number — the check usually takes less than a minute.',
        button: 'Confirm in the bot',
      },
    },
    list: { failedTitle: 'Could not load the list', failed: 'No connection, or the server did not respond. Try again in a moment.', retry: 'Try again' },
    pending: { title: 'Your application is under review', text: 'Once it is approved, you appear in the list and requests start arriving in your cabinet. The bot will tell you the result. If you have not yet passed the registry check in the bot, send /advokat — the application cannot be approved without it.' },
    ago: { now: 'just now', min: (n) => `${n} min ago`, hour: (n) => `${n} h ago`, day: (n) => `${n} ${n === 1 ? 'day' : 'days'} ago` },
  },
};
