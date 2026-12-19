// Tarjima qilinadigan matnlar ro'yxati (faqat lug'at yig'ish va test uchun): kalkulyator, hujjat va xizmatlardagi
// barcha yozuvlar hamda turli kiritmalar bilan hisoblangan natijalar (izohlar, qatorlar).
import { CALCULATORS } from './domain/calculators/index.js';
import type { CalcValues } from './domain/calculators/types.js';
import { DOCUMENTS } from './domain/documents.js';
import { LAW_REGIONS } from './domain/lawyers.js';
import { DISCLAIMER } from './domain/legal.js';
import { SERVICES } from './domain/services.js';
import { TERMS_SECTIONS, TERMS_TEXT } from './domain/terms.js';

const NUM = /\d+(?:[ \u00a0.,]\d+)*/g;
const key = (s: string) => s.replace(NUM, '#');

/** Natija matnlari kiritmaga qarab o'zgaradi: har bir tarmoqni qamrash uchun namunalar */
const SAMPLES: Record<string, CalcValues[]> = {
  aliment: [{ income: 5_000_000, children: 1 }, { income: 5_000_000, children: 2 }, { income: 5_000_000, children: 4 }, { income: 900_000, children: 2 }],
  davlat_boji: ['mulkiy', 'ajrashish', 'ajrashish_takroriy', 'aliment', 'mehnat', 'istemolchi'].flatMap((claim) => [{ claim, amount: 50_000_000 }, { claim, amount: 1_000_000 }, { claim }]),
  qarz_foiz: [{ debt: 10_000_000, from: '2026-01-10' }, { debt: 10_000_000, from: '2026-01-10', to: '2026-06-10' }, { debt: 10_000_000, from: '2026-01-10', to: '2026-06-10', rate: 20 }, { debt: 10_000_000, from: '2027-06-10', to: '2026-06-10' }],
  aliment_penya: [{ debt: 3_000_000, days: 45 }],
  tatil: [
    { salary: 5_060_000 }, { salary: 5_060_000, days: 21 }, { salary: 5_060_000, days: 10 }, { mode: 'pay', salary: 5_060_000, days: 21, start: '2027-03-01' }, { mode: 'pay', salary: 5_060_000, days: 21, start: '2027-01-04' },
    { mode: 'comp', salary: 5_060_000, work_start: '2026-01-10', work_end: '2026-07-24' }, { mode: 'comp', salary: 5_060_000, work_start: '2026-01-10', work_end: '2026-07-24', used: 21 }, { mode: 'comp', salary: 5_060_000, work_start: '2024-03-01', work_end: '2026-08-31' },
    { mode: 'comp', salary: 5_060_000, work_start: '2025-01-01', work_end: '2025-12-31', used: 21 }, { mode: 'comp', salary: 5_060_000, work_start: '2026-01-10', work_end: '2026-03-10' },
    { mode: 'days' }, { mode: 'days', under18: 'yes' }, { mode: 'days', disability: 'yes' }, { mode: 'days', service_years: 12, kids: 'yes' }, { mode: 'days', service_years: 30 },
  ],
};

/** Kodda o'zgaruvchi orqali t() ga uzatiladigan yozuvlar (plitka nomlari, oyna turlari) */
const EXTRA = [
  'Qarz foizi', 'Kechiktirilgan qarz', 'Davlat boji', 'Sudga ariza berish', 'Aliment qarzi penyasi', 'Kechikkan har kun uchun 0,1%', 'Ta’til', 'Puli, kompensatsiya, kunlar',
  'Aliment undirish', 'Qarzni undirish', 'Ish haqini talab qilish', 'Ijara garovini qaytarish', 'Sotuvchiga shikoyat',
  'Kalkulyator', 'Hujjat', 'Rasmiy xizmat', 'Advokat', "Qo'llanma", 'Hujjat tahlili', "Yana 5 ta ma'lumot kerak", 'Sinovda',
  "Sudga da'vo ariza", 'Har qanday vaziyat uchun AI tuzadi', 'Stenogramma', 'Audio yozuvni matnga aylantiradi',
  "Juda qisqa. Vaziyatni to'liqroq yozing yoki uzunroq yozuv yuklang.", 'Fayl 4 MB dan katta. Qisqaroq yozuv tanlang.', "Yozuv 10 daqiqadan uzun. Hozircha 10 daqiqagacha bo'lgan yozuvni yuklang.", 'Bu turdagi fayl qabul qilinmaydi. MP3, M4A, OGG yoki WAV yuklang.',
  "Bu vaziyat bo'yicha da'vo ariza tuzib bo'lmadi. Aniqroq yozing.", 'Bu vosita hali ishlab chiqilmoqda.', 'Avval Telegram orqali kiring.', "Bajarib bo'lmadi. Qayta urinib ko'ring.", "Nusxalab bo'lmadi. Matnni belgilab, qo'lda nusxalang.",
];

export function collectKeys(): string[] {
  const out = new Set<string>();
  // Faqat raqam va belgilardan iborat qiymat ("01.05.2027, 09.05.2027") tarjima qilinmaydi
  const add = (s: unknown) => typeof s === 'string' && /\p{L}/u.test(s) && out.add(key(s));
  EXTRA.forEach(add);
  LAW_REGIONS.forEach(add);
  add(DISCLAIMER);
  for (const c of Object.values(CALCULATORS)) {
    add(c.title);
    for (const f of c.fields) {
      add(f.label);
      add(f.hint);
      f.options?.forEach((o) => add(o.label));
    }
    for (const v of SAMPLES[c.id] ?? []) {
      const r = c.compute(v);
      if ('missing' in r) continue;
      add(r.headline);
      add(r.headlineLabel);
      r.lines.forEach((l) => (add(l.label), add(l.value)));
      r.notes?.forEach(add);
      r.sources.forEach((s) => add(s.title));
    }
  }
  for (const d of Object.values(DOCUMENTS)) {
    add(d.title);
    for (const f of d.fields) {
      add(f.label);
      add(f.hint);
      f.options?.forEach((o) => add(o.label));
    }
    d.render({}).assumes?.forEach(add);
  }
  Object.values(TERMS_TEXT).forEach(add);
  for (const s of TERMS_SECTIONS) {
    add(s.title);
    s.items.forEach(add);
  }
  for (const s of Object.values(SERVICES)) {
    add(s.title);
    add(s.org);
    add(s.when);
    s.steps.forEach(add);
  }
  return [...out];
}
