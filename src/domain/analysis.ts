// Hujjat tahlili (shartnoma, sud yoki MIB xati, talabnoma): tuzilishi, model javobini tekshirish,
// bepul ko'rinish (qulflangan qismlar) va matnga aylantirish (bot uchun).
import type { Lang } from './lang.js';

export type RiskLevel = 'high' | 'medium' | 'low';
export interface Risk {
  level: RiskLevel;
  title: string;
  /** Bepul tarifda birinchisidan boshqalarida bo'lmaydi (qulflangan) */
  detail?: string;
}
export interface Analysis {
  docType: string;
  summary: string;
  facts: { label: string; value: string }[];
  risks: Risk[];
  missing: string[];
  advice: string[];
  /** Bepul tarifda yashirilgan bandlar soni; obunada bo'lmaydi */
  locked?: { risks: number; missing: number; advice: number };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\*\*/g, '').trim().slice(0, max) : '');
const list = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v.map((x) => str(x, len)).filter(Boolean).slice(0, max) : []);
const level = (v: unknown): RiskLevel => (v === 'high' || v === 'low' ? v : 'medium');

/** Model javobidan JSON'ni ajratadi. 'not_document' — bu hujjat emas yoki o'qib bo'lmadi. Yaroqsiz bo'lsa null. */
export function parseAnalysis(raw: string): Analysis | 'not_document' | null {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw.slice(a, b + 1));
  } catch {
    return null;
  }
  if (j.is_document === false) return 'not_document';
  const summary = str(j.summary, 700);
  const docType = str(j.doc_type, 80);
  if (!summary || !docType) return null;
  const order: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };
  return {
    docType,
    summary,
    facts: (Array.isArray(j.facts) ? j.facts : [])
      .map((f) => ({ label: str((f as { label?: unknown })?.label, 40), value: str((f as { value?: unknown })?.value, 160) }))
      .filter((f) => f.label && f.value)
      .slice(0, 6),
    risks: (Array.isArray(j.risks) ? j.risks : [])
      .map((r) => ({ level: level((r as Risk)?.level), title: str((r as Risk)?.title, 110), detail: str((r as Risk)?.detail, 500) }))
      .filter((r) => r.title)
      .sort((x, y) => order[x.level] - order[y.level])
      .slice(0, 6),
    missing: list(j.missing, 5, 220),
    advice: list(j.advice, 5, 300),
  };
}

/** Bepul ko'rinish: xulosa, asosiy ma'lumotlar, barcha xavflarning nomi va birinchisining izohi. Qolgani — obunada. */
export function lockAnalysis(a: Analysis): Analysis {
  return {
    ...a,
    risks: a.risks.map((r, i) => (i === 0 ? r : { level: r.level, title: r.title })),
    missing: [],
    advice: [],
    locked: { risks: Math.max(0, a.risks.length - 1), missing: a.missing.length, advice: a.advice.length },
  };
}
export const lockedCount = (a: Analysis) => (a.locked ? a.locked.risks + a.locked.missing + a.locked.advice : 0);
/** Ruscha son shakli: 1 пункт, 3 пункта, 5 пунктов (11–14 — har doim «пунктов») */
const ruForm = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

