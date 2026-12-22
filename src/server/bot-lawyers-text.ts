// Botdagi advokat oqimining matnlari (uz, ru, en). Oqimning o'zi — ./bot-lawyers.ts: fayl 500 qatordan oshmasin.
import type { Lang } from '../domain/lang.js';

export interface LawyerTexts {
  needUsername: string;
  area: string;
  region: string;
  sent: string;
  again: string;
  listed: string;
  pending: string;
  wait: string;
  approved: (gift: boolean) => string;
  waiting: (n: number) => string;
  rejected: string;
  delisted: (giftEnded: boolean) => string;
  cabinetButton: string;
  cabinet: string;
  cabinetPending: string;
  cabinetJoin: string;
  verify: string;
  verifyButton: string;
  ownNumber: string;
  verified: (name: string) => string;
  found: (fullName: string, firm: string | null) => string;
  /** Avvaldan tasdiqlangan advokat raqamini qayta yubordi: reyestr qayta so'ralmagan — «litsenziya faol» deyilmaydi */
  already: (fullName: string) => string;
  askName: string;
  /** masked null — reyestrda raqam yo'q, yoki Telegram raqami bir nechta advokatda: «boshqa raqam yozilgan» deb bo'lmaydi */
  mismatch: (masked: string | null, listed: boolean) => string;
  review: string;
  reviewSent: string;
  /** Raqam yoki ism xato ketgan bo'lsa — raqam tugmasi bilan qayta urinish (tekshiruv qo'lda ko'rilayotganda ham) */
  retry: string;
  notFound: string;
  many: (n: number) => string;
  unlicensed: string;
  /** Ro'yxatdagi advokatning litsenziyasi reyestrda faol emas: adminlarga xabar berilgan */
  unlicensedListed: string;
  taken: string;
  /** Raqami yozuvga mos kelgan advokat band yozuvga urildi: adminlarga xabar berilgan */
  takenTold: string;
  /** Admin isbotlanmagan reyestr yozuvini bekor qildi: ro'yxatdagi o'rni o'zgarmadi */
  regDropped: string;
  down: string;
  limit: string;
  bad: string;
  notice: (hidden: boolean) => string;
  fullName: string;
  hidden: string;
}

