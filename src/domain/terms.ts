// Foydalanish shartlari va maxfiylik matni (manba til — o'zbek; rus va ingliz tarjimasi lug'atda).
// Matn mahsulot haqiqatda nima qilishiga mos yozilgan — limit yoki saqlash tartibi o'zgarsa, shu fayl ham yangilanishi kerak.
export const TERMS_UPDATED = '22.12.2026';

export const TERMS_TEXT = {
  back: 'Davoga qaytish',
  title: 'Foydalanish shartlari va maxfiylik',
  intro: 'Davodan foydalanish orqali shu shartlarga rozilik bildirasiz.',
  updated: 'Yangilangan',
  // Faqat tarjimada ko'rinadi: asl matn o'zbekcha
  translated: "Bu tarjima qulaylik uchun berilgan. Farq bo'lsa, o'zbek tilidagi matn asos bo'ladi.",
  contact: 'Aloqa',
  contactText: "Savol, shikoyat, to'lovni qaytarish yoki ma'lumotni o'chirish so'rovi uchun botga shunday yozing: /murojaat va so'rovingiz matni. Oddiy xabarlarga sun'iy intellekt javob beradi, /murojaat esa adminga boradi.",
};

export const TERMS_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: '1. Davo nima',
    items: [
      "Davo — sun'iy intellektga asoslangan huquqiy yordamchi. U savolingizni tushunadi, hisob-kitob qiladi, ariza qoralamasini tayyorlaydi, hujjatni tahlil qiladi va qadam-baqadam yo'l ko'rsatadi.",
      "Davo bergan javoblar ma'lumot uchun. Bu yuridik maslahat emas va advokat yordamining o'rnini bosmaydi.",
      "Davo davlat organi emas va ular nomidan ish yuritmaydi. Rasmiy xizmatlarga (my.gov.uz, my.sud.uz va boshqalar) faqat havola beradi.",
    ],
  },
  {
    title: "2. Sun'iy intellekt xato qilishi mumkin",
    items: [
      "Javob, hisob yoki tahlil noto'g'ri yoki eskirgan bo'lishi mumkin. Qonunlar o'zgarib turadi.",
      "Muhim qadamdan oldin (hujjatni imzolash, sudga topshirish, pul to'lash) ko'rsatilgan manbani oching yoki advokat bilan tekshiring.",
      "Kalkulyator natijalari taxminiy. Yakuniy summani sud, ish beruvchi yoki vakolatli organ belgilaydi.",
      "Ariza qoralamasi siz kiritgan ma'lumot asosida tuziladi. Uning to'g'riligi uchun o'zingiz javobgarsiz: topshirishdan oldin o'qib chiqing.",
    ],
  },
  {
    title: '3. Sizdan nima kutiladi',
    items: [
      "Davodan qonuniy maqsadda foydalaning.",
      "Boshqa odamlarning shaxsiy ma'lumotlarini zaruratsiz kiritmang.",
      "Xizmatni buzishga, cheklovlarni aylanib o'tishga yoki avtomatik so'rovlar bilan yuklashga urinmang. Bunday holatda kirish cheklanishi mumkin.",
    ],
  },
  {
    title: '4. Bepul foydalanish va obuna',
    items: [
      "Bepul: aliment, davlat boji, qarz foizi va penya kalkulyatorlari, ariza shablonlari, yozma savollar, qo'llanmalar, 1 daqiqa jonli ovozli suhbat, hujjat tahlilining qisqa ko'rinishi. Botda kuniga 5 ta yozma va 3 ta ovozli savol.",
      "Davo PRO: 30 kun uchun 29 000 so'm. 15 daqiqa jonli ovozli suhbat, hujjat tahlilining to'liq ko'rinishi, ta'til kalkulyatori, botda kengaytirilgan kunlik limitlar. Davodan oldin foydalanmagan 3 ta do'stingiz taklif havolangiz orqali botni ishga tushirsa, bir marta 50% chegirma beriladi.",
      "Advokatlar ro'yxatiga qo'shilgan advokatga 1 oylik Davo PRO bepul beriladi.",
      // Tekshiruv tartibi: src/server/registry.ts va src/server/lawyers.ts (verifyByPhone, verifyByName)
      "Ro'yxatga qo'shilayotgan advokat Adliya vazirligining ochiq reyestri (e-advokat.uz) bo'yicha tekshiriladi: Telegram'dagi telefon raqami reyestrdagi raqam bilan solishtiriladi, ism va litsenziya holati reyestrdan olinadi. «Reyestr bo'yicha tasdiqlangan» belgisi advokat shu tekshiruvdan o'tganini bildiradi va tekshiruv paytidagi holatni ko'rsatadi.",
      "Belgisi yo'q advokatlar ro'yxatga tekshiruv joriy etilishidan oldin qo'shilgan va hali tekshirilmagan: kelishishdan oldin ulardan advokatlik guvohnomasini so'rang. Ro'yxatdagi advokatlar mustaqil: Davo ularning xizmati uchun javob bermaydi va ular nomidan kafolat bermaydi.",
      "To'lov Telegram botda ko'rsatilgan kartaga o'tkaziladi, chek botga yuboriladi. Obuna chek tekshirilgandan keyin yoqiladi.",
      "Obuna o'zi uzaymaydi va kartangizdan avtomatik pul yechilmaydi.",
      "To'lovni qaytarish bo'yicha botga /murojaat buyrug'i bilan yozing: har bir murojaat alohida ko'rib chiqiladi.",
      "Xizmat sifatini saqlash uchun kunlik cheklovlar bor. Narx va limitlar o'zgarishi mumkin; to'langan davr shartlari o'zgarmaydi.",
    ],
  },
  {
    title: "5. Qanday ma'lumot saqlanadi",
    items: [
      "Telegram orqali kirsangiz: Telegram ID, ism va username, tanlagan toifangiz (fuqaro, advokat, tadbirkor), obuna holati, interfeys tili.",
      "To'lovlaringiz tarixi (summa, sana, chek), taklif havolangiz orqali kimlar qo'shilgani, advokat so'rovlaringiz va foydalanish hisoblagichlari (masalan, jonli suhbat daqiqalari).",
      "Advokatlar ro'yxatiga qo'shilsangiz: ismingiz, username'ingiz, yo'nalishingiz va hududingiz ilovada hammaga ko'rinadi. Reyestr bo'yicha tasdiqlangan advokatda ism reyestrdagidek ko'rsatiladi, advokatlik tuzilmasi ham ko'rinadi.",
      // Muddatlar src/server/lawyer-verify.ts da: F.I.Sh. kutish — NAME_WAIT_MS (15 daqiqa), yuborilmagan ariza — DRAFT_PHONE_MS (7 kun), tozalash — sweepStalePhones
      "Advokat yuborgan telefon raqami faqat reyestrdagi raqam bilan solishtirish uchun ishlatiladi va tekshiruv tugamaguncha saqlanadi: natija chiqqach o'chiriladi, chala qolgan tekshiruvniki — kutish muddati (15 daqiqa) tugagach, navbatdagi tozalashda. Raqam bilan tasdiqlab bo'lmasa, u admin arizani ko'rib chiqquncha saqlanadi; ariza yuborilmay qolsa — 7 kundan keyin o'chiriladi. Profilda ko'rsatiladigan reyestr ma'lumotlari (F.I.Sh., litsenziya turi va sanasi, advokatlik tuzilmasi) reyestrning hammaga ochiq ma'lumotidir.",
      "Anonim statistika: tashriflar va qaysi vosita ochilgani. Bunda savol matni yozilmaydi.",
      "Saytdagi savollaringiz matni saqlanmaydi. Telegram botdagi suhbat javob berish uchun vaqtincha saqlanadi va bir sutkadan keyin o'chiriladi.",
      "Advokatga so'rov qoldirsangiz, so'rov matni saqlanadi; undagi hujjat raqamlari, telefon raqamlari va username'lar saqlashdan oldin yashiriladi.",
      "Advokat bilan Davo ichidagi yozishmangiz saqlanadi: ilovada uni faqat siz va shu advokat ochadi. Pasport, JShShIR va karta raqamlari saqlashdan oldin yashiriladi, telefon raqami esa yashirilmaydi.",
      // Hudud: src/region.ts (ilova) va src/server/bot-lead-region.ts (bot) — hisobdagi `region` maydoni; so'rov bilan advokatga boradi (leads.ts)
      "Hududingizni tanlasangiz, u hisobingizda saqlanadi va advokatlarni tanlashda ishlatiladi; so'rovingizni olgan advokatlar uni so'rov bilan birga ko'radi.",
      "Yuklangan hujjatlar va ovoz yozuvlari Davo serverida saqlanmaydi.",
      "To'lov cheki rasmi tekshirish uchun Davo adminlariga yuboriladi.",
    ],
  },
  {
    title: "6. Ma'lumot kimga uzatiladi",
    items: [
      "Javob tayyorlash uchun savolingiz, ovozingiz va yuklagan hujjatingiz sun'iy intellekt xizmatlariga yuboriladi: Google Gemini (matn, tahlil, jonli suhbat) va ElevenLabs (nutqni tanish va ovozli javob).",
      "Matnda uchragan pasport, JShShIR va karta raqamlari yuborishdan oldin yashiriladi. Ovoz va rasmda buni qilib bo'lmaydi: bunday ma'lumotni aytmang, hujjatdagi raqamlarning ustini yopib yuboring.",
      // 3 — src/server/leads.ts dagi LEAD_BATCH: so'rov bir martada shuncha advokatga boradi (tests/cabinet.test.ts solishtiradi)
      "Advokatga so'rovingiz matni ismingizsiz ro'yxatdagi 3 tagacha advokatga yuboriladi; hech kim javob bermasa, boshqa advokatlarga ham yuborilishi mumkin.",
      "Advokatga so'rov yuborsangiz yoki yozsangiz, Davo bilan oxirgi suhbatingizdan tayyorlangan qisqa AI xulosa ham unga boradi. Hujjat raqamlari, telefon va username'lar xulosadan yashiriladi; xulosada xato bo'lishi mumkin.",
      "Ismingiz, Telegram username'ingiz va Telegram ID'ingiz faqat so'rovni qabul qilgan advokatga va Davo adminlariga ko'rinadi.",
      // registry.ts reyestrning ochiq qidiruviga raqamni (topilmasa — yozilgan ismni) so'rov sifatida yuboradi
      "Ro'yxatga qo'shilayotgan advokatning telefon raqami (reyestrda topilmasa — u yozgan ism) tekshirish uchun Adliya vazirligi reyestrining ochiq qidiruviga yuboriladi.",
      "Ma'lumotlaringiz reklama uchun sotilmaydi. Shu bo'limda aytilgan hollardan (sun'iy intellekt xizmatlari, advokatga so'rov va advokatni reyestrda tekshirish) tashqari uchinchi shaxslarga berilmaydi; qonunda ko'rsatilgan hollar bundan mustasno.",
      // Hisoblagichlar faqat tanishtiruv sahifasining o'z skriptida ulanadi va ilova bo'lagiga kirmaydi (tests/landing-client.test.ts tekshiradi).
      // Yuqoridagi gapdan keyin turadi va «yana bir holat» deb boshlanadi: o'sha gapdagi ro'yxatga to'rtinchi holat bo'lib qo'shiladi
      "Yana bir holat — tashrif statistikasi: saytning brauzerda ochiladigan tanishtiruv sahifasida u Yandex Metrika va Google Analytics yordamida yig'iladi (bu xizmatlar cookie qo'yadi va IP-manzil, qurilma hamda sahifadagi bosishlar haqidagi ma'lumotni oladi). Ilovaning o'zida — Telegram Mini App va /app manzilida — bu hisoblagichlar yuklanmaydi.",
    ],
  },
  {
    title: '7. Huquqlaringiz',
    items: [
      "Hisobingiz va unga bog'liq ma'lumotlarni o'chirishni so'rashingiz mumkin: botga /murojaat buyrug'i bilan yozing.",
      "Saytdan chiqish uchun Profil → «Hisobdan chiqish».",
    ],
  },
  {
    title: '8. Javobgarlik',
    items: [
      "Davo javoblariga tayanib qabul qilingan qarorlar uchun javobgarlik foydalanuvchida qoladi.",
      "Xizmat «boricha» taqdim etiladi: uzilishlar va xatolar bo'lishi mumkin.",
    ],
  },
];
