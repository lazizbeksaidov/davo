import type { Source } from '../legal.js';

export type FieldType = 'money' | 'int' | 'date' | 'select' | 'percent' | 'text';

export interface CalcField {
  key: string;
  label: string;
  type: FieldType;
  hint?: string;
  options?: { value: string; label: string }[];
  optional?: boolean;
  /** Faqat shu shart bajarilganda ko'rsatiladi */
  showIf?: (v: CalcValues) => boolean;
}

export type CalcValues = Record<string, string | number | undefined>;

export interface CalcResult {
  headline: string;
  headlineLabel: string;
  lines: { label: string; value: string }[];
  /** Ovoz bilan aytiladigan qisqa izoh */
  speech: string;
  sources: Source[];
  notes?: string[];
  /** Shu natijadan keyin tayyorlash mumkin bo'lgan hujjat */
  nextDocument?: string;
}

export interface Calculator {
  id: string;
  title: string;
  short: string;
  category: string;
  fields: CalcField[];
  compute(v: CalcValues): CalcResult | { missing: string[] };
}

export const num = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[\s,]/g, '').replace(/so'?m/i, ''));
  return Number.isFinite(n) ? n : undefined;
};

// ---------- sana ----------
// Sana ikki ko'rinishda keladi: YYYY-MM-DD (shakldagi maydon shunday yuboradi) va KK.OO.YYYY (odam shunday aytadi; "/" yoki "-" bilan ham).
// Date.parse ishlatilmaydi: u "05.03.2026" ni 3-may deb o'qiydi (pul noto'g'ri chiqadi), "15.03.2026" ni esa umuman o'qimaydi (NaN).
const YEAR_FIRST = /^(\d{4})([-./])(\d{1,2})\2(\d{1,2})$/;
const DAY_FIRST = /^(\d{1,2})([-./])(\d{1,2})\2(\d{4})$/;

/** Sana → shu kunning UTC yarim tuni (ms; soat mintaqasi kunni surib yubormaydi). O'qib bo'lmasa yoki bunday kun yo'q bo'lsa (30-fevral) — undefined */
export function parseDay(v: unknown): number | undefined {
  const text = String(v ?? '').trim();
  const a = YEAR_FIRST.exec(text);
  const b = a ? null : DAY_FIRST.exec(text);
  if (!a && !b) return undefined;
  const [y, m, d] = a ? [+a[1], +a[3], +a[4]] : [+b![4], +b![3], +b![1]];
  const ms = Date.UTC(y, m - 1, d);
  const back = new Date(ms);
  // Mavjud bo'lmagan sana boshqa kunga "siljib" ketadi (31.04 → 1-may): qaytib o'qilgani mos kelmasa rad etiladi
  return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? ms : undefined;
}

/** Sananing yagona ko'rinishi (YYYY-MM-DD): shakldagi sana maydoni faqat shuni ko'rsata oladi. O'qib bo'lmasa — undefined */
export const isoDay = (v: unknown): string | undefined => {
  const ms = parseDay(v);
  return ms === undefined ? undefined : new Date(ms).toISOString().slice(0, 10);
};

/**
 * Sana maydonlarini yagona ko'rinishga keltiradi: o'qilgani YYYY-MM-DD bo'ladi, o'qib bo'lmagani bo'shatiladi (to'ldirilmagan deb sanaladi).
 * Shunda ekrandagi hujjat, foiz hisobi, shakldagi sana maydoni va yuboriladigan fayl bitta sanani ko'rsatadi. Boshqa maydonlarga tegilmaydi.
 */
export function withIsoDates(fields: CalcField[], v: CalcValues): CalcValues {
  const out = { ...v };
  for (const f of fields) if (f.type === 'date' && out[f.key] !== undefined && out[f.key] !== '') out[f.key] = isoDay(out[f.key]);
  return out;
}

const NUMERIC = new Set<FieldType>(['money', 'int', 'percent']);

export function missingOf(fields: CalcField[], v: CalcValues): string[] {
  return fields
    .filter((f) => {
      if (f.showIf && !f.showIf(v)) return false;
      const x = v[f.key];
      if (x === undefined || x === '') return !f.optional;
      // Yozilgan, lekin o'qib bo'lmaydigan sana ixtiyoriy maydonda ham qayta so'raladi: uni jimgina tashlab, boshqa kun bilan hisoblab bo'lmaydi
      if (f.type === 'date') return parseDay(x) === undefined;
      return !f.optional && NUMERIC.has(f.type) && num(x) === undefined;
    })
    .map((f) => f.key);
}
