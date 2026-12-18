// Barcha kalkulyatorlar: hisob faqat KOD bilan, AI faqat qiymatlarni to'ldiradi.
import { BHM, CBU_RATE, MHTEKM, SRC, som } from '../legal.js';
import { missingOf, num, type Calculator, type CalcValues } from './types.js';

const ALIMENT_MIN_SHARE = 0.265; // Oila kodeksi 99-modda 2-qism: har bir bolaga MHTEKMning 26,5%idan kam emas

export const aliment: Calculator = {
  id: 'aliment',
  title: 'Aliment kalkulyatori',
  short: 'Bolalar uchun oylik aliment miqdori',
  category: 'oila',
  fields: [
    { key: 'income', label: "To'lovchining oylik daromadi", type: 'money', hint: 'Masalan: 5 000 000' },
    { key: 'children', label: 'Voyaga yetmagan bolalar soni', type: 'int', hint: '1, 2, 3…' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const income = num(v.income)!;
    const children = Math.max(1, Math.round(num(v.children)!));
    const [share, shareText] = children === 1 ? [1 / 4, '1/4'] : children === 2 ? [1 / 3, '1/3'] : [1 / 2, '1/2'];
    const byShare = income * share;
    const minimum = children * MHTEKM * ALIMENT_MIN_SHARE;
    const amount = Math.max(byShare, minimum);
    const perChild = amount / children;
    const notes = [];
    if (byShare < minimum)
      notes.push(`Daromad ulushi qonuniy eng kam miqdordan past, shuning uchun eng kam miqdor olindi: har bir bolaga ${som(MHTEKM * ALIMENT_MIN_SHARE)}.`);
    notes.push("Sud tomonlarning moddiy va oilaviy ahvolini hisobga olib ulushni kamaytirishi yoki oshirishi mumkin.");
    notes.push("Aliment da'vosi bo'yicha da'vogar davlat bojidan ozod.");
    return {
      headline: som(amount),
      headlineLabel: 'Oyiga taxminan',
      lines: [
        { label: 'Ulush', value: `${shareText} (${children} ta bola)` },
        { label: 'Daromaddan', value: som(byShare) },
        { label: 'Qonuniy eng kam miqdor', value: som(minimum) },
        { label: 'Har bir bolaga', value: som(perChild) },
      ],
      speech: `Har oy taxminan ${som(amount)} aliment to'lanadi. Bu daromadning ${shareText} qismi.`,
      sources: [SRC.oila99, SRC.pf115],
      notes,
      nextDocument: 'aliment_davo',
    };
  },
};

export const davlatBoji: Calculator = {
  id: 'davlat_boji',
  title: 'Davlat boji kalkulyatori',
  short: "Sudga da'vo berishda to'lanadigan boj (FAQAT foydalanuvchi boj, poshlina yoki sud xarajatini so'raganda)",
  category: 'sud',
  fields: [
    {
      key: 'claim',
      label: "Da'vo turi",
      type: 'select',
      options: [
        { value: 'mulkiy', label: "Pul yoki mulk undirish (qarz va h.k.)" },
        { value: 'ajrashish', label: 'Nikohdan ajratish' },
        { value: 'ajrashish_takroriy', label: 'Takroriy nikohdan ajratish' },
        { value: 'aliment', label: 'Aliment undirish' },
        { value: 'mehnat', label: "Ish haqi va mehnat nizolari (xodim tomonidan)" },
        { value: 'istemolchi', label: "Iste'molchi huquqlari" },
      ],
    },
    { key: 'amount', label: "Da'vo summasi", type: 'money', showIf: (v) => v.claim === 'mulkiy' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const claim = String(v.claim);
    const exempt: Record<string, string> = {
      aliment: "Aliment undirish bo'yicha da'vogar davlat bojidan ozod (8-modda, 1-qism, 2-band).",
      mehnat: "Ish haqi va mehnat munosabatlaridan kelib chiqqan da'volar bo'yicha xodim ozod (8-modda, 1-band).",
      istemolchi: "Iste'molchilar o'z huquqlarini himoya qilish da'volari bo'yicha ozod (8-modda, 10-band).",
    };
    if (exempt[claim])
      return {
        headline: "0 so'm",
        headlineLabel: "Davlat boji",
        lines: [{ label: 'Holat', value: 'Ozod' }],
        speech: `Bu turdagi da'vo uchun davlat boji to'lanmaydi. ${exempt[claim]}`,
        sources: [SRC.boji],
        notes: [exempt[claim]],
      };
    if (claim === 'ajrashish' || claim === 'ajrashish_takroriy') {
      const k = claim === 'ajrashish' ? 2 : 4;
      return {
        headline: som(k * BHM),
        headlineLabel: 'Davlat boji',
        lines: [{ label: 'Stavka', value: `${k} BHM (1 BHM = ${som(BHM)})` }],
        speech: `Nikohdan ajratish uchun davlat boji ${som(k * BHM)}, ya'ni ${k} ta bazaviy hisoblash miqdori.`,
        sources: [SRC.boji, SRC.pf115],
        notes: ["Agar ish doirasida mol-mulk bo'lish ham so'ralsa, mulkiy talabga alohida 4% boj hisoblanadi."],
      };
    }
    const amount = num(v.amount)!;
    const duty = Math.max(amount * 0.04, BHM);
    return {
      headline: som(duty),
      headlineLabel: 'Davlat boji',
      lines: [
        { label: "Da'vo summasi", value: som(amount) },
        { label: 'Stavka', value: "4%, kamida 1 BHM" },
        { label: 'Apellyatsiya shikoyati', value: som(duty / 2) },
      ],
      speech: `${som(amount)} lik da'vo uchun davlat boji ${som(duty)}.`,
      sources: [SRC.boji, SRC.pf115],
      notes: ["Da'vo rad etilgan qismi uchun boj mutanosib ravishda undiriladi."],
    };
  },
};

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / DAY));
const today = () => new Date().toISOString().slice(0, 10);

