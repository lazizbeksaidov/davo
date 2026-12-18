// Rasmiy manzillar: agent foydalanuvchini qayerga yo'naltirishi mumkin.
// Faqat tekshirilgan rasmiy saytlar. Har biriga oddiy tilda qadamlar.

export interface Service {
  id: string;
  title: string;
  org: string;
  url: string;
  when: string;
  steps: string[];
}

export const SERVICES: Record<string, Service> = {
  e_sud: {
    id: 'e_sud',
    title: "Sudga onlayn murojaat",
    org: 'my.sud.uz — sudlarning interaktiv xizmatlari',
    url: 'https://my.sud.uz/',
    when: "Da'vo arizasi tayyor bo'lsa, sudga bormasdan onlayn topshirish uchun",
    steps: ['OneID orqali kiring', "Murojaat (da'vo arizasi) yuborish bo'limini tanlang", 'Davo tayyorlagan arizani va ilovalarni yuklang', "Davlat bojini to'lang (ozod bo'lsangiz — kerak emas)"],
  },
  my_gov: {
    id: 'my_gov',
    title: 'Davlat xizmatlari portali',
    org: 'my.gov.uz — Yagona interaktiv davlat xizmatlari portali',
    url: 'https://my.gov.uz/uz',
    when: "Ma'lumotnoma, guvohnoma nusxasi va boshqa davlat xizmatlari uchun",
    steps: ['OneID orqali kiring', 'Qidiruvga xizmat nomini yozing', "Arizani to'ldirib yuboring"],
  },
  one_id: {
    id: 'one_id',
    title: 'OneID — yagona identifikatsiya',
    org: 'id.egov.uz',
    url: 'https://id.egov.uz/',
    when: "Davlat saytlariga kirish uchun login kerak bo'lsa",
    steps: ["Telefon raqamingiz yoki pasportingiz bilan ro'yxatdan o'ting", 'Shu login bilan my.gov.uz va E-SUD ga kirasiz'],
  },
  lex: {
    id: 'lex',
    title: "Qonunchilik ma'lumotlari bazasi",
    org: 'lex.uz — rasmiy qonunlar bazasi',
    url: 'https://lex.uz/uz/',
    when: "Qonun yoki moddani o'zingiz o'qib chiqish uchun",
    steps: ['Qidiruvga kodeks yoki modda nomini yozing'],
  },
  sud: {
    id: 'sud',
    title: 'Sudlar haqida ma\'lumot',
    org: 'sud.uz — Oliy sud',
    url: 'https://sud.uz/',
    when: "Qaysi sudga murojaat qilishni, sud manzili va telefonini bilish uchun",
    steps: ['"Sudlar" bo\'limidan hududingizni tanlang'],
  },
  notarius: {
    id: 'notarius',
    title: 'Elektron notarius',
    org: 'e-notarius.uz',
    url: 'https://e-notarius.uz/',
    when: 'Ishonchnoma, meros, shartnomalarni notarial tasdiqlash uchun',
    steps: ['Notariusni tanlang', 'Navbatga yoziling yoki onlayn ariza qoldiring'],
  },
  mehnat: {
    id: 'mehnat',
    title: "Mehnat vazirligi xizmatlari",
    org: 'mehnat.uz',
    url: 'https://ecosys.mehnat.uz/',
    when: "Ish haqi to'lanmasa yoki noqonuniy ishdan bo'shatilsa, mehnat inspeksiyasiga murojaat uchun",
    steps: ['Murojaat bo\'limini tanlang', "Davo tayyorlagan talabnomani ilova qiling"],
  },
  huquqiy_portal: {
    id: 'huquqiy_portal',
    title: 'Bepul huquqiy yordam',
    org: 'huquqiyportal.uz — Adliya vazirligi',
    url: 'https://huquqiyportal.uz/',
    when: "Davlat tomonidan bepul huquqiy maslahat olish uchun",
    steps: ['Savolingizni yozib qoldiring yoki ishonch telefoniga qo\'ng\'iroq qiling'],
  },
};
