// Hudud tanlash matnlari uch tilda (andoza: ./cabinet/text.ts): tanlash oynasi, «Advokat» bo'limidagi tugma va ikki qismli ro'yxat,
// suhbatdagi «Advokatga ulanish» oynasidagi qator. Hudud nomlarining o'zi t() orqali tarjima qilinadi (lug'at — i18n-dict.json).
import type { Lang } from '../domain/lang';

export interface RegionText {
  /** Tanlash oynasi: sarlavha, bir gaplik izoh, tanlovni olib tashlash va yopish */
  title: string;
  line: string;
  remove: string;
  close: string;
  /** Hudud tanlanmagan: ro'yxat tepasidagi keng tugma */
  choose: string;
  chooseHint: string;
  /** Hudud tanlangan: «Hududingiz: Toshkent shahri · O'zgartirish» */
  yours: string;
  change: string;
  /** Ro'yxat ikki qismga bo'linganda */
  near: string;
  others: (n: number) => string;
  othersTitle: string;
  /** Hududda advokat yo'q: yo'nalish filtri bo'lmasa va bo'lsa (filtr bilan «hududda umuman yo'q» deyish noto'g'ri bo'lardi) */
  none: string;
  noneArea: string;
}

export const REGION_TEXT: Record<Lang, RegionText> = {
  uz: {
    title: 'Qaysi hududdasiz?',
    line: "Shu hududdagi advokatlar birinchi ko'rsatiladi, so'rovingiz ham avval ularga boradi.",
    remove: 'Tanlovni olib tashlash',
    close: 'Yopish',
    choose: 'Hududingizni tanlang',
    chooseHint: "Shu hududdagi advokatlar birinchi ko'rsatiladi",
    yours: 'Hududingiz',
    change: "O'zgartirish",
    near: 'Sizning hududingizda',
    others: (n) => `Boshqa hududlardagi advokatlar (${n})`,
    othersTitle: 'Boshqa hududlar',
    none: "Bu hududda hozircha advokat yo'q. Boshqa hududdagi advokatlar ham masofadan yordam bera oladi.",
    noneArea: "Bu hududda shu yo'nalish bo'yicha hozircha advokat yo'q. Boshqa hududdagi advokatlar ham masofadan yordam bera oladi.",
  },
  ru: {
    title: 'В каком вы регионе?',
    line: 'Адвокаты этого региона будут показаны первыми, и ваш запрос сначала получат они.',
    remove: 'Убрать выбор',
    close: 'Закрыть',
    choose: 'Выберите свой регион',
    chooseHint: 'Адвокаты этого региона будут показаны первыми',
    yours: 'Ваш регион',
    change: 'Изменить',
    near: 'В вашем регионе',
    others: (n) => `Адвокаты из других регионов (${n})`,
    othersTitle: 'Другие регионы',
    none: 'В этом регионе адвокатов пока нет. Адвокаты из других регионов тоже могут помочь дистанционно.',
    noneArea: 'В этом регионе по этому направлению адвокатов пока нет. Адвокаты из других регионов тоже могут помочь дистанционно.',
  },
  en: {
    title: 'Which region are you in?',
    line: 'Lawyers in this region appear at the top of the list, and your request goes to them first.',
    remove: 'Clear my choice',
    close: 'Close',
    choose: 'Choose your region',
    chooseHint: 'Lawyers in this region are shown first',
    yours: 'Your region',
    change: 'Change',
    near: 'In your region',
    others: (n) => `Lawyers in other regions (${n})`,
    othersTitle: 'Other regions',
    none: 'There are no lawyers in this region yet. Lawyers in other regions can also help remotely.',
    noneArea: 'There are no lawyers for this area of law in this region yet. Lawyers in other regions can also help remotely.',
  },
};

/**
 * Uzun nomlar ikki ustunli ro'yxatda 340–360px ekranda bir qatorga sig'maydi (tugmadagi matn uchun ~104px). Yumshoq defis (sig'sa
 * ko'rinmaydi) so'zni bo'g'in yoki so'z qismi chegarasidan bo'ladi: Qashqa-daryo, Qoraqalpo-g'iston (o'zbekchada undosh keyingi bo'g'inga
 * o'tadi: «g'-» xatoga o'xshab ko'rinardi), Ташкент-ская, Каракал-пак-стан. Birinchi qism 104px ga sig'adi — so'z harf o'rtasidan uzilmaydi
 */
export const breakable = (name: string) =>
  name
    .replace(/(daryo|дарья|darya)$/, '\u00ad$1')
    .replace(/g'iston$/, "\u00adg'iston")
    .replace(/^Каракалпакстан$/, 'Каракал\u00adпак\u00adстан')
    .replace(/^Karakalpakstan$/, 'Karakalpak\u00adstan')
    .replace(/^Ташкентская/, 'Ташкент\u00adская');
