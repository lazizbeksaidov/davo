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
const subs = new Set<() => void>();

export const getLang = () => current;
export function setLang(l: Lang) {
  current = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* noop */
  }
  document.documentElement.lang = l;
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

/** Bosh sahifa va menyu matnlari. Kalkulyator va ariza shakllari o'zbekcha qoladi: hujjatlar davlat tilida topshiriladi. */
export const UI: Record<Lang, { head1: string; head2: string; sub: string; tap: string; free: string; left: string; write: string; placeholder: string; disclaimer: string; home: string; calc: string; docs: string; profile: string; language: string; newq: string; back: string; check: string; lawyers: string; lawyersTitle: string }> = {
  uz: { head1: 'Muammoingizni', head2: 'ayting.', sub: "O'zbekcha, o'z shevangizda.", tap: 'Bosib gapiring', free: "Bepul sinab ko'ring", left: 'qoldi', write: 'Yozish', placeholder: 'Savolingizni yozing', disclaimer: "Davo ma'lumot beradi. Bu yuridik maslahat emas.", home: 'Asosiy', calc: 'Hisoblash', docs: 'Hujjatlar', profile: 'Profil', language: 'Til', newq: 'Yangi savol', back: 'Orqaga', check: 'Hujjat tekshirish', lawyers: 'Advokat', lawyersTitle: 'Advokatlar' },
  ru: { head1: 'Расскажите', head2: 'о проблеме.', sub: 'По-русски, по-узбекски или по-английски.', tap: 'Нажмите и говорите', free: 'Попробуйте бесплатно', left: 'осталось', write: 'Написать', placeholder: 'Напишите ваш вопрос', disclaimer: 'Davo даёт справочную информацию. Это не юридическая консультация.', home: 'Главная', calc: 'Расчёты', docs: 'Документы', profile: 'Профиль', language: 'Язык', newq: 'Новый вопрос', back: 'Назад', check: 'Проверить документ', lawyers: 'Адвокат', lawyersTitle: 'Адвокаты' },
  en: { head1: 'Tell us', head2: 'your problem.', sub: 'In English, Uzbek or Russian.', tap: 'Tap and speak', free: 'Try it free', left: 'left', write: 'Type', placeholder: 'Type your question', disclaimer: 'Davo gives information. This is not legal advice.', home: 'Home', calc: 'Calculate', docs: 'Documents', profile: 'Profile', language: 'Language', newq: 'New question', back: 'Back', check: 'Check a document', lawyers: 'Lawyer', lawyersTitle: 'Lawyers' },
};
