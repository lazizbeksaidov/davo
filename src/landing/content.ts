// Tanishtiruv sahifasining barcha matnlari uch tilda. Faqat ma'lumot: mantiq yo'q.
// Asosiy til — o'zbek; rus va ingliz matnlari so'zma-so'z tarjima emas, shu tilda tabiiy yozilgan.
// Sonlar va imkoniyatlar koddan olingan, tests/landing-content.test.ts ularni kod bilan solishtiradi (kod o'zgarsa test yiqiladi):
//   narx va muddat — src/server/billing.ts (SUB_PRICE, SUB_DAYS); botdagi kunlik savollar — src/server/bot-chat.ts (BOT_LIMITS);
//   jonli suhbat — src/server/voice-quota.ts (QUOTA); so'rov nechta advokatga borishi — src/server/leads.ts (LEAD_BATCH);
//   aliment misoli — src/domain/calculators (aliment.compute).
// Advokatlar haqidagi har bir gap kod nima qilsa, shuni aytadi (src/server/lawyer-verify.ts, lawyers.ts, leads.ts): qo'shilayotgan advokat
//   Telegram raqamini yuboradi; raqam reyestrda faol litsenziyali yagona yozuvda bo'lsa — darhol tasdiqlanadi, bo'lmasa F.I.Sh. yoziladi va
//   admin qo'lda hal qiladi; tasdiqlanganlar belgili va ro'yxat boshida; tekshiruvdan oldin qo'shilganlar belgisiz qoladi —
//   shuning uchun «ro'yxatdagi hamma advokat tekshirilgan» deb yozilmaydi. Belgi nomi ilovadagidek: src/components/cabinet/text.ts (mark).
// Davo yuridik maslahat va'da qilmaydi: hamma joyda «huquqiy ma'lumot» va «advokatga yo'naltiradi» deyiladi.
import type { Lang } from '../domain/lang.ts';

export interface Chapter {
  label: string;
  /** Fe'lli to'liq gap: Davo nima qiladi */
  title: string;
  text: string;
  /** Bitta aniq misol (yalpiz fonda) */
  example: string;
  /** Skrinshot tavsifi (ekrandagi matn o'zbekcha) */
  alt: string;
}
export interface Fact {
  title: string;
  text: string;
}
export interface Faq {
  q: string;
  a: string;
}
export interface PriceRow {
  feature: string;
  free: string;
  pro: string;
}

export interface Plan {
  name: string;
  price: string;
  per: string;
  blurb: string;
  points: string[];
  cta: string;
}

export interface LandingContent {
  /** title — 60, description — 160 belgidan oshmaydi (test tekshiradi); locale — Open Graph uchun */
  meta: { title: string; description: string; ogAlt: string; locale: string };
  header: { skip: string; home: string; navLabel: string; nav: { tour: string; lawyers: string; price: string; faq: string }; langLabel: string; cta: string };
  /** h1 va h1Accent birga bitta sarlavha: ikkinchi qismi yashil rangda */
  /** chipCalc / chipCalcValue / chipLawyer — telefon yonidagi kichik kartalar: ilova haqiqatda chiqaradigan natijalar (ekran o'qiydigan dastur uchun yashirin emas) */
  hero: { label: string; h1: string; h1Accent: string; lead: string; primary: string; secondary: string; caption: string; alt: string; chipCalc: string; chipCalcValue: string; chipLawyer: string };
  tour: { label: string; title: string; chapters: [Chapter, Chapter, Chapter, Chapter] };
  trust: { label: string; statement: string; facts: [Fact, Fact, Fact] };
  lawyers: { label: string; title: string; points: [string, string, string]; cta: string; alt: string };
  /** plans — jadval ustidagi ikki tarif kartasi: raqamlar jadvaldagi bilan bir xil (rows), yangi va'da yo'q */
  price: { label: string; title: string; caption: string; cols: PriceRow; rows: PriceRow[]; note: string; plans: { free: Plan; pro: Plan & { badge: string }; compare: string } };
  faq: { label: string; title: string; items: [Faq, Faq, Faq, Faq, Faq, Faq] };
  closing: { title: string; primary: string; secondary: string };
  /** tagline — nomning ma'nosi: o'zbekcha ikki so'z o'yini — «da'vo» (talab) va «davo» (shifo) */
  footer: { navLabel: string; terms: string; bot: string; lawyers: string; rights: string; tagline: string; disclaimer: string };
}

