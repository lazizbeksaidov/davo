import type { Source } from '../legal.js';

export type FieldType = 'money' | 'int' | 'date' | 'select' | 'percent' | 'text';

export interface CalcField {
  key: string;
  label: string;
  type: FieldType;
  hint?: string;
  options?: { value: string; label: string }[];
  optional?: boolean;
  /** Raqamli maydonning eng kichik qiymati (standart — 0: manfiy son qabul qilinmaydi) */
  min?: number;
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
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  let s = String(v).replace(/so'?m/i, '').replace(/\s/g, '');
  // O'zbek va rus yozuvida vergul — o'nlik ajratgich: "14,5" — 14,5% (145% emas), "5000000,00" — 5 mln. Verguldan keyin 3 ta raqam — minglik ("1,000")
  s = /^-?\d+,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

// ---------- pul maydoni (ekrandagi kiritish) ----------

/** Pul maydoniga yozilgan matndan faqat so'm raqamlari: oxiridagi tiyin (",00" / ".50") tashlanadi — aks holda 5 000 000,00 → 500 000 000 */
export const moneyDigits = (text: string) => text.replace(/[.,]\d{1,2}\s*$/, '').replace(/\D/g, '');

/**
 * Raqamlarni uchtalab ajratadi. Number() ishlatilmaydi: "000000" (birinchi raqam o'chirilgan "5 000 000") "0" ga aylanib,
 * keyingi yozilgan raqam bilan "6" bo'lib qolardi — endi "000 000", ustiga 6 yozilsa "6 000 000"
 */
export const fmtMoney = (v: string) => {
  const d = v.replace(/\D/g, '');
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : '';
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
      if (!NUMERIC.has(f.type)) return false;
      const n = num(x);
      if (n === undefined) return !f.optional;
      // Yozilgan, lekin ma'nosiz son (manfiy summa yoki stavka, 0 ta bola, 2,5 ta bola, 1,5 kun) ixtiyoriy maydonda ham qayta so'raladi:
      // aks holda "-279 167 so'm" foiz yoki "1/4 (1 ta bola)" kabi bir-biriga zid natija chiqardi
      return n < (f.min ?? 0) || (f.type === 'int' && !Number.isInteger(n));
    })
    .map((f) => f.key);
}
