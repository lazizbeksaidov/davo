// Huquqiy konstantalar. Har biri manbasi bilan. Qiymat o'zgarsa — faqat shu yerda yangilanadi.
// Tekshirilgan sana: 2026-12-18 (lex.uz, cbu.uz).

export interface Source {
  title: string;
  url: string;
}

export const BHM = 440_000; // Bazaviy hisoblash miqdori, 2026-09-01 dan
export const MHTEKM = 1_360_000; // Mehnatga haq to'lashning eng kam miqdori, 2026-09-01 dan
export const CBU_RATE = 0.14; // Markaziy bank asosiy stavkasi (16.12.2026 qarori bilan saqlangan)

export const SRC = {
  pf115: { title: "Prezident farmoni PF-115, 23.06.2026, 3(b)-band (BHM, eng kam ish haqi)", url: 'https://lex.uz/docs/8283656' },
  oila99: { title: 'Oila kodeksi, 99-modda (voyaga yetmagan bolalar uchun aliment)', url: 'https://lex.uz/docs/104720' },
  oila142: { title: "Oila kodeksi, 142-modda (aliment to'lashni kechiktirganlik uchun javobgarlik)", url: 'https://lex.uz/docs/104720' },
  boji: { title: "\"Davlat boji to'g'risida\"gi Qonun (O'RQ-600), 8-modda va ilova", url: 'https://lex.uz/uz/docs/4680944' },
  fk327: { title: "Fuqarolik kodeksi, 327-modda (pul majburiyatini bajarmaganlik uchun javobgarlik)", url: 'https://lex.uz/docs/111189' },
  plenum163: { title: "Oliy xo'jalik sudi Plenumi qarori №163, 15.06.2007, 8-band (yil = 360 kun)", url: 'https://lex.uz/docs/1636810' },
  cbu: { title: "Markaziy bank: asosiy stavka 14% (16.12.2026)", url: 'https://cbu.uz/uz/monetary-policy/publications/press-releases/5204267/' },
  mk217: { title: "Mehnat kodeksi: 217, 221, 233, 257-moddalar (ta'til muddati, ta'til puli, o'rtacha ish haqi)", url: 'https://lex.uz/docs/6257288' },
  vm758: { title: "Vazirlar Mahkamasining 14.11.2024 yildagi 758-son qarori, 5-ilova, 8-band (yakshanba va bayramlarsiz kunlar)", url: 'https://lex.uz/docs/7220862' },
  mkComp: { title: "Mehnat kodeksi: 223, 224, 225, 234, 269, 270-moddalar (kompensatsiya, mutanosib hisob, ushlab qolish)", url: 'https://lex.uz/docs/6257288' },
  mkDays: { title: "Mehnat kodeksi: 217, 218, 220, 222, 227, 234, 401-moddalar (ta'til kunlari)", url: 'https://lex.uz/docs/6257288' },
} satisfies Record<string, Source>;

export const DISCLAIMER = "Bu ma'lumot uchun, yuridik maslahat emas.";

// Minglik ajratgich oddiy probel bo'lsin (uzilmas probel matn qidiruvi va nusxalashda xalaqit beradi)
export const som = (n: number) => `${Math.round(n).toLocaleString('ru-RU').replace(/[\u00a0\u202f,]/g, ' ')} so'm`;
