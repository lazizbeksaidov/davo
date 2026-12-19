// Tanishtiruv sahifasining kichik skripti. Sahifa usiz ham to'liq o'qiladi (HTML build vaqtida tayyor); bu yerda faqat qo'shimchalar:
// (1) «Davo nima qiladi» bo'limida telefon ekranining bo'limga qarab almashishi, (2) ilovaga o'tishda sahifa tilini eslab qolish,
// (3) hisoblagich ulangan bo'lsa — tugma bosilishini statistikaga yuborish. React va ilova kodi bu faylga kirmaydi.
import type { Lang } from '../domain/lang';

export type Goal = 'cta_telegram' | 'cta_web' | 'cta_lawyer';

/** src/lang.ts dagi kalit: ilova tilni shu yerdan o'qiydi */
const LANG_KEY = 'davo_lang';
/** Tilni shu sahifa yozganini bildiradi: ilova ichida tanlangan tildan ajratish uchun (ilova bu kalitga tegmaydi) */
const OWN_KEY = 'davo_lang_landing';

type LangStore = Pick<Storage, 'getItem' | 'setItem'>;
/** Tekshiruv shu yerda yozilgan (src/domain/lang.ts dagi asLang bilan bir xil): ilova bilan umumiy kod bo'lmasa, bu bo'lak brauzerga yolg'iz o'zi keladi */
const isLang = (v: unknown): v is Lang => v === 'uz' || v === 'ru' || v === 'en';
const isGoal = (v: unknown): v is Goal => v === 'cta_telegram' || v === 'cta_web' || v === 'cta_lawyer';

/**
 * Ilovaga o'tishdan oldin chaqiriladi: odam hali til tanlamagan bo'lsa, sahifa tili saqlanadi va ilova shu tilda ochiladi.
 * Ilova ichida tanlangan til o'zgartirilmaydi. Shu sahifaning o'zi avval yozgan til esa yangilanadi: o'zbekcha sahifadan bir marta
 * o'tgan odam keyin ruscha sahifadan kirsa, ilova va shartlar ruscha ochiladi (shartlar sahifasida til tugmasi yo'q).
 * Xotiraga tegib bo'lmasa (maxfiy rejim) jim o'tiladi — ilova o'zbekcha ochiladi.
 */
export function keepLang(lang: string | null | undefined, store: () => LangStore = () => localStorage): void {
  try {
    if (!isLang(lang)) return;
    const s = store();
    const saved = s.getItem(LANG_KEY);
    if (saved && saved !== s.getItem(OWN_KEY)) return;
    s.setItem(LANG_KEY, lang);
    s.setItem(OWN_KEY, lang);
  } catch {
    /* saqlab bo'lmadi */
  }
}

/**
 * Havola bosildi. Ilovaga olib kiradigan har bir havolada (data-app: /app va /shartlar) sahifa tili eslab qolinadi;
 * maqsadi bor havola (data-goal) statistikaga yuboriladi. Ikkalasi bir-biriga bog'liq emas: shartlar havolasida maqsad yo'q.
 */
export function onLinkClick(link: Pick<Element, 'hasAttribute' | 'getAttribute'> | null, pageLang: string | null | undefined, report: (goal: Goal) => void, store?: () => LangStore): void {
  if (!link) return;
  if (link.hasAttribute('data-app')) keepLang(pageLang, store);
  const goal = link.getAttribute('data-goal');
  if (isGoal(goal)) report(goal);
}

/** Faol bo'lim — tepasi ekran o'rtasidan o'tgan bo'limlarning oxirgisi; hali hech biri o'tmagan bo'lsa — birinchisi */
export const activeChapter = (started: boolean[]): number => Math.max(0, started.lastIndexOf(true));

type Watcher = new (onChange: (entries: { target: Element; isIntersecting: boolean }[]) => void, options: { rootMargin: string }) => { observe(el: Element): void };

/**
 * Chapdagi telefonda faol bo'limning skrinshoti ko'rinadi (almashish — CSS'dagi opacity). Faol bo'lim oxirgi hodisadan emas,
 * holatdan topiladi: orqaga surilganda ham, sahifa bo'lim pastidan ochilganda ham ekrandagi bo'limga mos rasm turadi.
 */
export function tour(doc: Pick<Document, 'querySelectorAll' | 'documentElement'>, Observer: Watcher | undefined = typeof IntersectionObserver === 'undefined' ? undefined : IntersectionObserver): void {
  const chapters = Array.from(doc.querySelectorAll('.lp-chapter'));
  const shots = Array.from(doc.querySelectorAll('.lp-phone-stage img'));
  if (!chapters.length) return;
  if (!Observer) {
    // Kuzatuvchisi yo'q eski brauzer: belgi olib tashlanadi va CSS skriptsiz ko'rinishga qaytadi — har bo'lim o'z skrinshoti bilan
    doc.documentElement.removeAttribute('data-mode');
    return;
  }
  const show = (active: number) => {
    chapters.forEach((el, i) => el.classList.toggle('is-active', i === active));
    shots.forEach((el, i) => el.classList.toggle('is-active', i === active));
  };
  const started = chapters.map(() => false);
  // Kuzatiladigan joy — ekran o'rtasidan yuqoridagi hamma narsa: bo'lim tepasi o'rtadan o'tgach «boshlangan» hisoblanadi
  const watch = new Observer(
    (entries) => {
      for (const e of entries) {
        const i = chapters.indexOf(e.target);
        if (i >= 0) started[i] = e.isIntersecting;
      }
      show(activeChapter(started));
    },
    { rootMargin: '100000px 0px -50% 0px' },
  );
  chapters.forEach((el) => watch.observe(el));
}

function start(doc: Document): void {
  tour(doc);

  let report: (goal: Goal) => void = () => {};
  // Raqam berilmagan bo'lsa statistika fayli umuman so'ralmaydi: build vaqtida bu shart "yolg'on" bo'lib qoladi va kod ham chiqib ketadi.
  // (Shart import.meta.env bilan to'g'ridan-to'g'ri yozilgan: o'zgaruvchiga olinsa, yig'uvchi uni oldindan hisoblay olmaydi.)
  if (import.meta.env.VITE_YM_ID || import.meta.env.VITE_GA_ID) {
    // Hisoblagich yuklanguncha bosilgan tugmalar yo'qolmaydi: navbatda turadi
    const waiting: Goal[] = [];
    report = (goal) => void waiting.push(goal);
    void import('./analytics')
      .then(({ startAnalytics }) => {
        report = startAnalytics({ ym: import.meta.env.VITE_YM_ID, ga: import.meta.env.VITE_GA_ID });
        waiting.splice(0).forEach(report);
      })
      .catch(() => {
        /* statistika yuklanmadi: sahifa o'zi ishlayveradi */
      });
  }

  doc.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a[data-app], a[data-goal]') : null;
    // `report` keyinroq almashadi (navbat → hisoblagich): shuning uchun o'zi emas, shu paytdagi qiymati chaqiriladi
    onLinkClick(link, doc.documentElement.lang, (goal) => report(goal));
  });
}

// Testlarda (brauzersiz) faqat sof funksiyalar ishlatiladi
if (typeof document !== 'undefined') start(document);