const uz: LandingContent = {
  meta: {
    title: 'Davo — yuridik yordam: aliment kalkulyatori, ariza, advokat',
    description: "Huquqiy muammoingizni ayting. Davo qonunga tayanib tushuntiradi, alimentni hisoblaydi, ariza namunasini to'ldirib beradi va advokat topishga yordam beradi.",
    ogAlt: 'Davo — ovozli huquqiy yordamchi: telefonda ilovaning bosh ekrani',
    locale: 'uz_UZ',
  },
  header: {
    skip: "Asosiy mazmunga o'tish",
    home: 'Davo — bosh sahifa',
    navLabel: "Sahifa bo'limlari",
    nav: { tour: 'Imkoniyatlar', lawyers: 'Advokatlar uchun', price: 'Narxi', faq: 'Savollar' },
    langLabel: 'Til',
    cta: "Telegram'da ochish",
  },
  hero: {
    label: 'Ovozli huquqiy yordamchi',
    h1: 'Muammoingizni ayting —',
    h1Accent: "Davo yo'l ko'rsatadi",
    lead: "O'zbekcha, ruscha yoki inglizcha gapiring, xohlasangiz yozing. Davo qonunga tayanib tushuntiradi, hisoblab beradi, ariza tayyorlaydi va advokat topishga yordam beradi.",
    primary: "Telegram'da ochish",
    secondary: "Brauzerda sinab ko'rish",
    caption: "Bepul boshlaysiz. Ro'yxatdan o'tish shart emas.",
    alt: 'Davo ilovasining bosh ekrani: «Muammoingizni ayting» yozuvi va mikrofon tugmasi',
    chipCalc: 'Aliment · 2 bola',
    chipCalcValue: "2 000 000 so'm / oy",
    chipLawyer: "Reyestr bo'yicha tasdiqlangan advokat",
  },
  tour: {
    label: 'Davo nima qiladi',
    title: 'Bitta suhbatda savoldan tayyor arizagacha yetib borasiz',
    chapters: [
      {
        label: 'Savol-javob',
        title: 'Savolingizga qonun asosida javob beradi',
        text: "O'z so'zingiz bilan ayting yoki yozing. Davo nima qilish, qayerga borish va qanday hujjat kerakligini qadam-baqadam tushuntiradi va qonunning lex.uz'dagi matniga havola beradi.",
        example: "«Ish beruvchi meni ogohlantirmasdan ishdan bo'shatdi. Endi nima qilsam bo'ladi?»",
        alt: "Davo qo'llanmasi «Noqonuniy ishdan bo'shatilganda nima qilish kerak»: qisqa tushuntirish va birinchi qadam",
      },
      {
        label: 'Hisob-kitob',
        title: 'Aliment, davlat boji va kechiktirilgan qarz foizini hisoblab beradi',
        text: "Raqamlarni aytsangiz kifoya. Hisobni sun'iy intellekt emas, qonun asosida yozilgan formula bajaradi va qaysi moddaga tayanganini ko'rsatadi.",
        example: "Oylik daromad 6 000 000 so'm, ikki farzand — aliment oyiga taxminan 2 000 000 so'm.",
        alt: "Aliment kalkulyatori: 6 000 000 so'm daromad va ikki bola uchun oyiga taxminan 2 000 000 so'm",
      },
      {
        label: 'Ariza',
        title: "Arizani tayyorlab, Word faylini Telegram'ingizga yuboradi",
        text: "Kerakli ma'lumotni suhbat davomida o'zi so'raydi va arizani to'ldirib boradi. Tayyor faylni Word'da ochib tekshirasiz, kerak bo'lsa tuzatasiz va imzolaysiz.",
        example: 'Shablonlar: aliment undirish, qarzni undirish, ish haqini talab qilish, ijara garovini qaytarish, sotuvchiga pretenziya.',
        alt: "Aliment undirish to'g'risidagi da'vo arizasining qoralamasi: Davo yana 8 ta ma'lumot so'rayapti",
      },
      {
        label: 'Advokat',
        title: "Advokat topishga yordam beradi va kim reyestr bo'yicha tasdiqlanganini ko'rsatadi",
        text: "Ish murakkab bo'lsa, so'rov qoldirasiz — u shu sohada ishlaydigan advokatlarga boradi. Adliya vazirligining ochiq reyestri bo'yicha tasdiqlangan advokatlar ro'yxat boshida, «Reyestr bo'yicha tasdiqlangan» belgisi bilan turadi; belgisi yo'q advokat hali tekshirilmagan.",
        example: "So'rovingiz ismingizsiz, AI xulosa bilan bir yo'la 3 tagacha advokatga boradi; birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — hammasini qaytadan tushuntirib o'tirmaysiz.",
        alt: "Ilovadagi advokatlar ro'yxati, namuna ma'lumotlar bilan: tasdiqlangan advokatlarning kartasida «Reyestr bo'yicha tasdiqlangan» belgisi va advokatlik tuzilmasining nomi turadi",
      },
    ],
  },
  trust: {
    label: 'Ochiq aytamiz',
    statement: "Davo advokat o'rnini bosmaydi — u yo'l ko'rsatadi.",
    facts: [
      { title: "Manbasi ko'rinib turadi", text: "Qo'llanma va hisob-kitoblarda qonunning lex.uz'dagi matniga havola beriladi — ochib, o'zingiz tekshira olasiz." },
      { title: 'Shaxsiy raqamlar yashiriladi', text: "Yozgan matningizdagi pasport, JShShIR va karta raqamlari sun'iy intellektga yuborilishidan oldin yashiriladi." },
      { title: "Bu maslahat emas, ma'lumot", text: "Har bir javobga shunday yozib qo'yiladi: bu ma'lumot uchun, yuridik maslahat emas." },
    ],
  },
  lawyers: {
    label: 'Advokatlar uchun',
    title: "Fuqarolarning so'rovlari to'g'ridan-to'g'ri sizga keladi",
    points: [
      "Botda Telegram raqamingizni yuborasiz. U Adliya vazirligining ochiq reyestrida (e-advokat.uz) faol litsenziyali bitta advokatga tegishli bo'lsa, profilingiz shu zahoti tasdiqlanadi, «Reyestr bo'yicha tasdiqlangan» belgisini oladi va ro'yxat boshida turadi. Raqam bo'yicha sizni aniq topib bo'lmasa, to'liq ism-sharifingizni yozasiz va reyestrdagi yozuvni admin qo'lda tekshiradi.",
      "Har bir so'rov bir yo'la 3 tagacha advokatga, avval tasdiqlanganlarga boradi: uni kabinetingizda va botda ko'rasiz. So'rovni birinchi bo'lib qabul qilgan advokat mijoz bilan Davo ichida yozishadi; so'rovga mijozning Davo bilan suhbatidan AI xulosa ilova qilinadi.",
      "Qo'shilish bepul, bir oylik Davo PRO esa sovg'a qilinadi.",
    ],
    cta: "Ro'yxatga qo'shilish",
    alt: "Advokat kabineti, namuna ma'lumotlar bilan: fuqarolardan kelgan so'rovlar va «Qabul qilaman» tugmasi",
  },
  price: {
    label: 'Narxi',
    title: 'Asosiy imkoniyatlardan bepul foydalanasiz',
    caption: 'Bepul tarif va Davo PRO nimasi bilan farq qiladi',
    cols: { feature: 'Imkoniyat', free: 'Bepul', pro: 'Davo PRO' },
    rows: [
      { feature: 'Narxi', free: "0 so'm", pro: "30 kunga 29 000 so'm" },
      { feature: "Ilovadagi yozma savollar va qadam-baqadam qo'llanmalar", free: 'Bor', pro: 'Bor' },
      { feature: 'Kalkulyatorlar', free: 'Aliment, davlat boji, qarz foizi, aliment penyasi', pro: "Hammasi, ustiga ta'til kalkulyatori" },
      { feature: 'Ariza shablonlari', free: '5 ta shablon', pro: '5 ta shablon' },
      { feature: 'Jonli ovozli suhbat', free: '2 daqiqa, Telegram orqali kirsangiz yana 2 daqiqa', pro: '30 kunga 15 daqiqa' },
      { feature: 'Hujjatingizni tekshirish (shartnoma, sud yoki MIB xati)', free: "Qisqa xulosa va xavfli joylar ro'yxati", pro: "To'liq: har bir xavfning izohi, yetishmayotgan shartlar va nima qilish kerakligi" },
      { feature: 'Telegram botdagi savollar', free: 'Kuniga 5 ta yozma va 3 ta ovozli', pro: 'Kuniga 150 tagacha yozma va 30 tagacha ovozli' },
    ],
    note: "To'lov Telegram botda: ko'rsatilgan kartaga pul o'tkazasiz va chek rasmini yuborasiz, tekshirilgach obuna yoqiladi. Obuna o'zi uzaymaydi, kartangizdan avtomatik pul yechilmaydi. Xizmat sifatini saqlash uchun kunlik cheklovlar bor.",
    plans: {
      free: {
        name: 'Bepul',
        price: '0',
        per: "so'm",
        blurb: 'Huquqiy savolingizni tushunish va birinchi qadamni qo‘yish uchun',
        points: [
          "Yozma savollar va qadam-baqadam qo'llanmalar",
          'Aliment, davlat boji, qarz foizi va aliment penyasi kalkulyatorlari',
          '5 ta ariza shabloni',
          'Jonli ovozli suhbat: 2 daqiqa, Telegram orqali kirsangiz yana 2 daqiqa',
          "Hujjat tekshiruvi: qisqa xulosa va xavfli joylar ro'yxati",
          'Botda kuniga 5 ta yozma va 3 ta ovozli savol',
        ],
        cta: 'Bepul boshlash',
      },
      pro: {
        name: 'Davo PRO',
        price: '29 000',
        per: "so'm / 30 kun",
        blurb: 'Ish jiddiy bo‘lsa: ko‘proq ovoz, to‘liq tahlil va kengroq limitlar',
        points: [
          'Bepul tarifdagi hamma narsa',
          "Ta'til kalkulyatori",
          'Jonli ovozli suhbat: 30 kunga 15 daqiqa',
          "Hujjat tekshiruvi to'liq: har bir xavfning izohi, yetishmayotgan shartlar va nima qilish kerakligi",
          'Botda kuniga 150 tagacha yozma va 30 tagacha ovozli savol',
          "Obuna o'zi uzaymaydi: kartangizdan avtomatik pul yechilmaydi",
        ],
        cta: "PRO'ni botda olish",
        badge: "Ko'proq imkoniyat",
      },
      compare: 'Batafsil taqqoslash',
    },
  },
  faq: {
    label: 'Savollar',
    title: "Ko'p so'raladigan savollar",
    items: [
      {
        q: 'Davo bepulmi?',
        a: "Ha, asosiy imkoniyatlar bepul: yozma savollar, qadam-baqadam qo'llanmalar, aliment, davlat boji, qarz foizi va penya kalkulyatorlari, ariza shablonlari. Jonli ovozli suhbatning dastlabki 2 daqiqasi ham bepul. Davo PRO 30 kunga 29 000 so'm turadi va obuna o'zi uzaymaydi.",
      },
      {
        q: "Davo advokat o'rnini bosadimi?",
        a: "Yo'q. Davo huquqiy ma'lumot beradi va keyingi qadamni ko'rsatadi, lekin bu yuridik maslahat emas. Ish murakkab bo'lsa yoki sudgacha borsa, advokatga murojaat qiling — Davo uni topishga yordam beradi.",
      },
      {
        q: 'Davo qaysi tillarda ishlaydi?',
        a: "O'zbek, rus va ingliz tillarida. Gapirsangiz ham, yozsangiz ham tushunadi. Arizalar esa faqat o'zbek tilida — davlat tilida tayyorlanadi.",
      },
      {
        q: "Ma'lumotlarim xavfsizmi?",
        a: "Saytdagi savollaringiz matni saqlanmaydi (advokatga qoldirgan so'rovingizdan tashqari), botdagi suhbat esa bir sutkadan keyin o'chiriladi. Javob tayyorlash uchun savolingiz sun'iy intellekt xizmatlariga yuboriladi; matndagi pasport, JShShIR va karta raqamlari undan oldin yashiriladi. Ovoz va rasmda buni qilib bo'lmaydi, shuning uchun bunday raqamlarni aytmang, rasmda esa ustini yopib yuboring. Shu tanishtiruv sahifasiga tashriflar Yandex Metrika va Google Analytics yordamida sanaladi; ilovaning o'zida bu hisoblagichlar yo'q.",
      },
      {
        q: 'Qanday boshlayman?',
        a: "Telegram'da @mydavo_bot ni ochib, «Start» tugmasini bosing yoki shu saytning o'zida brauzerda sinab ko'ring. Ro'yxatdan o'tish shart emas: nima bo'lganini ayting yoki yozing.",
      },
      {
        q: 'Advokatlar qanday tekshiriladi?',
        a: "Ro'yxatga qo'shilayotgan advokat botga o'z Telegram raqamini yuboradi. Bu raqam Adliya vazirligining ochiq reyestrida (e-advokat.uz) faol litsenziyali bitta advokatga tegishli bo'lsa, profil shu zahoti tasdiqlanadi va ism reyestrdan olinadi. Raqam bo'yicha advokatni aniq topib bo'lmasa, u to'liq ism-sharifini yozadi va reyestrdan topilgan yozuvni admin qo'lda tekshiradi. Tasdiqlangan profilda «Reyestr bo'yicha tasdiqlangan» belgisi turadi va u ro'yxat boshida ko'rinadi. Tekshiruv joriy etilishidan oldin qo'shilgan va hali tasdiqlanmagan advokatlar ro'yxatda belgisiz turadi — kelishishdan oldin ulardan advokatlik guvohnomasini so'rang. Advokatlar mustaqil ishlaydi: Davo ularning xizmati uchun javob bermaydi.",
      },
    ],
  },
  closing: { title: 'Muammoni ichingizda olib yurmang — Davoga ayting.', primary: "Telegram'da ochish", secondary: "Brauzerda sinab ko'rish" },
  footer: { navLabel: 'Havolalar', terms: 'Foydalanish shartlari', bot: 'Telegram bot', lawyers: 'Advokatlar uchun', rights: '© 2026 Davo', tagline: 'Huquqiy muammoga davo', disclaimer: "Davo ma'lumot beradi. Bu yuridik maslahat emas." },
};

