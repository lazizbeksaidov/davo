// Qadam-baqadam qo'llanma: tuzilishi, model javobini tekshirish va matnga aylantirish (bot uchun).
import type { Lang } from './lang.js';

export interface GuideStep {
  title: string;
  detail: string;
}
export interface GuideSource {
  title: string;
  url: string;
}
export interface Guide {
  summary: string;
  steps: GuideStep[];
  documents: string[];
  where?: string;
  deadline?: string;
  basis: string[];
  conclusion?: string;
  /** Qidiruvda topilgan rasmiy manbalar: bor bo'lsa, javob ular bilan solishtirilgan */
  sources: GuideSource[];
  /** «Qonuniy asos»da tilga olingan kodeks va qonunlarning lex.uz'dagi matni (qidiruv natijasiga bog'liq emas) */
  acts?: GuideSource[];
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\*\*/g, '').trim().slice(0, max) : '');
const list = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v.map((x) => str(x, len)).filter(Boolean).slice(0, max) : []);

/** Model qaytargan matndan JSON'ni ajratib, maydonlarni tozalaydi. Yaroqsiz bo'lsa null. */
export function parseGuide(raw: string): Guide | null {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw.slice(a, b + 1));
  } catch {
    return null;
  }
  const steps = (Array.isArray(j.steps) ? j.steps : [])
    .map((s) => ({ title: str((s as GuideStep)?.title, 120), detail: str((s as GuideStep)?.detail, 700) }))
    .filter((s) => s.title || s.detail)
    .slice(0, 7);
  const summary = str(j.summary, 700);
  if (!steps.length || !summary) return null;
  return {
    summary,
    steps,
    documents: list(j.documents, 8, 200),
    where: str(j.where, 300) || undefined,
    deadline: str(j.deadline, 300) || undefined,
    basis: list(j.basis, 6, 300),
    conclusion: str(j.conclusion, 400) || undefined,
    sources: [],
  };
}

export const GUIDE_LABELS: Record<Lang, { kind: string; steps: string; documents: string; where: string; deadline: string; basis: string; sources: string; conclusion: string; loading: string; loadingHint: string; failed: string; retry: string; notice: string; checked: string; acts: string }> = {
  uz: {
    kind: "Qo'llanma",
    steps: 'Nima qilish kerak',
    documents: 'Kerakli hujjatlar',
    where: 'Qayerga murojaat qilinadi',
    deadline: 'Muddat',
    basis: 'Qonuniy asos',
    sources: 'Manbalar',
    conclusion: 'Xulosa',
    loading: "Qo'llanma tayyorlanyapti",
    loadingHint: "lex.uz'dan amaldagi qonunni tekshiryapman. 10–30 soniya.",
    failed: "Qo'llanmani tayyorlab bo'lmadi.",
    retry: 'Qayta urinish',
    notice: "Bu ma'lumot uchun, yuridik maslahat emas. Muhim qadamdan oldin manbani oching yoki advokat bilan tekshiring.",
    checked: 'Rasmiy manbalar bilan solishtirildi',
    acts: 'Qonun matni — lex.uz',
  },
  ru: {
    kind: 'Инструкция',
    steps: 'Что делать',
    documents: 'Какие документы нужны',
    where: 'Куда обращаться',
    deadline: 'Срок',
    basis: 'Правовое основание',
    sources: 'Источники',
    conclusion: 'Вывод',
    loading: 'Готовлю инструкцию',
    loadingHint: 'Сверяю с действующим законом на lex.uz. 10–30 секунд.',
    failed: 'Не удалось подготовить инструкцию.',
    retry: 'Повторить',
    notice: 'Это справочная информация, а не юридическая консультация. Перед важным шагом откройте источник или проверьте у адвоката.',
    checked: 'Сверено с официальными источниками',
    acts: 'Текст закона — lex.uz',
  },
  en: {
    kind: 'Guide',
    steps: 'What to do',
    documents: 'Documents you need',
    where: 'Where to apply',
    deadline: 'Deadline',
    basis: 'Legal basis',
    sources: 'Sources',
    conclusion: 'Bottom line',
    loading: 'Preparing your guide',
    loadingHint: 'Checking the law in force on lex.uz. 10–30 seconds.',
    failed: 'Could not prepare the guide.',
    retry: 'Try again',
    notice: 'This is information, not legal advice. Before an important step, open the source or check with a lawyer.',
    checked: 'Checked against official sources',
    acts: 'Text of the law — lex.uz',
  },
};

/** Oddiy matn ko'rinishi (Telegram bot uchun) */
export function guideToText(title: string, g: Guide, lang: Lang): string {
  const L = GUIDE_LABELS[lang];
  const out = [title.toUpperCase(), '', g.summary, '', `${L.steps}:`, ...g.steps.map((s, i) => `${i + 1}. ${s.title}${s.detail ? ` — ${s.detail}` : ''}`)];
  if (g.documents.length) out.push('', `${L.documents}:`, ...g.documents.map((d) => `• ${d}`));
  if (g.where) out.push('', `${L.where}: ${g.where}`);
  if (g.deadline) out.push(`${L.deadline}: ${g.deadline}`);
  if (g.basis.length) out.push('', `${L.basis}:`, ...g.basis.map((b) => `• ${b}`));
  if (g.conclusion) out.push('', `${L.conclusion}: ${g.conclusion}`);
  if (g.sources.length) out.push('', `${L.sources}:`, ...g.sources.map((s) => `• ${s.title}: ${s.url}`));
  const acts = (g.acts ?? []).filter((a) => !g.sources.some((s) => s.url === a.url));
  if (acts.length) out.push('', `${L.acts}:`, ...acts.map((a) => `• ${a.title}: ${a.url}`));
  return out.join('\n').slice(0, 3900);
}
