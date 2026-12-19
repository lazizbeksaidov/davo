// Ilova tili (o'zbek, rus, ingliz): tanlov brauzerda saqlanadi. Suhbat tili matndan ham aniqlanadi (server tomonda).
import { useSyncExternalStore } from 'react';
import { asLang, LANGS, type Lang } from './domain/lang';

const KEY = 'davo_lang';
const read = (): Lang => {
  try {
    return asLang(localStorage.getItem(KEY)) ?? 'uz';
  } catch {
    return 'uz';
  }
};
let current = read();
// Saqlangan til sahifa ochilishidayoq <html lang> ga yoziladi (ilgari faqat til almashtirilganda yozilardi, sahifa yangilangach "uz" bo'lib qolardi):
// ekran o'quvchi ruscha va inglizcha matnni o'z tilida o'qiydi
if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = current;
const subs = new Set<() => void>();

/** Ilovaning brauzer yorlig'idagi nomi tanlangan tilda (o'zbekchasi index.html va main.tsx dagi bilan bir xil) */
export const APP_TITLE: Record<Lang, string> = { uz: 'Davo — huquqiy muammoga davo', ru: 'Davo — помощь в правовых вопросах', en: 'Davo — help with legal problems' };
// Faqat ilova rejimida (main.tsx belgilaydi): tanishtiruv sahifasining qidiruv tizimlari uchun yozilgan sarlavhasiga tegilmaydi
const setTitle = () => {
  if (typeof document !== 'undefined' && document.documentElement?.dataset.mode === 'app') document.title = APP_TITLE[current];
};
setTitle();

export const getLang = () => current;
export function setLang(l: Lang) {
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* noop */
  }
  document.documentElement.lang = l;
  setTitle();
  subs.forEach((f) => f());
}
export const nextLang = () => setLang(LANGS[(LANGS.indexOf(current) + 1) % LANGS.length]);
export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => current,
  );
}

export const LANG_LABEL: Record<Lang, { short: string; name: string }> = {
  uz: { short: 'UZ', name: "O'zbekcha" },
  ru: { short: 'RU', name: 'Русский' },
  en: { short: 'EN', name: 'English' },
};

/**
 * Bosh sahifa va menyu matnlari. Kalkulyator va ariza shakllari o'zbekcha qoladi: hujjatlar davlat tilida topshiriladi.
 * eg va examples — bosh sahifadagi namuna savollar: birinchi kirgan odam nima so'rash mumkinligini ko'radi, bosilgani o'zi yozilgandek yuboriladi.
 */
export const UI: Record<Lang, { head1: string; head2: string; sub: string; tap: string; free: string; left: string; eg: string; examples: string[]; write: string; placeholder: string; disclaimer: string; home: string; calc: string; docs: string; profile: string; language: string; newq: string; back: string; check: string; lawyers: string; lawyersTitle: string }> = {
  uz: { head1: 'Muammoingizni', head2: 'ayting.', sub: "O'zbekcha, o'z shevangizda.", tap: 'Bosib gapiring', free: "Bepul sinab ko'ring", left: 'qoldi', eg: 'Masalan:', examples: ["Aliment qancha bo'ladi?", "Ishdan bo'shatishdi, nima qilaman?", 'Qarzimni qaytarmayapti'], write: 'Yozish', placeholder: 'Savolingizni yozing', disclaimer: "Davo ma'lumot beradi. Bu yuridik maslahat emas.", home: 'Asosiy', calc: 'Hisoblash', docs: 'Hujjatlar', profile: 'Profil', language: 'Til', newq: 'Yangi savol', back: 'Orqaga', check: 'Hujjat tekshirish', lawyers: 'Advokat', lawyersTitle: 'Advokatlar' },
  ru: { head1: 'Расскажите', head2: 'о проблеме.', sub: 'По-русски, по-узбекски или по-английски.', tap: 'Нажмите и говорите', free: 'Попробуйте бесплатно', left: 'осталось', eg: 'Например:', examples: ['Сколько платят алименты?', 'Меня уволили — что делать?', 'Не возвращают долг'], write: 'Написать', placeholder: 'Напишите ваш вопрос', disclaimer: 'Davo даёт справочную информацию. Это не юридическая консультация.', home: 'Главная', calc: 'Расчёты', docs: 'Документы', profile: 'Профиль', language: 'Язык', newq: 'Новый вопрос', back: 'Назад', check: 'Проверить документ', lawyers: 'Адвокат', lawyersTitle: 'Адвокаты' },
  en: { head1: 'Tell us', head2: 'your problem.', sub: 'In English, Uzbek or Russian.', tap: 'Tap and speak', free: 'Try it free', left: 'left', eg: 'For example:', examples: ['How much is child support?', 'I was dismissed — what now?', 'A debt is not being repaid'], write: 'Type', placeholder: 'Type your question', disclaimer: 'Davo gives information. This is not legal advice.', home: 'Home', calc: 'Calculate', docs: 'Documents', profile: 'Profile', language: 'Language', newq: 'New question', back: 'Back', check: 'Check a document', lawyers: 'Lawyer', lawyersTitle: 'Lawyers' },
};