const ru: LandingContent = {
  meta: {
    title: 'Davo — юридическая помощь онлайн, калькулятор алиментов',
    description: 'Расскажите о проблеме голосом или текстом. Davo объяснит со ссылкой на закон, посчитает алименты, подготовит заявление по образцу и поможет найти адвоката.',
    ogAlt: 'Davo — голосовой правовой помощник: главный экран приложения на телефоне',
    locale: 'ru_RU',
  },
  header: {
    skip: 'Перейти к содержанию',
    home: 'Davo — главная страница',
    navLabel: 'Разделы страницы',
    nav: { tour: 'Возможности', lawyers: 'Адвокатам', price: 'Цена', faq: 'Вопросы' },
    langLabel: 'Язык',
    cta: 'Открыть в Telegram',
  },
  hero: {
    label: 'Голосовой правовой помощник',
    h1: 'Расскажите о проблеме —',
    h1Accent: 'Davo подскажет, что делать',
    lead: 'Говорите или пишите на узбекском, русском или английском. Davo объяснит со ссылкой на закон, посчитает, подготовит заявление и поможет найти адвоката.',
    primary: 'Открыть в Telegram',
    secondary: 'Попробовать в браузере',
    caption: 'Начать можно бесплатно. Регистрация не нужна.',
    alt: 'Главный экран приложения Davo: надпись «Muammoingizni ayting» («Расскажите о проблеме») и кнопка микрофона',
    chipCalc: 'Алименты · 2 детей',
    chipCalcValue: '2 000 000 сум / мес',
    chipLawyer: 'Адвокат проверен по реестру Минюста',
  },
  tour: {
    label: 'Что умеет Davo',
    title: 'За один разговор — от вопроса до готового заявления',
    chapters: [
      {
        label: 'Вопрос и ответ',
        title: 'Отвечает на вопрос со ссылкой на закон',
        text: 'Расскажите своими словами или напишите. Davo по шагам объяснит, что делать, куда обращаться и какие документы нужны, и даст ссылку на текст закона на lex.uz.',
        example: '«Работодатель уволил меня без предупреждения. Что мне теперь делать?»',
        alt: 'Инструкция Davo на узбекском языке «Что делать при незаконном увольнении»: краткое объяснение и первый шаг',
      },
      {
        label: 'Расчёт',
        title: 'Считает алименты, госпошлину и проценты по просроченному долгу',
        text: 'Достаточно назвать цифры. Считает не нейросеть, а формула, составленная по закону, — и видно, на какую статью она опирается.',
        example: 'Доход 6 000 000 сум в месяц, двое детей — алименты примерно 2 000 000 сум в месяц.',
        alt: 'Калькулятор алиментов: при доходе 6 000 000 сум и двух детях — примерно 2 000 000 сум в месяц',
      },
      {
        label: 'Заявление',
        title: 'Готовит заявление и присылает файл Word в ваш Telegram',
        text: 'Нужные данные Davo спросит сам по ходу разговора и впишет в документ. Готовый файл вы открываете в Word, проверяете, при необходимости правите и подписываете. Заявления составляются на узбекском — государственном — языке.',
        example: 'Шаблоны: взыскание алиментов, взыскание долга, требование о выплате зарплаты, возврат залога за аренду, претензия продавцу.',
        alt: 'Черновик искового заявления о взыскании алиментов: Davo просит заполнить ещё 8 пунктов',
      },
      {
        label: 'Адвокат',
        title: 'Помогает найти адвоката и показывает, кто проверен по реестру Минюста',
        text: 'Если дело сложное, оставьте запрос — он уйдёт адвокатам, которые ведут такие дела. Адвокаты, подтверждённые по открытому реестру Министерства юстиции, стоят в списке первыми и с отметкой «Проверен по реестру Минюста»; адвокат без отметки ещё не проверен.',
        example: 'Запрос с ИИ-резюме уходит без вашего имени, не более чем 3 адвокатам за раз; с тем, кто первым примет, вы переписываетесь прямо в Davo — без повторных объяснений.',
        alt: "Список адвокатов в приложении, пример с демонстрационными данными: в карточках проверенных адвокатов — отметка «Reyestr bo'yicha tasdiqlangan» («Проверен по реестру Минюста») и название адвокатского формирования",
      },
    ],
  },
  trust: {
    label: 'Говорим прямо',
    statement: 'Davo не заменяет адвоката — он показывает дорогу.',
    facts: [
      { title: 'Источник на виду', text: 'В инструкциях и расчётах есть ссылка на текст закона на lex.uz — его можно открыть и проверить самому.' },
      { title: 'Личные номера скрываются', text: 'Номера паспорта, ПИНФЛ и банковской карты в вашем тексте скрываются до того, как вопрос уйдёт в сервис искусственного интеллекта.' },
      { title: 'Это информация, а не консультация', text: 'К каждому ответу так и приписано: это справочная информация, а не юридическая консультация.' },
    ],
  },
  lawyers: {
    label: 'Адвокатам',
    title: 'Запросы граждан приходят прямо к вам',
    points: [
      'В боте вы отправляете свой номер Telegram. Если в открытом реестре Министерства юстиции (e-advokat.uz) он принадлежит одному адвокату с действующей лицензией, профиль подтверждается сразу, получает отметку «Проверен по реестру Минюста» и встаёт в начало списка. Если однозначно найти вас по номеру не удалось, вы пишете свои ФИО, и запись из реестра вручную проверяет администратор.',
      'Каждый запрос уходит не более чем 3 адвокатам за раз, сначала проверенным: вы видите его в своём кабинете и в боте. Адвокат, который первым принял запрос, переписывается с клиентом в чате Davo; к запросу приложено ИИ-резюме разговора клиента с Davo.',
      'Присоединиться можно бесплатно, а месяц Davo PRO — в подарок.',
    ],
    cta: 'Присоединиться к списку',
    alt: 'Кабинет адвоката, пример с демонстрационными данными: запросы граждан и кнопка «Qabul qilaman» («Принимаю»)',
  },
  price: {
    label: 'Цена',
    title: 'Основными возможностями можно пользоваться бесплатно',
    caption: 'Чем отличаются бесплатный тариф и Davo PRO',
    cols: { feature: 'Возможность', free: 'Бесплатно', pro: 'Davo PRO' },
    rows: [
      { feature: 'Цена', free: '0 сум', pro: '29 000 сум за 30 дней' },
      { feature: 'Письменные вопросы и пошаговые инструкции в приложении', free: 'Есть', pro: 'Есть' },
      { feature: 'Калькуляторы', free: 'Алименты, госпошлина, проценты по долгу, пеня по алиментам', pro: 'Все, плюс калькулятор отпускных' },
      { feature: 'Шаблоны заявлений', free: '5 шаблонов', pro: '5 шаблонов' },
      { feature: 'Живой голосовой разговор', free: '2 минуты, после входа через Telegram — ещё 2 минуты', pro: '15 минут на 30 дней' },
      { feature: 'Проверка вашего документа (договор, письмо суда или БПИ)', free: 'Краткий вывод и список опасных мест', pro: 'Полностью: объяснение каждого риска, недостающие условия и что делать' },
      { feature: 'Вопросы в Telegram-боте', free: '5 письменных и 3 голосовых в день', pro: 'До 150 письменных и до 30 голосовых в день' },
    ],
    note: 'Оплата — в Telegram-боте: вы переводите деньги на указанную там карту и отправляете фото чека, после проверки подписка включается. Сама она не продлевается, и деньги с карты автоматически не списываются. Чтобы сервис работал стабильно, действуют дневные ограничения.',
    plans: {
      free: {
        name: 'Бесплатно',
        price: '0',
        per: 'сум',
        blurb: 'Чтобы разобраться в правовом вопросе и сделать первый шаг',
        points: [
          'Письменные вопросы и пошаговые инструкции',
          'Калькуляторы алиментов, госпошлины, процентов по долгу и пени по алиментам',
          '5 шаблонов заявлений',
          'Живой голосовой разговор: 2 минуты, после входа через Telegram — ещё 2 минуты',
          'Проверка документа: краткий вывод и список опасных мест',
          'В боте 5 письменных и 3 голосовых вопроса в день',
        ],
        cta: 'Начать бесплатно',
      },
      pro: {
        name: 'Davo PRO',
        price: '29 000',
        per: 'сум / 30 дней',
        blurb: 'Когда дело серьёзное: больше голоса, полный разбор и выше лимиты',
        points: [
          'Всё, что есть в бесплатном тарифе',
          'Калькулятор отпускных',
          'Живой голосовой разговор: 15 минут на 30 дней',
          'Полная проверка документа: объяснение каждого риска, недостающие условия и что делать',
          'В боте до 150 письменных и до 30 голосовых вопросов в день',
          'Подписка не продлевается сама: деньги с карты автоматически не списываются',
        ],
        cta: 'Оформить PRO в боте',
        badge: 'Больше возможностей',
      },
      compare: 'Подробное сравнение',
    },
  },
  faq: {
    label: 'Вопросы',
    title: 'Частые вопросы',
    items: [
      {
        q: 'Davo бесплатный?',
        a: 'Да, основное бесплатно: письменные вопросы, пошаговые инструкции, калькуляторы алиментов, госпошлины, процентов по долгу и пени, шаблоны заявлений. Первые 2 минуты живого голосового разговора тоже бесплатны. Davo PRO стоит 29 000 сум за 30 дней, и подписка сама не продлевается.',
      },
      {
        q: 'Заменяет ли Davo адвоката?',
        a: 'Нет. Davo даёт правовую информацию и подсказывает следующий шаг, но это не юридическая консультация. Если дело сложное или доходит до суда, обратитесь к адвокату — Davo поможет его найти.',
      },
      {
        q: 'На каких языках работает Davo?',
        a: 'На узбекском, русском и английском. Можно говорить, можно писать. Заявления составляются только на узбекском — государственном — языке.',
      },
      {
        q: 'Мои данные в безопасности?',
        a: 'Текст ваших вопросов на сайте не сохраняется (кроме запроса адвокату), а переписка в боте удаляется через сутки. Чтобы подготовить ответ, вопрос передаётся сервисам искусственного интеллекта; номера паспорта, ПИНФЛ и карты в тексте перед этим скрываются. В голосе и на фото скрыть их нельзя, поэтому не называйте такие номера вслух, а на снимке закройте их. Посещения этой страницы считают Яндекс Метрика и Google Analytics; в самом приложении этих счётчиков нет.',
      },
      {
        q: 'Как начать?',
        a: 'Откройте в Telegram бота @mydavo_bot и нажмите «Start» — или попробуйте прямо здесь, в браузере. Регистрация не нужна: просто расскажите или напишите, что случилось.',
      },
      {
        q: 'Как проверяют адвокатов?',
        a: 'Адвокат, который присоединяется к списку, отправляет боту свой номер Telegram. Если в открытом реестре Министерства юстиции (e-advokat.uz) этот номер принадлежит одному адвокату с действующей лицензией, профиль подтверждается сразу, а имя берётся из реестра. Если однозначно найти адвоката по номеру не удалось, он пишет свои ФИО, и найденную в реестре запись вручную проверяет администратор. У подтверждённого профиля стоит отметка «Проверен по реестру Минюста», и в списке он идёт первым. Адвокаты, которые добавились до введения проверки и ещё не подтверждены, остаются в списке без отметки — прежде чем договариваться, попросите их показать адвокатское удостоверение. Адвокаты работают самостоятельно: Davo не отвечает за их услуги.',
      },
    ],
  },
  closing: { title: 'Не держите проблему в себе — расскажите Davo.', primary: 'Открыть в Telegram', secondary: 'Попробовать в браузере' },
  footer: { navLabel: 'Ссылки', terms: 'Условия использования', bot: 'Telegram-бот', lawyers: 'Адвокатам', rights: '© 2026 Davo', tagline: "Название — игра узбекских слов: «da'vo» — иск, «davo» — исцеление", disclaimer: 'Davo даёт справочную информацию. Это не юридическая консультация.' },
};

