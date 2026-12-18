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

const NUMERIC = new Set<FieldType>(['money', 'int', 'percent']);

export function missingOf(fields: CalcField[], v: CalcValues): string[] {
  return fields.filter((f) => !f.optional && (!f.showIf || f.showIf(v)) && (v[f.key] === undefined || v[f.key] === '' || (NUMERIC.has(f.type) && num(v[f.key]) === undefined))).map((f) => f.key);
}