type Labels = { kind: string; upload: string; uploadHint: string; choose: string; paste: string; pastePlaceholder: string; send: string; privacy: string; loading: string; loadingHint: string; facts: string; risks: string; missing: string; advice: string; level: Record<RiskLevel, string>; noRisks: string; lockedTitle: string; lockedHint: (n: number) => string; unlock: string; another: string; ask: string; notice: string; errors: Record<string, string>; said: (t: string) => string };
export const ANALYSIS_LABELS: Record<Lang, Labels> = {
  uz: {
    kind: 'Hujjat tahlili',
    upload: 'Hujjatni yuklang',
    uploadHint: 'Shartnoma, sud yoki MIB xati, talabnoma, buyruq. Rasm (4 MB gacha) yoki PDF (1,5 MB va 20 sahifagacha).',
    choose: 'Rasm yoki PDF tanlash',
    paste: "Yoki matnni qo'ying",
    pastePlaceholder: 'Hujjat matnini shu yerga joylang',
    send: 'Tahlil qilish',
    privacy: "Hujjat tahlil uchun AI xizmatiga yuboriladi va Davo serverida saqlanmaydi. Pasport yoki karta ma'lumoti bo'lsa, ustini yopib yuboring.",
    loading: 'Hujjatni o‘qiyapman',
    loadingHint: 'Shartlar va xavflarni tekshiryapman. 10–30 soniya.',
    facts: 'Asosiy ma’lumotlar',
    risks: 'Xavfli joylar',
    missing: 'Hujjatda yetishmaydi',
    advice: 'Nima qilish kerak',
    level: { high: 'Jiddiy', medium: 'O‘rtacha', low: 'Kichik' },
    noRisks: 'Jiddiy xavf topilmadi.',
    lockedTitle: 'To‘liq tahlil — Davo PRO',
    lockedHint: (n) => `Yana ${n} ta band yopiq: xavflarning izohi, yetishmayotgan shartlar va nima qilish kerakligi.`,
    unlock: 'Obunani yoqish',
    another: 'Boshqa hujjat',
    ask: 'Shu hujjat bo‘yicha savol berish',
    notice: 'Bu dastlabki tahlil, yuridik maslahat emas. Imzolashdan yoki javob berishdan oldin advokat bilan tekshiring.',
    errors: {
      not_document: 'Bu hujjatga o‘xshamadi yoki matnni o‘qib bo‘lmadi. Aniqroq rasm yoki hujjatning to‘liq matnini yuboring.',
      size: 'Fayl 4 MB dan katta. Kichikroq rasm yoki PDF tanlang.',
      type: 'Faqat rasm (JPG, PNG) yoki PDF qabul qilinadi.',
      rate: 'Juda ko‘p urinish. Bir necha daqiqadan keyin qayta urinib ko‘ring.',
      pdf_size: 'PDF fayl 1,5 MB dan katta. Kichikroq PDF yoki sahifalarning rasmini yuboring.',
      pdf_pages: 'PDF 20 sahifadan ko‘p. Eng muhim sahifalarning rasmini yoki qisqaroq PDF yuboring.',
      daily: 'Bugun hujjat tahlilidan juda ko‘p foydalanildi va kunlik chegara tugadi. Ertaga yana ishlaydi.',
      address: 'Tizimga kirmasdan beriladigan bugungi bepul tahlillar tugadi. Telegram orqali kiring yoki ertaga urinib ko‘ring.',
      short: 'Matn juda qisqa. Hujjatni to‘liq qo‘ying.',
      failed: 'Tahlil qilib bo‘lmadi. Qayta urinib ko‘ring.',
    },
    said: (t) => `Hujjatni ko‘rib chiqdim: ${t}`,
  },
  ru: {
    kind: 'Анализ документа',
    upload: 'Загрузите документ',
    uploadHint: 'Договор, письмо суда или БПИ, претензия, приказ. Фото (до 4 МБ) или PDF (до 1,5 МБ и 20 страниц).',
    choose: 'Выбрать фото или PDF',
    paste: 'Или вставьте текст',
    pastePlaceholder: 'Вставьте текст документа сюда',
    send: 'Проанализировать',
    privacy: 'Документ отправляется в AI-сервис для анализа и не хранится на сервере Davo. Если есть паспортные или карточные данные, закройте их.',
    loading: 'Читаю документ',
    loadingHint: 'Проверяю условия и риски. 10–30 секунд.',
    facts: 'Главное',
    risks: 'Опасные места',
    missing: 'Чего не хватает',
    advice: 'Что делать',
    level: { high: 'Серьёзно', medium: 'Средне', low: 'Незначительно' },
    noRisks: 'Серьёзных рисков не найдено.',
    lockedTitle: 'Полный анализ — Davo PRO',
    lockedHint: (n) => `Ещё ${n} ${ruForm(n, 'пункт закрыт', 'пункта закрыто', 'пунктов закрыто')}: объяснение рисков, недостающие условия и что делать.`,
    unlock: 'Оформить подписку',
    another: 'Другой документ',
    ask: 'Задать вопрос по документу',
    notice: 'Это предварительный анализ, а не юридическая консультация. Перед подписанием или ответом проверьте у адвоката.',
    errors: {
      not_document: 'Это не похоже на документ, или текст не читается. Отправьте более чёткое фото или полный текст документа.',
      size: 'Файл больше 4 МБ. Выберите фото или PDF поменьше.',
      type: 'Принимаются только фото (JPG, PNG) или PDF.',
      rate: 'Слишком много попыток. Повторите через несколько минут.',
      pdf_size: 'PDF больше 1,5 МБ. Отправьте PDF поменьше или фото страниц.',
      pdf_pages: 'В PDF больше 20 страниц. Отправьте фото самых важных страниц или более короткий PDF.',
      daily: 'Сегодня анализом документов пользовались очень много, и дневной лимит исчерпан. Завтра он снова заработает.',
      address: 'Бесплатные анализы без входа на сегодня закончились. Войдите через Telegram или попробуйте завтра.',
      short: 'Текст слишком короткий. Вставьте документ полностью.',
      failed: 'Не удалось проанализировать. Попробуйте ещё раз.',
    },
    said: (t) => `Я посмотрел документ: ${t}`,
  },
  en: {
    kind: 'Document check',
    upload: 'Upload a document',
    uploadHint: 'A contract, a court or enforcement letter, a claim, an order. A photo (up to 4 MB) or a PDF (up to 1.5 MB and 20 pages).',
    choose: 'Choose a photo or PDF',
    paste: 'Or paste the text',
    pastePlaceholder: 'Paste the document text here',
    send: 'Analyse',
    privacy: 'The document is sent to an AI service for analysis and is not stored on Davo servers. Cover passport or card details before sending.',
    loading: 'Reading the document',
    loadingHint: 'Checking the terms and risks. 10–30 seconds.',
    facts: 'Key facts',
    risks: 'Risky points',
    missing: 'What is missing',
    advice: 'What to do',
    level: { high: 'Serious', medium: 'Medium', low: 'Minor' },
    noRisks: 'No serious risks found.',
    lockedTitle: 'Full analysis — Davo PRO',
    lockedHint: (n) => `${n} more ${n === 1 ? 'item is' : 'items are'} locked: risk explanations, missing terms and what to do.`,
    unlock: 'Subscribe',
    another: 'Another document',
    ask: 'Ask about this document',
    notice: 'This is a preliminary analysis, not legal advice. Check with a lawyer before you sign or reply.',
    errors: {
      not_document: 'This does not look like a document, or the text is unreadable. Send a clearer photo or the full text of the document.',
      size: 'The file is larger than 4 MB. Choose a smaller photo or PDF.',
      type: 'Only photos (JPG, PNG) or PDF are accepted.',
      rate: 'Too many attempts. Try again in a few minutes.',
      pdf_size: 'The PDF is larger than 1.5 MB. Send a smaller PDF or photos of the pages.',
      pdf_pages: 'The PDF has more than 20 pages. Send photos of the most important pages or a shorter PDF.',
      daily: 'Document checks were used a lot today and the daily limit is reached. It will work again tomorrow.',
      address: 'Free document checks without signing in are used up for today. Sign in with Telegram or try again tomorrow.',
      short: 'The text is too short. Paste the whole document.',
      failed: 'Could not analyse it. Try again.',
    },
    said: (t) => `I have looked at the document: ${t}`,
  },
};