export const qarzFoiz: Calculator = {
  id: 'qarz_foiz',
  title: 'Kechiktirilgan qarz uchun foiz',
  short: "Qaytarilmagan pul uchun foiz (FK 327-modda)",
  category: 'qarz',
  fields: [
    { key: 'debt', label: 'Qarz summasi', type: 'money' },
    { key: 'from', label: "Qaytarish kerak bo'lgan sana", type: 'date' },
    { key: 'to', label: 'Hisob sanasi', type: 'date', optional: true, hint: "Bo'sh qolsa — bugun" },
    { key: 'rate', label: 'Yillik stavka, %', type: 'percent', optional: true, hint: 'Odatda Markaziy bank stavkasi: 14%' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const debt = num(v.debt)!;
    const to = (v.to as string) || today();
    const days = daysBetween(String(v.from), to);
    const rate = (num(v.rate) ?? CBU_RATE * 100) / 100;
    const interest = (debt * rate * days) / 360;
    return {
      headline: som(interest),
      headlineLabel: 'Foiz',
      lines: [
        { label: 'Qarz', value: som(debt) },
        { label: 'Kechikish', value: `${days} kun` },
        { label: 'Yillik stavka', value: `${(rate * 100).toFixed(1)}%` },
        { label: 'Jami talab', value: som(debt + interest) },
      ],
      speech: `${days} kunlik kechikish uchun taxminan ${som(interest)} foiz talab qilish mumkin. Qarz bilan birga jami ${som(debt + interest)}.`,
      sources: [SRC.fk327, SRC.plenum163, SRC.cbu],
      notes: [
        "Hisob: qarz × stavka × kun / 360. Shartnomada boshqa stavka bo'lsa, o'sha qo'llanadi.",
        "Stavka sifatida Markaziy bank asosiy stavkasi odatiy amaliyot; qonunda u to'g'ridan-to'g'ri nomlanmagan.",
      ],
      nextDocument: 'qarz_davo',
    };
  },
};

export const alimentPenya: Calculator = {
  id: 'aliment_penya',
  title: 'Aliment qarzi uchun penya',
  short: "Kechiktirilgan aliment uchun kunlik 0,1%",
  category: 'oila',
  fields: [
    { key: 'debt', label: "To'lanmagan aliment summasi", type: 'money' },
    { key: 'days', label: 'Kechiktirilgan kunlar', type: 'int' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const debt = num(v.debt)!;
    const days = Math.round(num(v.days)!);
    const penya = debt * 0.001 * days;
    return {
      headline: som(penya),
      headlineLabel: 'Penya',
      lines: [
        { label: 'Aliment qarzi', value: som(debt) },
        { label: 'Kechikish', value: `${days} kun × 0,1%` },
        { label: 'Jami', value: som(debt + penya) },
      ],
      speech: `${days} kunlik kechikish uchun penya ${som(penya)}. Qarz bilan jami ${som(debt + penya)}.`,
      sources: [SRC.oila142],
      notes: ["Penya qarz to'lovchining aybi bilan yuzaga kelgan bo'lsa undiriladi. Qonunda yuqori chegara yo'q."],
    };
  },
};

export const tatilPuli: Calculator = {
  id: 'tatil',
  title: "Ta'til puli kalkulyatori",
  short: "Mehnat ta'tili yoki kompensatsiya summasi",
  category: 'mehnat',
  fields: [
    { key: 'income12', label: "So'nggi 12 oydagi jami ish haqi", type: 'money', hint: 'Yoki oylik × 12' },
    { key: 'days', label: "Ta'til kunlari (kalendar)", type: 'int', optional: true, hint: 'Kamida 21 kun' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const income12 = num(v.income12)!;
    const days = Math.round(num(v.days) ?? 21);
    const sundays = Math.floor(days / 7);
    const paidDays = days - sundays;
    const daily = income12 / 12 / 25.3;
    const pay = daily * paidDays;
    return {
      headline: som(pay),
      headlineLabel: "Ta'til puli",
      lines: [
        { label: "O'rtacha kunlik", value: som(daily) },
        { label: "Haq to'lanadigan kunlar", value: `${paidDays} (${days} kundan ${sundays} yakshanba chiqarildi)` },
      ],
      speech: `${days} kunlik ta'til uchun taxminan ${som(pay)} to'lanadi.`,
      sources: [SRC.mk217],
      notes: [
        "O'rtacha kunlik = 12 oylik daromad / 12 / 25,3. Yakshanbalar haq to'lanadigan kunlarga kirmaydi.",
        "Bayram kunlari ta'til muddatiga qo'shilmaydi. Yakshanba soni taxminiy olindi.",
      ],
    };
  },
};

export const CALCULATORS: Record<string, Calculator> = Object.fromEntries(
  [aliment, davlatBoji, qarzFoiz, alimentPenya, tatilPuli].map((c) => [c.id, c]),
);

export function runCalculator(id: string, values: CalcValues) {
  const c = CALCULATORS[id];
  if (!c) return { error: `unknown calculator ${id}` };
  return c.compute(values);
}
