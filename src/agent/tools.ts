// Agent vositalari: LLM faqat shularni chaqiradi. Hisob va hujjat KOD bilan bajariladi.
import { CALCULATORS } from '../domain/calculators/index.js';
import type { CalcValues } from '../domain/calculators/types.js';
import { DOCUMENTS } from '../domain/documents.js';
import { SERVICES } from '../domain/services.js';

export type Action =
  | { type: 'open_calculator'; id: string; values: CalcValues }
  | { type: 'draft_document'; id: string; values: CalcValues }
  | { type: 'open_service'; id: string }
  | { type: 'connect_lawyer'; area: string; summary: string };

export interface ToolSpec {
  name: Action['type'];
  description: string;
  parameters: Record<string, unknown>;
}

const allFields = () => {
  const props: Record<string, { type: 'string'; description: string }> = {};
  for (const c of [...Object.values(CALCULATORS), ...Object.values(DOCUMENTS)])
    for (const f of c.fields) props[f.key] ??= { type: 'string', description: f.label + (f.type === 'date' ? ' (YYYY-MM-DD)' : f.type === 'money' ? " (faqat raqam, so'mda)" : '') };
  return props;
};

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'open_calculator',
    description:
      "Ekranda kalkulyatorni ochadi va ma'lum qiymatlarni to'ldiradi. Hisobni KOD qiladi, natija senga qaytadi — o'zing hisoblama. " +
      Object.values(CALCULATORS).map((c) => `${c.id}: ${c.short} [maydonlar: ${c.fields.map((f) => f.key + (f.options ? '=' + f.options.map((o) => o.value).join('|') : '')).join(', ')}]`).join('; '),
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', enum: Object.keys(CALCULATORS) }, values: { type: 'object', properties: allFields() } },
      required: ['id'],
    },
  },
  {
    name: 'draft_document',
    description:
      "Ekranda hujjat (da'vo arizasi, talabnoma, pretenziya) qoralamasini ochadi va suhbatdan ma'lum maydonlarni to'ldiradi. Yetishmayotgan maydonlar ro'yxati senga qaytadi — ularni birma-bir so'ra. " +
      Object.values(DOCUMENTS).map((d) => `${d.id}: ${d.title} [${d.fields.map((f) => f.key).join(', ')}]`).join('; '),
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', enum: Object.keys(DOCUMENTS) }, values: { type: 'object', properties: allFields() } },
      required: ['id'],
    },
  },
  {
    name: 'open_service',
    description:
      'Ekranda rasmiy davlat xizmati kartasini ochadi (havola va qadamlar bilan). ' +
      Object.values(SERVICES).map((s) => `${s.id}: ${s.title} — ${s.when}`).join('; '),
    parameters: { type: 'object', properties: { id: { type: 'string', enum: Object.keys(SERVICES) } }, required: ['id'] },
  },
  {
    name: 'connect_lawyer',
    description: "Murakkab yoki individual holatda advokatga ulanish oynasini ochadi. summary — advokat uchun ish xulosasi (holat, talablar, hisob-kitob), 3-6 gap.",
    parameters: {
      type: 'object',
      properties: { area: { type: 'string', description: 'Soha: oila, qarz, mehnat, uy-joy, iste\'molchi, jinoyat, boshqa' }, summary: { type: 'string' } },
      required: ['area', 'summary'],
    },
  },
];

const clean = (v: unknown): CalcValues =>
  Object.fromEntries(Object.entries((v as CalcValues) || {}).filter(([, x]) => x !== undefined && x !== null && String(x).trim() !== ''));

/** Vositani bajaradi: UI uchun action va LLM uchun natija qaytaradi */
export function executeTool(name: string, args: Record<string, unknown>): { action?: Action; result: unknown } {
  switch (name) {
    case 'open_calculator': {
      const id = String(args.id);
      if (!CALCULATORS[id]) return { result: { error: 'Bunday kalkulyator yo\'q' } };
      const values = clean(args.values);
      const r = CALCULATORS[id].compute(values);
      const result = 'missing' in r ? { missing: r.missing.map((k) => CALCULATORS[id].fields.find((f) => f.key === k)?.label) } : { natija: r.headline, izoh: r.speech, eslatmalar: r.notes, keyingi_hujjat: r.nextDocument };
      return { action: { type: 'open_calculator', id, values }, result };
    }
    case 'draft_document': {
      const id = String(args.id);
      const doc = DOCUMENTS[id];
      if (!doc) return { result: { error: 'Bunday hujjat yo\'q' } };
      const values = clean(args.values);
      const missing = doc.fields.filter((f) => !f.optional && values[f.key] === undefined).map((f) => f.label);
      return { action: { type: 'draft_document', id, values }, result: { ochildi: doc.title, yetishmayapti: missing } };
    }
    case 'open_service': {
      const s = SERVICES[String(args.id)];
      if (!s) return { result: { error: 'Bunday xizmat yo\'q' } };
      return { action: { type: 'open_service', id: s.id }, result: { ochildi: s.title, qadamlar: s.steps } };
    }
    case 'connect_lawyer':
      return {
        action: { type: 'connect_lawyer', area: String(args.area || 'boshqa'), summary: String(args.summary || '') },
        result: { ochildi: 'Advokatga ulanish oynasi' },
      };
    default:
      return { result: { error: 'unknown tool' } };
  }
}