export const LAWYER_T: Record<Lang, LawyerTexts> = {
  uz: {
    needUsername: "Ro'yxatga qo'shilish uchun Telegram username kerak (profilingiz shu orqali topiladi). Sozlamalar → Username, keyin /advokat ni qayta yuboring.",
    area: "Asosiy yo'nalishingizni tanlang. Ismingiz va Telegram username'ingiz ilovadagi «Advokat topish» bo'limida ko'rinadi.",
    region: 'Qaysi hududda ishlaysiz?',
    sent: "Arizangiz qabul qilindi ✅ Tekshirilgach ro'yxatda ko'rinasiz — shu yerga xabar beramiz.",
    again: 'Qaytadan boshlang: /advokat',
    listed: "Siz allaqachon Davo advokatlar ro'yxatidasiz ✅",
    pending: "Arizangiz ko'rib chiqilmoqda. Natijasini shu yerga yozamiz.",
    wait: 'Arizangiz tasdiqlanmagan. Bir sutkadan keyin qayta topshirishingiz mumkin: /advokat',
    approved: (gift) => "Siz Davo advokatlar ro'yxatiga qo'shildingiz ✅ Mijozlar sizga Davo ichida yozadi: xabar va so'rovlar kelganda shu bot aytadi, hammasi kabinetingizda turadi." + (gift ? "\n\n🎁 Sizga 1 oylik Davo PRO sovg'a qilindi." : ''),
    waiting: (n) => `Sizni ${n} ta so'rov kutyapti — yuqoridagi xabarlarga qarang.`,
    rejected: "Arizangiz hozircha tasdiqlanmadi. Bir sutkadan keyin qayta topshirishingiz mumkin. Savol bo'lsa: /murojaat",
    delisted: (giftEnded) => `Siz Davo advokatlar ro'yxatidan chiqarildingiz.${giftEnded ? " Sovg'a qilingan PRO oyi ham to'xtatildi." : ''} Savol bo'lsa: /murojaat`,
    cabinetButton: '🗂 Kabinet',
    cabinet: "Advokat kabinetingiz: sizga kelgan so'rovlar va qabul qilganlaringiz shu yerda.",
    cabinetPending: "Arizangiz ko'rib chiqilmoqda. Tasdiqlangach kabinet ochiladi — shu yerga xabar beramiz.",
    cabinetJoin: "Kabinet — Davo ro'yxatidagi advokatlar uchun. Ro'yxatga qo'shilish: /advokat",
    verify: "Davo advokatlarni Adliya vazirligining ochiq reyestri (e-advokat.uz) bo'yicha tekshiradi. Pastdagi tugmani bosib, Telegram raqamingizni yuboring — u faqat reyestrdagi raqam bilan solishtiriladi va ro'yxatda ko'rsatilmaydi.",
    verifyButton: '📱 Raqamimni yuborish',
    ownNumber: "Pastdagi tugma bilan o'zingizning raqamingizni yuboring — boshqa odamning kontakti qabul qilinmaydi.",
    verified: (name) => `Profilingiz reyestr bo'yicha tasdiqlandi ✅\nRo'yxatda <b>${name}</b> nomi bilan, belgi bilan va birinchilar qatorida ko'rinasiz.`,
    found: (fullName, firm) => `Adliya vazirligi reyestrida topildingiz ✅\n<b>${fullName}</b> — litsenziya faol.${firm ? `\nAdvokatlik tuzilmasi: ${firm}` : ''}\nRo'yxatda ismingiz reyestrdagidek ko'rinadi.`,
    already: (fullName) => `Profilingiz reyestr bo'yicha allaqachon tasdiqlangan ✅\n<b>${fullName}</b>`,
    askName: "Raqamingiz bo'yicha reyestrdan sizni aniq topib bo'lmadi. Familiya, ism va otangizning ismini litsenziyadagidek, lotin harflarida yozing.\nMasalan: <i>Karimov Aziz Anvar o'g'li</i>",
    mismatch: (masked, listed) => (masked ? `Reyestrda shu ism-familiyali advokat bor, lekin u yerda boshqa telefon raqami yozilgan (${masked}).` : "Reyestrda shu ism-familiyali advokat bor, lekin Telegram raqamingiz bo'yicha sizni aniq tasdiqlab bo'lmadi.") + ` Shuning uchun profilingizni admin qo'lda tekshiradi.` + (listed ? ' Adminlarga xabar berdik — natijani shu yerga yozamiz.' : " Hozircha yo'nalish va hududni tanlang — keyin ariza adminga boradi."),
    review: "Telegram raqamingiz bo'yicha sizni avtomatik tasdiqlab bo'lmadi, shuning uchun profilingiz qo'lda ko'rib chiqilmoqda. Natijani shu yerga yozamiz.",
    reviewSent: "Arizangiz qabul qilindi ✅ Telegram raqamingiz bo'yicha sizni avtomatik tasdiqlab bo'lmagani uchun uni admin qo'lda ko'rib chiqadi — natijani shu yerga yozamiz.",
    retry: "Raqam yoki ism xato ketgan bo'lsa, pastdagi tugma bilan raqamingizni qayta yuboring.",
    notFound: "Bunday advokat reyestrda topilmadi. Qayta urinish uchun /advokat ni yuboring va F.I.Sh.ni litsenziyadagidek, lotin harflarida yozing. Advokat bo'lmasangiz, savolingizni yozavering — Davo javob beradi.",
    many: (n) => `Reyestrda bu ism-familiyali ${n} ta advokat bor. Otangizning ismi bilan to'liq yozing: Familiya Ism Otasining ismi.`,
    unlicensed: "Siz reyestrda borsiz, lekin litsenziyangiz hozir faol emas. Ro'yxatga faqat faol litsenziyali advokatlar qo'shiladi. Litsenziya tiklangach /advokat ni qayta yuboring.",
    unlicensedListed: "Reyestrda litsenziyangiz hozir faol emas deb ko'rsatilgan. Ro'yxatda faqat faol litsenziyali advokatlar bo'ladi, shuning uchun adminlarga xabar berdik — profilingizni ular ko'rib chiqadi. Litsenziyangiz faol bo'lsa, /murojaat orqali yozing.",
    taken: "Bu reyestr yozuvi boshqa Telegram hisobiga bog'langan. Xato bo'lsa, /murojaat orqali yozing.",
    takenTold: "Bu reyestr yozuvi boshqa Telegram hisobiga bog'langan. Raqamingiz reyestrdagi raqamga mos keldi, shuning uchun adminlarga xabar berdik — ular tekshirib, natijani shu yerga yozadi.",
    regDropped: "Admin reyestr yozuvini profilingizga bog'lamadi. Profilingiz ro'yxatda avvalgidek qoladi. Reyestr bo'yicha tasdiqlash uchun pastdagi tugma bilan raqamingizni qayta yuboring.",
    down: "Reyestr hozir javob bermayapti. Bir necha daqiqadan keyin /advokat ni qayta yuboring.",
    limit: "Bugungi urinishlar tugadi. Ertaga qayta urinib ko'ring: /advokat. Savol bo'lsa: /murojaat",
    bad: "Tekshirib bo'lmadi. Telegram username o'rnatilganini tekshirib, /advokat ni qayta yuboring.",
    notice: (hidden) => "Assalomu alaykum! Davo'da ekaningiz uchun rahmat.\n\nDavo advokatlar ro'yxati endi Adliya vazirligi reyestri bo'yicha tekshiriladi — fuqarolar faqat haqiqiy advokatlarni ko'rishi uchun. Tasdiqlash odatda bir daqiqadan kam vaqt oladi: pastdagi tugma bilan Telegram raqamingizni yuboring. U reyestrdagi raqam bilan solishtiriladi va ro'yxatda ko'rsatilmaydi; mos kelmasa, uni faqat Davo admini ko'radi.\n\nTasdiqlangan profil ro'yxatda birinchi bo'lib, belgi va to'liq ismingiz bilan chiqadi. Fuqarolarning so'rovlari ham avval tasdiqlangan advokatlarga boradi." + (hidden ? "\n\nHozir profilingiz ro'yxatda ko'rinmayapti: ism to'liq emas. Tasdiqlangach, reyestrdagi ismingiz bilan chiqadi." : "\n\nHozircha profilingiz ro'yxatda qoladi."),
    fullName: "Familiya va ismingizni to'liq yozing, litsenziyadagidek. Masalan: <i>Karimov Aziz Anvar o'g'li</i>",
    hidden: "Profilingiz hozir ro'yxatda ko'rinmayapti va unga so'rovlar kelmaydi: ism to'liq emas. Reyestr bo'yicha tasdiqlang — pastdagi tugma bilan Telegram raqamingizni yuboring. Shundan keyin reyestrdagi ismingiz bilan chiqasiz.",
  },
  ru: {
    needUsername: 'Чтобы попасть в список, нужен username в Telegram (по нему находится ваш профиль). Настройки → Имя пользователя, затем отправьте /advokat ещё раз.',
    area: 'Выберите основное направление. Ваше имя и username будут видны в разделе «Найти адвоката».',
    region: 'В каком регионе вы работаете?',
    sent: 'Заявка принята ✅ После проверки вы появитесь в списке — сообщим здесь.',
    again: 'Начните заново: /advokat',
    listed: 'Вы уже в списке адвокатов Davo ✅',
    pending: 'Ваша заявка на рассмотрении. Результат сообщим здесь.',
    wait: 'Заявка не подтверждена. Подать повторно можно через сутки: /advokat',
    approved: (gift) => 'Вы добавлены в список адвокатов Davo ✅ Клиенты будут писать вам в Davo: о сообщениях и запросах скажет этот бот, всё хранится в вашем кабинете.' + (gift ? '\n\n🎁 Вам подарен 1 месяц Davo PRO.' : ''),
    waiting: (n) => `${n === 1 ? 'Вас ждёт 1 запрос' : `Вас ждут ${n} ${n < 5 ? 'запроса' : 'запросов'}`} — смотрите сообщения выше.`,
    rejected: 'Заявка пока не подтверждена. Подать повторно можно через сутки. Вопросы: /murojaat',
    delisted: (giftEnded) => `Вы исключены из списка адвокатов Davo.${giftEnded ? ' Подаренный месяц PRO тоже отключён.' : ''} Вопросы: /murojaat`,
    cabinetButton: '🗂 Кабинет',
    cabinet: 'Ваш кабинет адвоката: здесь запросы, которые вам пришли, и те, что вы приняли.',
    cabinetPending: 'Ваша заявка на рассмотрении. После подтверждения откроется кабинет — сообщим здесь.',
    cabinetJoin: 'Кабинет — для адвокатов из списка Davo. Попасть в список: /advokat',
    verify: 'Davo проверяет адвокатов по открытому реестру Министерства юстиции (e-advokat.uz). Нажмите кнопку ниже и отправьте свой номер Telegram — он только сверяется с номером в реестре и не показывается в списке.',
    verifyButton: '📱 Отправить мой номер',
    ownNumber: 'Отправьте свой номер кнопкой ниже — чужой контакт не принимается.',
    verified: (name) => `Профиль проверен по реестру Минюста ✅\nВ списке вы будете под именем <b>${name}</b>, с отметкой и среди первых.`,
    found: (fullName, firm) => `Вы найдены в реестре Министерства юстиции ✅\n<b>${fullName}</b> — лицензия действует.${firm ? `\nАдвокатское образование: ${firm}` : ''}\nВ списке будет имя из реестра.`,
    already: (fullName) => `Ваш профиль уже проверен по реестру ✅\n<b>${fullName}</b>`,
    askName: 'По вашему номеру не удалось однозначно найти вас в реестре. Напишите фамилию, имя и отчество как в лицензии, латиницей.\nНапример: <i>Karimov Aziz Anvar o‘g‘li</i>',
    mismatch: (masked, listed) => (masked ? `В реестре есть адвокат с такими фамилией и именем, но там указан другой номер телефона (${masked}).` : 'В реестре есть адвокат с такими фамилией и именем, но однозначно подтвердить вас по номеру Telegram не удалось.') + ` Поэтому профиль проверит администратор вручную.` + (listed ? ' Мы уже сообщили администраторам — результат напишем здесь.' : ' Пока выберите направление и регион — затем заявка уйдёт администратору.'),
    review: 'Автоматически подтвердить вас по номеру Telegram не удалось, поэтому профиль проверяется вручную. Результат сообщим здесь.',
    reviewSent: 'Заявка принята ✅ Автоматически подтвердить вас по номеру Telegram не удалось, поэтому её проверит администратор вручную — результат напишем здесь.',
    retry: 'Если номер или имя указаны неверно, отправьте свой номер ещё раз кнопкой ниже.',
    notFound: 'Такой адвокат в реестре не найден. Чтобы попробовать снова, отправьте /advokat и напишите ФИО как в лицензии, латиницей. Если вы не адвокат, просто задайте свой вопрос — Davo ответит.',
    many: (n) => `В реестре ${n} ${n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'адвоката' : 'адвокатов'} с такими фамилией и именем. Напишите полностью, с отчеством: Фамилия Имя Отчество.`,
    unlicensed: 'Вы есть в реестре, но лицензия сейчас не действует. В список попадают только адвокаты с действующей лицензией. Когда лицензия будет восстановлена, отправьте /advokat ещё раз.',
    unlicensedListed: 'По данным реестра ваша лицензия сейчас не действует. В списке могут быть только адвокаты с действующей лицензией, поэтому мы сообщили администраторам — они проверят ваш профиль. Если лицензия действует, напишите через /murojaat.',
    taken: 'Эта запись реестра уже привязана к другому аккаунту Telegram. Если это ошибка, напишите через /murojaat.',
    takenTold: 'Эта запись реестра уже привязана к другому аккаунту Telegram. Ваш номер совпал с номером в реестре, поэтому мы сообщили администраторам — они проверят и напишут результат здесь.',
    regDropped: 'Администратор не привязал запись реестра к вашему профилю. Профиль остаётся в списке, как и раньше. Чтобы пройти проверку по реестру, отправьте свой номер ещё раз кнопкой ниже.',
    down: 'Реестр сейчас не отвечает. Отправьте /advokat ещё раз через несколько минут.',
    limit: 'Попытки на сегодня закончились. Попробуйте завтра: /advokat. Вопросы: /murojaat',
    bad: 'Проверить не удалось. Убедитесь, что у вас есть username в Telegram, и отправьте /advokat ещё раз.',
    notice: (hidden) => 'Здравствуйте! Спасибо, что вы с Davo.\n\nСписок адвокатов Davo теперь проверяется по реестру Министерства юстиции — чтобы граждане видели только настоящих адвокатов. Подтверждение обычно занимает меньше минуты: отправьте свой номер Telegram кнопкой ниже. Он сверяется с номером в реестре и не показывается в каталоге; если номера не совпадут, его увидит только администратор Davo.\n\nПроверенный профиль стоит в списке первым, с отметкой и вашим полным именем. Запросы граждан тоже сначала получают проверенные адвокаты.' + (hidden ? '\n\nСейчас ваш профиль не виден в списке: имя указано не полностью. После подтверждения он появится с именем из реестра.' : '\n\nПока ваш профиль остаётся в списке.'),
    fullName: 'Напишите фамилию и имя полностью, как в лицензии. Например: <i>Karimov Aziz Anvar o‘g‘li</i>',
    hidden: 'Сейчас ваш профиль не виден в списке и запросы на него не приходят: имя указано не полностью. Подтвердите профиль по реестру — отправьте свой номер Telegram кнопкой ниже. После этого вы появитесь с именем из реестра.',
  },
  en: {
    needUsername: 'You need a Telegram username to be listed (your profile is found by it). Settings → Username, then send /advokat again.',
    area: 'Choose your main area. Your name and username will be shown in the “Find a lawyer” section.',
    region: 'Which region do you work in?',
    sent: 'Application received ✅ After a check you will appear in the list — we will tell you here.',
    again: 'Start again: /advokat',
    listed: 'You are already in the Davo lawyers list ✅',
    pending: 'Your application is being reviewed. We will tell you the result here.',
    wait: 'Your application was not approved. You can apply again in 24 hours: /advokat',
    approved: (gift) => 'You are now in the Davo lawyers list ✅ Clients will write to you inside Davo: this bot tells you about messages and requests, and everything stays in your cabinet.' + (gift ? '\n\n🎁 You have 1 month of Davo PRO as a gift.' : ''),
    waiting: (n) => `${n} request${n === 1 ? ' is' : 's are'} waiting for you — see the messages above.`,
    rejected: 'Your application is not approved yet. You can apply again in 24 hours. Questions: /murojaat',
    delisted: (giftEnded) => `You have been removed from the Davo lawyers list.${giftEnded ? ' The gifted month of PRO has also ended.' : ''} Questions: /murojaat`,
    cabinetButton: '🗂 Cabinet',
    cabinet: 'Your lawyer cabinet: the requests sent to you and the ones you accepted are here.',
    cabinetPending: 'Your application is being reviewed. The cabinet opens once it is approved — we will tell you here.',
    cabinetJoin: 'The cabinet is for lawyers on the Davo list. To join the list: /advokat',
    verify: 'Davo checks advocates against the open registry of the Ministry of Justice (e-advokat.uz). Tap the button below to send your Telegram number — it is only compared with the number in the registry and is never shown in the list.',
    verifyButton: '📱 Send my number',
    ownNumber: 'Use the button below to send your own number — someone else’s contact is not accepted.',
    verified: (name) => `Your profile is verified in the Ministry of Justice registry ✅\nYou will appear in the list as <b>${name}</b>, with the mark and among the first.`,
    found: (fullName, firm) => `You were found in the Ministry of Justice registry ✅\n<b>${fullName}</b> — licence active.${firm ? `\nFirm: ${firm}` : ''}\nThe list will show your name as in the registry.`,
    already: (fullName) => `Your profile is already verified in the registry ✅\n<b>${fullName}</b>`,
    askName: 'We could not find you in the registry by your number with certainty. Write your surname, first name and patronymic as in your licence, in Latin letters.\nFor example: <i>Karimov Aziz Anvar o‘g‘li</i>',
    mismatch: (masked, listed) => (masked ? `The registry has an advocate with this name, but a different phone number is listed there (${masked}).` : 'The registry has an advocate with this name, but we could not confirm you by your Telegram number with certainty.') + ` So an admin will check your profile by hand.` + (listed ? ' We have told the admins — the result will come here.' : ' For now choose your area and region — then the application goes to an admin.'),
    review: 'We could not confirm you automatically by your Telegram number, so your profile is being reviewed by hand. We will tell you the result here.',
    reviewSent: 'Application received ✅ We could not confirm you automatically by your Telegram number, so an admin will review it by hand — the result will come here.',
    retry: 'If the number or the name was wrong, send your number again with the button below.',
    notFound: 'No such advocate in the registry. To try again, send /advokat and write your full name as in your licence, in Latin letters. If you are not an advocate, just ask your question — Davo will answer.',
    many: (n) => `There are ${n} advocates with this name in the registry. Write it in full, with your patronymic: Surname Name Patronymic.`,
    unlicensed: 'You are in the registry, but your licence is not active right now. Only advocates with an active licence are listed. Once it is restored, send /advokat again.',
    unlicensedListed: 'The registry shows your licence as not active right now. Only advocates with an active licence can be listed, so we have told the admins — they will review your profile. If your licence is active, write via /murojaat.',
    taken: 'This registry record is already linked to another Telegram account. If this is a mistake, write via /murojaat.',
    takenTold: 'This registry record is already linked to another Telegram account. Your number matched the one in the registry, so we have told the admins — they will check and write the result here.',
    regDropped: 'The admin did not link the registry record to your profile. Your profile stays in the list as before. To be verified in the registry, send your number again with the button below.',
    down: 'The registry is not responding right now. Send /advokat again in a few minutes.',
    limit: 'No attempts left for today. Try again tomorrow: /advokat. Questions: /murojaat',
    bad: 'The check could not be done. Make sure you have a Telegram username and send /advokat again.',
    notice: (hidden) => 'Hello, and thank you for being with Davo.\n\nThe Davo lawyers list is now checked against the Ministry of Justice registry, so that citizens see only real advocates. Confirming usually takes less than a minute: send your Telegram number with the button below. It is compared with the number in the registry and is not shown in the list; if they differ, only a Davo admin sees it.\n\nA verified profile appears first in the list, with the mark and your full name. Citizens’ requests also go to verified advocates first.' + (hidden ? '\n\nRight now your profile is not visible in the list because the name is incomplete. After confirming it appears with your registry name.' : '\n\nFor now your profile stays in the list.'),
    fullName: 'Write your surname and first name in full, as in your licence. For example: <i>Karimov Aziz Anvar o‘g‘li</i>',
    hidden: 'Right now your profile is not visible in the list and gets no requests, because the name is incomplete. Confirm it in the registry: send your Telegram number with the button below. After that you appear with your registry name.',
  },
};