const en: LandingContent = {
  meta: {
    title: 'Davo — legal help in Uzbekistan, by voice or text',
    description: 'Tell Davo your legal problem by voice or text. It explains the law, calculates alimony and state duty, drafts your application and helps you find a lawyer.',
    ogAlt: 'Davo, a voice-first legal assistant: the home screen of the app on a phone',
    locale: 'en_US',
  },
  header: {
    skip: 'Skip to content',
    home: 'Davo — home page',
    navLabel: 'Page sections',
    nav: { tour: 'What it does', lawyers: 'For lawyers', price: 'Pricing', faq: 'Questions' },
    langLabel: 'Language',
    cta: 'Open in Telegram',
  },
  hero: {
    label: 'Voice-first legal assistant',
    h1: 'Tell Davo your problem —',
    h1Accent: 'it shows you the way',
    lead: 'Speak or type in Uzbek, Russian or English. Davo explains the law, does the maths, drafts applications and helps find a lawyer.',
    primary: 'Open in Telegram',
    secondary: 'Try it in the browser',
    caption: 'It is free to start. No registration needed.',
    alt: 'The Davo home screen: the words “Muammoingizni ayting” (“Tell us your problem”) and a microphone button',
    chipCalc: 'Alimony · 2 children',
    chipCalcValue: '2,000,000 UZS / month',
    chipLawyer: 'Lawyer verified in the Ministry of Justice registry',
  },
  tour: {
    label: 'What Davo does',
    title: 'One conversation takes you from a question to a finished application',
    chapters: [
      {
        label: 'Answers',
        title: 'It answers your question and points to the law',
        text: 'Say it or type it in your own words. Davo explains step by step what to do, where to go and which documents you need, and links to the text of the law on lex.uz.',
        example: '“My employer dismissed me without notice. What can I do now?”',
        alt: 'A Davo guide in Uzbek, “What to do if you are dismissed unlawfully”: a short explanation and the first step',
      },
      {
        label: 'Calculations',
        title: 'It calculates alimony, state duty and interest on a late debt',
        text: 'Just give it the numbers. The sums are done by a formula written from the law, not by the AI, and you can see which article it relies on.',
        example: 'A monthly income of 6,000,000 UZS and two children — alimony of about 2,000,000 UZS a month.',
        alt: 'The alimony calculator: about 2,000,000 UZS a month for an income of 6,000,000 UZS and two children',
      },
      {
        label: 'Documents',
        title: 'It drafts your application and sends the Word file to your Telegram',
        text: 'Davo asks for the details it needs as you talk and fills them in. You open the finished file in Word, check it, correct it if needed and sign. Applications are drafted in Uzbek, the state language.',
        example: 'Templates: alimony claim, debt recovery claim, demand for unpaid wages, return of a rental deposit, complaint to a seller.',
        alt: 'A draft statement of claim for alimony: Davo is asking for 8 more details',
      },
      {
        label: 'Lawyers',
        title: 'It helps you find a lawyer and shows who is verified in the official registry',
        text: 'If the case is complex, leave a request and it goes to lawyers who work in that area. Lawyers verified in the open registry of the Ministry of Justice are listed first and carry the mark “Verified in the Ministry of Justice registry”; a lawyer without the mark has not been checked yet.',
        example: 'Your request goes out without your name, with an AI summary, to no more than 3 lawyers at a time; you chat with the first one to accept right inside Davo — no need to explain everything again.',
        alt: "The list of lawyers in the app, shown with sample data: verified profiles carry the mark “Reyestr bo'yicha tasdiqlangan” (“Verified in the Ministry of Justice registry”) and the name of the law office",
      },
    ],
  },
  trust: {
    label: 'Plainly put',
    statement: 'Davo does not replace a lawyer — it shows you the way.',
    facts: [
      { title: 'You can see the source', text: 'Guides and calculations link to the text of the law on lex.uz, so you can open it and check for yourself.' },
      { title: 'Personal numbers are hidden', text: 'Passport, personal ID (PINFL) and bank card numbers in your text are hidden before your question is sent to the AI service.' },
      { title: 'Information, not advice', text: 'Every answer comes with the same note: this is information, not legal advice.' },
    ],
  },
  lawyers: {
    label: 'For lawyers',
    title: 'Client requests come straight to you',
    points: [
      'You send your own Telegram number in the bot. If it belongs to one advocate with an active licence in the open registry of the Ministry of Justice (e-advokat.uz), your profile is verified at once, gets the mark “Verified in the Ministry of Justice registry” and is listed first. If you cannot be found by the number with certainty, you type your full name and an admin checks the registry record by hand.',
      'Each request goes to no more than 3 lawyers at a time, verified ones first: you see it in your Cabinet, the lawyer’s dashboard in the app, and in the bot. The first lawyer to accept it chats with the client inside Davo, with an AI summary of the client’s conversation attached.',
      'Joining is free and includes one month of Davo PRO.',
    ],
    cta: 'Join the list',
    alt: 'The lawyer’s Cabinet (dashboard) in the app, shown with sample data: client requests and the “Qabul qilaman” (“Accept”) button',
  },
  price: {
    label: 'Pricing',
    title: 'The essentials are free to use',
    caption: 'How the free plan and Davo PRO differ',
    cols: { feature: 'Feature', free: 'Free', pro: 'Davo PRO' },
    rows: [
      { feature: 'Price', free: '0 UZS', pro: '29,000 UZS for 30 days' },
      { feature: 'Written questions and step-by-step guides in the app', free: 'Included', pro: 'Included' },
      { feature: 'Calculators', free: 'Alimony, state duty, interest on a debt, penalty on alimony arrears', pro: 'All of them, plus the vacation calculator' },
      { feature: 'Application templates', free: '5 templates', pro: '5 templates' },
      { feature: 'Live voice conversation', free: '2 minutes, plus 2 more after you sign in with Telegram', pro: '15 minutes per 30 days' },
      { feature: 'A check of your own document (a contract, a court or enforcement letter)', free: 'A short summary and the list of risky points', pro: 'Full: every risk explained, the missing terms and what to do' },
      { feature: 'Questions in the Telegram bot', free: '5 written and 3 voice a day', pro: 'Up to 150 written and 30 voice a day' },
    ],
    note: 'You pay in the Telegram bot: transfer the amount to the card shown there and send a photo of the receipt; once it is checked, the subscription is switched on. It does not renew by itself and nothing is charged to your card automatically. Daily limits apply to keep the service stable.',
    plans: {
      free: {
        name: 'Free',
        price: '0',
        per: 'UZS',
        blurb: 'To understand your legal question and take the first step',
        points: [
          'Written questions and step-by-step guides',
          'Alimony, state duty, debt interest and alimony penalty calculators',
          '5 application templates',
          'Live voice conversation: 2 minutes, plus 2 more after signing in with Telegram',
          'Document check: a short summary and a list of risky clauses',
          '5 written and 3 voice questions a day in the bot',
        ],
        cta: 'Start for free',
      },
      pro: {
        name: 'Davo PRO',
        price: '29,000',
        per: 'UZS / 30 days',
        blurb: 'When the case is serious: more voice time, a full review and higher limits',
        points: [
          'Everything in the free plan',
          'Vacation pay calculator',
          'Live voice conversation: 15 minutes for 30 days',
          'Full document check: every risk explained, missing terms and what to do next',
          'Up to 150 written and 30 voice questions a day in the bot',
          'No auto-renewal: nothing is charged to your card automatically',
        ],
        cta: 'Get PRO in the bot',
        badge: 'More features',
      },
      compare: 'Detailed comparison',
    },
  },
  faq: {
    label: 'Questions',
    title: 'Common questions',
    items: [
      {
        q: 'Is Davo free?',
        a: 'Yes, the essentials are free: written questions, step-by-step guides, the calculators for alimony, state duty, interest on a debt and penalties, and the application templates. The first 2 minutes of live voice are free too. Davo PRO costs 29,000 UZS for 30 days and does not renew by itself.',
      },
      {
        q: 'Does Davo replace a lawyer?',
        a: 'No. Davo gives legal information and shows you the next step, but it is not legal advice. If the case is complex or is heading to court, talk to a lawyer — Davo helps you find one.',
      },
      {
        q: 'Which languages does Davo work in?',
        a: 'Uzbek, Russian and English. You can speak or type. Applications are drafted only in Uzbek, the state language.',
      },
      {
        q: 'Is my data safe?',
        a: 'The text of your questions on the website is not stored (except a request you leave for a lawyer), and the bot conversation is deleted after 24 hours. To prepare an answer, your question is sent to AI services; passport, PINFL and card numbers in the text are hidden first. That cannot be done for voice or photos, so do not say such numbers aloud and cover them in pictures. Visits to this page are counted with Yandex Metrika and Google Analytics; the app itself has no such counters.',
      },
      {
        q: 'How do I start?',
        a: 'Open @mydavo_bot in Telegram and press “Start”, or try it right here in the browser. No registration is needed: just say or type what happened.',
      },
      {
        q: 'How are lawyers checked?',
        a: 'A lawyer who joins the list sends the bot their own Telegram number. If that number belongs to one advocate with an active licence in the open registry of the Ministry of Justice (e-advokat.uz), the profile is verified at once and the name is taken from the registry. If the lawyer cannot be found by the number with certainty, they type their full name and an admin checks the record found in the registry by hand. A verified profile carries the mark “Verified in the Ministry of Justice registry” and is listed first. Lawyers who joined before the check was introduced and are not verified yet stay in the list without the mark, so ask them to show their advocate’s certificate before you agree on anything. Lawyers work independently: Davo is not responsible for their services.',
      },
    ],
  },
  closing: { title: 'Don’t carry the problem alone — tell Davo.', primary: 'Open in Telegram', secondary: 'Try it in the browser' },
  footer: { navLabel: 'Links', terms: 'Terms of use', bot: 'Telegram bot', lawyers: 'For lawyers', rights: '© 2026 Davo', tagline: "The name plays on two Uzbek words: da'vo, a claim, and davo, a cure", disclaimer: 'Davo gives information. It is not legal advice.' },
};

export const LANDING: Record<Lang, LandingContent> = { uz, ru, en };