const DOT: Record<RiskLevel, string> = { high: '🔴', medium: '🟡', low: '🟢' };

/** Oddiy matn ko'rinishi (Telegram bot uchun) */
export function analysisToText(a: Analysis, lang: Lang): string {
  const L = ANALYSIS_LABELS[lang];
  const out = [a.docType.toUpperCase(), '', a.summary];
  if (a.facts.length) out.push('', `${L.facts}:`, ...a.facts.map((f) => `• ${f.label}: ${f.value}`));
  out.push('', `${L.risks}:`, ...(a.risks.length ? a.risks.map((r) => `${DOT[r.level]} ${r.title}${r.detail ? ` — ${r.detail}` : a.locked ? ' 🔒' : ''}`) : [L.noRisks]));
  if (a.missing.length) out.push('', `${L.missing}:`, ...a.missing.map((m) => `• ${m}`));
  if (a.advice.length) out.push('', `${L.advice}:`, ...a.advice.map((m, i) => `${i + 1}. ${m}`));
  const n = lockedCount(a);
  if (n) out.push('', `🔒 ${L.lockedTitle}. ${L.lockedHint(n)}`);
  // Telegram xabari 4096 belgigacha. Uzun tahlil butun qatorda kesiladi, ogohlantirish esa har doim oxirida qoladi
  const room = 3900 - L.notice.length - 2;
  const body = out.join('\n');
  const cut = body.lastIndexOf('\n', room);
  return `${body.length > room ? `${body.slice(0, cut > 0 ? cut : room)}\n…` : body}\n\n${L.notice}`;
}
