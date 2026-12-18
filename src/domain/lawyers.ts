// Advokatlar ro'yxati: yo'nalishlar va hududlar (bot va ilova uchun umumiy).
import type { Lang } from './lang.js';

export const LAW_AREAS: Record<string, Record<Lang, string>> = {
  oila: { uz: 'Oila', ru: 'Семейное', en: 'Family' },
  mehnat: { uz: 'Mehnat', ru: 'Трудовое', en: 'Labour' },
  fuqarolik: { uz: 'Qarz va shartnoma', ru: 'Долги и договоры', en: 'Debts and contracts' },
  uy: { uz: 'Uy-joy', ru: 'Жильё', en: 'Housing' },
  jinoyat: { uz: 'Jinoyat ishlari', ru: 'Уголовное', en: 'Criminal' },
  biznes: { uz: 'Biznes', ru: 'Бизнес', en: 'Business' },
};

export const LAW_REGIONS = ['Toshkent shahri', 'Toshkent viloyati', 'Andijon', 'Buxoro', "Farg'ona", 'Jizzax', 'Namangan', 'Navoiy', 'Qashqadaryo', "Qoraqalpog'iston", 'Samarqand', 'Sirdaryo', 'Surxondaryo', 'Xorazm'];

/** Ilovada ko'rinadigan ma'lumot: faqat advokat o'zi rozi bo'lib bergan va admin tasdiqlagan */
export interface LawyerCard {
  name: string;
  username: string;
  area: string;
  region: string;
}
