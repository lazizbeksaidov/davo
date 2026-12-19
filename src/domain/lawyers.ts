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

/** Yordamchi (connect_lawyer) aytadigan muammo sohalari */
export const PROBLEM_AREAS = ['oila', 'qarz', 'mehnat', 'uy-joy', 'istemolchi', 'jinoyat', 'biznes', 'boshqa'] as const;
const PROBLEM_TO_AREA: Record<string, string> = { oila: 'oila', mehnat: 'mehnat', qarz: 'fuqarolik', fuqarolik: 'fuqarolik', istemolchi: 'fuqarolik', "iste'molchi": 'fuqarolik', 'uy-joy': 'uy', uy: 'uy', jinoyat: 'jinoyat', biznes: 'biznes' };
/** Muammo sohasi → advokatlar ro'yxatidagi yo'nalish. Mos kelmasa (masalan "boshqa") — undefined. */
export const lawyerAreaOf = (problem: string | undefined): string | undefined => {
  const k = (problem || '').trim().toLowerCase().replace(/[‘’ʻ`]/g, "'");
  return Object.hasOwn(PROBLEM_TO_AREA, k) ? PROBLEM_TO_AREA[k] : undefined;
};

export const LAW_REGIONS = ['Toshkent shahri', 'Toshkent viloyati', 'Andijon', 'Buxoro', "Farg'ona", 'Jizzax', 'Namangan', 'Navoiy', 'Qashqadaryo', "Qoraqalpog'iston", 'Samarqand', 'Sirdaryo', 'Surxondaryo', 'Xorazm'];
/** Ro'yxatdagi hudud bo'lsa — o'sha qiymat, aks holda null: hudud tashqaridan (ilova, bot tugmasi, baza) faqat shu tekshiruv orqali kiradi */
export const regionKey = (v: unknown): string | null => (typeof v === 'string' && LAW_REGIONS.includes(v) ? v : null);

/** Ilovada ko'rinadigan ma'lumot: faqat advokat o'zi rozi bo'lib bergan va admin tasdiqlagan */
export interface LawyerCard {
  name: string;
  username: string;
  area: string;
  region: string;
  /** Adliya vazirligi reyestri bo'yicha tasdiqlangan (ism ham reyestrdan olingan). Yo'q — eski tartibda qo'shilgan, hali tekshirilmagan */
  verified?: boolean;
  /** Reyestrdagi advokatlik tuzilmasi (faqat tasdiqlangan advokatda) */
  firm?: string;
}
