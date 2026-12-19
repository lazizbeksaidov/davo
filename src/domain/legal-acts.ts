// Asosiy kodeks va qonunlarning lex.uz'dagi manzillari: qo'llanmada tilga olingan hujjatga to'g'ridan-to'g'ri havola beriladi.
// Har bir raqam 19.12.2026 da lex.uz'da ochib tekshirilgan (sahifa sarlavhasi hujjat nomiga mos keladi).
// lex.uz qoidasi: /docs/-RAQAM — lotin yozuvidagi o'zbekcha matn; ruscha matnning raqami boshqa (/ru/docs/RAQAM).
import type { Lang } from './lang.js';

interface Act {
  uz: string;
  ru: string;
  en: string;
  doc: number;
  ruDoc?: number;
  /** Kichik harfga o'tkazilgan va tutuq belgilari bir xillashtirilgan matnda qidiriladi */
  match: RegExp;
}

const CIVIL_2 = { doc: 180552, ruDoc: 180550 }; // Fuqarolik kodeksining ikkinchi qismi: 386-moddadan boshlab

// Tartib muhim emas: har bir ifoda faqat o'z hujjatiga mos (masalan, «jinoyat kodeksi» «jinoyat-protsessual kodeksi» ichida uchramaydi)
const ACTS: Act[] = [
  { uz: 'Konstitutsiya', ru: 'Конституция', en: 'Constitution', doc: 6445145, ruDoc: 6445147, match: /konstitutsiya|конституци|constitution/ },
  { uz: 'Jinoyat-protsessual kodeksi', ru: 'Уголовно-процессуальный кодекс', en: 'Criminal Procedure Code', doc: 111460, ruDoc: 111463, match: /jinoyat[- ]protsessual|жиноят[- ]процессуал|уголовно[- ]процессуальн|criminal procedure|(^|[^a-z])jpk([^a-z]|$)|(^|[^а-яё])упк([^а-яё]|$)/ },
  { uz: 'Jinoyat kodeksi', ru: 'Уголовный кодекс', en: 'Criminal Code', doc: 111453, ruDoc: 111457, match: /jinoyat kodeksi|жиноят кодекси|уголовн[а-яё]* кодекс|criminal code/ },
  { uz: "Ma'muriy javobgarlik to'g'risidagi kodeks", ru: 'Кодекс об административной ответственности', en: 'Code of Administrative Liability', doc: 97664, ruDoc: 97661, match: /ma'muriy javobgarlik|маъмурий жавобгарлик|административн[а-яё]* ответственност|administrative (liability|responsibility|offen[cs]es)|(^|[^a-z])mjtk([^a-z]|$)|(^|[^а-яё])коао([^а-яё]|$)/ },
  { uz: 'Fuqarolik protsessual kodeksi', ru: 'Гражданский процессуальный кодекс', en: 'Civil Procedure Code', doc: 3517337, ruDoc: 3517334, match: /fuqarolik[- ]protsessual|фуқаролик[- ]процессуал|гражданск[а-яё]* процессуальн|civil procedure|(^|[^a-z])fpk([^a-z]|$)|(^|[^а-яё])гпк([^а-яё]|$)/ },
  { uz: 'Fuqarolik kodeksi', ru: 'Гражданский кодекс', en: 'Civil Code', doc: 111189, ruDoc: 111181, match: /fuqarolik kodeksi|фуқаролик кодекси|гражданск[а-яё]* кодекс|civil code/ },
  { uz: 'Oila kodeksi', ru: 'Семейный кодекс', en: 'Family Code', doc: 104720, ruDoc: 104723, match: /oila kodeksi|оила кодекси|семейн[а-яё]* кодекс|family code/ },
  { uz: 'Mehnat kodeksi', ru: 'Трудовой кодекс', en: 'Labour Code', doc: 6257288, ruDoc: 6257291, match: /mehnat kodeksi|меҳнат кодекси|трудов[а-яё]* кодекс|labou?r code/ },
  { uz: 'Uy-joy kodeksi', ru: 'Жилищный кодекс', en: 'Housing Code', doc: 106136, ruDoc: 106134, match: /uy-joy kodeksi|уй-жой кодекси|жилищн[а-яё]* кодекс|housing code/ },
  { uz: 'Soliq kodeksi', ru: 'Налоговый кодекс', en: 'Tax Code', doc: 4674902, ruDoc: 4674893, match: /soliq kodeksi|солиқ кодекси|налогов[а-яё]* кодекс|tax code/ },
  { uz: 'Yer kodeksi', ru: 'Земельный кодекс', en: 'Land Code', doc: 152653, ruDoc: 149947, match: /(^|[^a-z])yer kodeksi|(^|[^а-яёўқғҳ])ер кодекси|земельн[а-яё]* кодекс|land code/ },
  { uz: "Ma'muriy sud ishlarini yuritish to'g'risidagi kodeks", ru: 'Кодекс об административном судопроизводстве', en: 'Code of Administrative Court Procedure', doc: 3527353, ruDoc: 3527365, match: /ma'muriy sud ishlarini yuritish|маъмурий суд ишларини юритиш|административн[а-яё]* судопроизводств|administrative (court )?procedure/ },
  { uz: 'Iqtisodiy protsessual kodeks', ru: 'Экономический процессуальный кодекс', en: 'Economic Procedure Code', doc: 3523891, ruDoc: 3523895, match: /iqtisodiy protsessual|иқтисодий процессуал|экономическ[а-яё]* процессуальн|economic procedure/ },
  { uz: "«Jismoniy va yuridik shaxslarning murojaatlari to'g'risida»gi Qonun", ru: 'Закон «Об обращениях физических и юридических лиц»', en: 'Law on Appeals of Individuals and Legal Entities', doc: 3336169, ruDoc: 3336171, match: /shaxslarning murojaatlari to'g'risida|шахсларнинг мурожаатлари тўғрисида|об обращениях физических|appeals of (individuals|natural persons)/ },
  { uz: "«Ichki ishlar organlari to'g'risida»gi Qonun", ru: 'Закон «Об органах внутренних дел»', en: 'Law on Internal Affairs Bodies', doc: 3027843, ruDoc: 3027845, match: /ichki ishlar organlari to'g'risida|ички ишлар органлари тўғрисида|об органах внутренних дел|internal affairs bodies/ },
  { uz: "«Advokatura to'g'risida»gi Qonun", ru: 'Закон «Об адвокатуре»', en: 'Law on Advocacy', doc: 54503, ruDoc: 58372, match: /advokatura to'g'risida|адвокатура тўғрисида|об адвокатуре|law on advocacy/ },
  { uz: "«Davlat boji to'g'risida»gi Qonun", ru: 'Закон «О государственной пошлине»', en: 'Law on State Duty', doc: 4680944, ruDoc: 4680955, match: /davlat boji to'g'risida|давлат божи тўғрисида|о государственной пошлине|law on state duty/ },
];

/** Tutuq belgisining barcha ko'rinishlari bitta belgiga keltiriladi: o‘ o’ oʻ o` → o' */
const normalize = (s: string) => s.toLowerCase().replace(/[\u2018\u2019\u02bb\u02bc\u0060\u00b4]/g, "'");

const url = (doc: number, ruDoc: number | undefined, lang: Lang) => (lang === 'ru' && ruDoc ? `https://lex.uz/ru/docs/${ruDoc}` : `https://lex.uz/docs/-${doc}`);

/** Satrda tilga olingan birinchi modda raqami (Fuqarolik kodeksining qaysi qismi ekanini bilish uchun) */
const firstArticle = (line: string) => {
  const m = /(\d{1,4})(?:\s*[-‑–]?\s*)(?:modda|модда|стать|st\.|ст\.)|(?:стать[а-яё]*|ст\.|article|art\.)\s*(\d{1,4})/.exec(line);
  return m ? Number(m[1] ?? m[2]) : undefined;
};

/**
 * «Qonuniy asos» satrlarida tilga olingan hujjatlarga lex.uz havolalari. Tanilmagan hujjat uchun havola berilmaydi —
 * noto'g'ri manzildan ko'ra havolasiz qolgani yaxshi.
 */
export function linkActs(basis: string[], lang: Lang): { title: string; url: string }[] {
  const out: { title: string; url: string }[] = [];
  for (const raw of basis) {
    const line = normalize(raw);
    for (const act of ACTS) {
      if (!act.match.test(line)) continue;
      const second = act.doc === 111189 && (firstArticle(line) ?? 0) >= 386;
      const link = second ? url(CIVIL_2.doc, CIVIL_2.ruDoc, lang) : url(act.doc, act.ruDoc, lang);
      if (!out.some((o) => o.url === link)) out.push({ title: act[lang], url: link });
    }
  }
  return out.slice(0, 5);
}
