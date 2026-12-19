// Ta'til kalkulyatori: ta'til puli, bo'shaganda kompensatsiya (yoki ushlab qolish) va necha kun ta'til tegishli.
// Qoidalar lex.uz'dagi amaldagi Mehnat kodeksi (2025-yil 14-fevraldagi o'zgarishlar bilan) va VM 758-son qaroriga
// solishtirilgan; har bir qoida yonida moddasi yozilgan. Hisob faqat shu yerda — AI raqam o'ylab topmaydi.
import { SRC, som } from '../legal.js';
import { missingOf, num, parseDay, type CalcResult, type Calculator, type CalcValues } from './types.js';

// Sana o'qish barcha kalkulyatorlar uchun bitta joyda (types.ts): YYYY-MM-DD ham, KK.OO.YYYY ham
export { parseDay };

export const AVG_WORK_DAYS = 25.3; // MK 257: ish kunlarining o'rtacha oylik soni
export const MIN_LEAVE = 21; // MK 217: eng kam yillik ta'til, kalendar kun
const EXTENDED_LEAVE = 30; // MK 218: 18 yoshgacha va I–II guruh nogironligi bo'lganlar
const MAX_LEAVE = 56; // MK 222: bir ish yilidagi ta'tillar jami
const DAY = 86_400_000;

// MK 208: ishlanmaydigan bayram kunlari (oy-kun). Ro'za va Qurbon hayitining birinchi kuni ham bayram,
// lekin sanasi har yili alohida e'lon qilinadi — shuning uchun bu ro'yxatda yo'q va natijada eslatiladi.
const HOLIDAYS = new Set(['01-01', '03-08', '03-21', '05-09', '09-01', '10-01', '12-08']);

// ---------- sana yordamchilari (UTC: soat mintaqasi kunni surib yubormasin) ----------

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const showDay = (ms: number) => iso(ms).split('-').reverse().join('.');
const isHoliday = (ms: number) => HOLIDAYS.has(iso(ms).slice(5));
const isSunday = (ms: number) => new Date(ms).getUTCDay() === 0;

/** Sanaga n oy qo'shadi; kun mos kelmasa oyning oxirgi kuniga tushadi (31-yanvar + 1 oy = 28-fevral) */
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d.getUTCDate(), last));
}

/** MK 224: 0,5 va undan katta kasr bir kun deb yaxlitlanadi, kichigi tashlanadi */
export const roundDays = (x: number) => Math.floor(x + 0.5);

// ---------- sof hisoblar (test qilinadi) ----------

/**
 * Ta'til davri: kalendar kunlar sanaladi, bayramlar ta'til muddatiga kirmaydi (MK 221) — ta'til shuncha uzayadi.
 * Haq to'lanadigan kunlar: yakshanba va bayramlardan tashqari (MK 233, VM 758-son qarori 5-ilova 8-band).
 */
export function leavePeriod(start: number, days: number): { end: number; paid: number; sundays: number; holidays: number[] } {
  let d = start;
  let counted = 0;
  let paid = 0;
  let sundays = 0;
  const holidays: number[] = [];
  while (counted < days) {
    if (isHoliday(d)) holidays.push(d);
    else {
      counted++;
      if (isSunday(d)) sundays++;
      else paid++;
    }
    d += DAY;
  }
  return { end: d - DAY, paid, sundays, holidays };
}

/**
 * Joriy ish yilida ishlab berilgan oylar (MK 224, 225): ish yili ishga kirgan kundan boshlanadi;
 * to'liq oylardan ortgan 15 va undan ko'p kalendar kun bir oy deb olinadi, 15 dan kami hisobga olinmaydi.
 */
export function monthsWorked(start: number, end: number): { months: number; yearStart: number; full: number; extraDays: number } {
  const after = end + DAY; // oxirgi ish kuni ham kiradi
  let total = 0;
  while (total < 1200 && addMonths(start, total + 1) <= after) total++;
  let years = Math.floor(total / 12);
  // Aynan to'liq yil tugagan kuni bo'shasa — hisob shu tugagan yil uchun
  if (years > 0 && total % 12 === 0 && addMonths(start, total) === after) years--;
  const yearStart = addMonths(start, years * 12);
  const full = total - years * 12;
  const extraDays = Math.round((after - addMonths(start, total)) / DAY);
  return { months: Math.min(12, full + (extraDays >= 15 ? 1 : 0)), yearStart, full, extraDays };
}

type Mode = 'pay' | 'comp' | 'days';
const modeOf = (v: CalcValues): Mode => (v.mode === 'comp' || v.mode === 'days' ? v.mode : 'pay');
const yes = (x: unknown) => x === 'yes';
/** Sana ko'rsatilmagan kunlar ichidagi yakshanbalar: har 7 kunda bittadan (taxminiy) */
const sundaysIn = (days: number) => Math.floor(days / 7);

const HAYIT_NOTE = "Ro'za va Qurbon hayitining birinchi kuni ham bayram, lekin sanasi har yili alohida e'lon qilinadi. Ta'tilga to'g'ri kelsa, ta'til yana bir kunga uzayadi.";

function pay(v: CalcValues): CalcResult {
  const daily = num(v.salary)! / AVG_WORK_DAYS;
  const days = Math.min(366, Math.max(1, Math.round(num(v.days) ?? MIN_LEAVE)));
  const start = parseDay(v.start);
  const lines = [{ label: "O'rtacha kunlik ish haqi", value: som(daily) }];
  const notes: string[] = [];
  let paid: number;
  if (start !== undefined) {
    const p = leavePeriod(start, days);
    paid = p.paid;
    lines.push({ label: "Haq to'lanadigan kunlar", value: `${paid} (${days} kundan ${p.sundays} yakshanba chiqarildi)` });
    lines.push({ label: "Ta'til davri", value: `${showDay(start)} – ${showDay(p.end)}` });
    if (p.holidays.length) lines.push({ label: "Ta'tilga to'g'ri kelgan bayramlar (ta'til shuncha kunga uzayadi)", value: p.holidays.map(showDay).join(', ') });
    notes.push(HAYIT_NOTE);
  } else {
    const sundays = sundaysIn(days);
    paid = days - sundays;
    lines.push({ label: "Haq to'lanadigan kunlar", value: `${paid} (${days} kundan ${sundays} yakshanba chiqarildi)` });
    notes.push("Boshlanish sanasini kiritsangiz, yakshanba va bayram kunlari aniq sanaladi va ta'til tugaydigan kun chiqadi.");
  }
  const amount = daily * paid;
  if (days < MIN_LEAVE) notes.push(`Yillik asosiy ta'til ${MIN_LEAVE} kalendar kundan kam bo'lmaydi; bo'lib berilganda bir qismi kamida 14 kun bo'lishi kerak.`);
  notes.push(`O'rtacha kunlik = o'rtacha oylik / ${String(AVG_WORK_DAYS).replace('.', ',')}. O'rtacha oylik — so'nggi 12 oyda (kam ishlagan bo'lsangiz, ishlagan davrda) hisoblangan ish haqi va soliq solinadigan mukofotlarning bir oyga to'g'ri keladigan qismi; kasallik varaqasi va oldingi ta'til puli kirmaydi.`);
  notes.push("Ta'til puli ta'til boshlanishidan oldingi oxirgi ish kunidan kechiktirmay to'lanadi.");
  return {
    headline: som(amount),
    headlineLabel: "Ta'til puli",
    lines,
    speech: `${days} kunlik ta'til uchun taxminan ${som(amount)} to'lanadi: yakshanbalar chiqarilganda ${paid} kunga haq beriladi.`,
    sources: [SRC.mk217, SRC.vm758],
    notes,
  };
}

function comp(v: CalcValues): CalcResult | { missing: string[] } {
  const start = parseDay(v.work_start);
  const end = parseDay(v.work_end);
  if (start === undefined) return { missing: ['work_start'] };
  if (end === undefined || end < start) return { missing: ['work_end'] };
  const daily = num(v.salary)! / AVG_WORK_DAYS;
  const annual = Math.min(MAX_LEAVE, Math.max(MIN_LEAVE, Math.round(num(v.annual) ?? MIN_LEAVE)));
  const used = Math.max(0, Math.round(num(v.used) ?? 0));
  const w = monthsWorked(start, end);
  const earned = roundDays((annual / 12) * w.months);
  const diff = earned - used;
  const days = Math.abs(diff);
  const payable = days - sundaysIn(days);
  const amount = daily * payable;
  const lines = [
    { label: 'Ish yili', value: `${showDay(w.yearStart)} dan` },
    { label: 'Ishlab berilgan oylar', value: `${w.months} (${w.full} to'liq oy${w.extraDays ? ` va ${w.extraDays} kun` : ''})` },
    { label: "Tegishli ta'til", value: `${earned} kun (${annual} / 12 × ${w.months})` },
    { label: "Olingan ta'til", value: `${used} kun` },
    { label: "O'rtacha kunlik ish haqi", value: som(daily) },
  ];
  const notes = [
    "Ish yili kalendar yil emas — ishga kirgan kundan boshlanadi. To'liq oylardan ortgan 15 va undan ko'p kun bir oy deb olinadi, kami hisobga olinmaydi.",
    "Yakshanbalar uchun haq to'lanmaydi. Ular soni taxminiy olindi (har 7 kunda bittadan): qonunda sanash usuli aniq yozilmagan, buxgalteriya boshqacha sanashi mumkin.",
  ];
  if (diff >= 0) {
    notes.push("Oldingi ish yillarida olinmagan ta'til qolgan bo'lsa, uning uchun ham kompensatsiya to'lanadi — bu hisobga kirmagan.");
    return {
      headline: som(amount),
      headlineLabel: 'Kompensatsiya',
      lines: [...lines, { label: "Foydalanilmagan ta'til", value: `${days} kun, shundan ${payable} kunga haq to'lanadi` }],
      speech:
        (days ? `Joriy ish yilida foydalanilmagan ${days} kun ta'til uchun taxminan ${som(amount)} kompensatsiya to'lanadi.` : "Joriy ish yili uchun tegishli ta'til to'liq olingan.") +
        (w.yearStart !== start ? " Oldingi ish yillarida olinmagan ta'til bo'lsa, uning kompensatsiyasi bunga qo'shiladi." : ''),
      sources: [SRC.mkComp, SRC.vm758],
      notes,
    };
  }
  notes.push("Ushlab qolinmaydigan holatlar bor: tashkilot tugatilishi, shtat qisqarishi, harbiy xizmatga chaqirilish, o'qishga kirish yoki pensiyaga chiqish sababli bo'shash va boshqalar.");
  notes.push("Bir to'lovdan ushlab qolinadigan jami summa hisoblangan ish haqining 50 foizidan oshmaydi.");
  return {
    headline: som(amount),
    headlineLabel: 'Ushlab qolinishi mumkin',
    lines: [...lines, { label: "Avans olingan ta'til", value: `${days} kun, shundan ${payable} kunlik haq` }],
    speech: `Ta'til ${days} kun oldindan olingan. Bo'shaganda taxminan ${som(amount)} ushlab qolinishi mumkin, lekin ayrim sabablar bilan bo'shaganda ushlanmaydi.`,
    sources: [SRC.mkComp, SRC.vm758],
    notes,
  };
}

function entitlement(v: CalcValues): CalcResult {
  const extended = yes(v.under18) || yes(v.disability);
  const base = extended ? EXTENDED_LEAVE : MIN_LEAVE;
  const years = Math.max(0, Math.floor(num(v.service_years) ?? 0));
  const service = Math.min(8, Math.floor(years / 5) * 2); // MK 220: har 5 yilga 2 kun, ko'pi bilan 8
  const kids = yes(v.kids) ? 4 : 0; // MK 401: kamida 4 kalendar kun
  const total = Math.min(MAX_LEAVE, base + service + kids);
  const lines = [{ label: "Asosiy ta'til", value: `${base} kalendar kun${extended ? ' (uzaytirilgan)' : ''}` }];
  if (service) lines.push({ label: 'Ish staji uchun', value: `+${service} kun (${years} yil)` });
  if (kids) lines.push({ label: 'Farzandlar uchun', value: `+${kids} kun (kamida)` });
  // MK 234-modda 4-qism: 18 yoshgacha va I–II guruh nogironligi bo'lganlarda «ҳар йилги узайтирилган асосий меҳнат таътилларидан … асли ҳолида фойдаланилади» —
  // taqiq faqat uzaytirilgan asosiy (va ijtimoiy, 481/483-modda) ta'tilga; staj uchun qo'shimcha kunlar (220-modda) ro'yxatda yo'q, ular pulga almashtiriladi
  const cashable = extended ? service : Math.max(0, base + service - MIN_LEAVE);
  const cashText = extended ? `${cashable} kun (ish staji uchun qo'shimcha kunlar)` : `${cashable} kun (${MIN_LEAVE} kundan ortig'i)`;
  lines.push({ label: 'Pulga almashtirish mumkin', value: cashable ? cashText : "yo'q" });
  return {
    headline: `${total} kun`,
    headlineLabel: "Yillik ta'til",
    lines,
    speech: `Sizga yiliga kamida ${total} kalendar kun ta'til tegishli.`,
    sources: [SRC.mkDays],
    notes: [
      "Birinchi ish yilida ta'til huquqi olti oy uzluksiz ishlagandan keyin paydo bo'ladi; kelishuv bilan oldinroq ham berilishi mumkin.",
      "Bayram kunlari ta'til muddatiga kirmaydi. Ta'til bo'lib berilsa, bir qismi kamida 14 kalendar kun bo'lishi kerak.",
      "Ishlab turib faqat 21 kundan ortiq qismini pulga almashtirish mumkin; 18 yoshgacha va I–II guruh nogironligi bo'lganlarning uzaytirilgan ta'tili almashtirilmaydi.",
      "Pedagoglar, zararli yoki og'ir iqlim sharoitida ishlovchilar uchun qo'shimcha ta'til alohida hujjatlar bilan belgilanadi — bu hisobga kirmagan.",
      `Barcha ta'tillar jami bir ish yilida ${MAX_LEAVE} kalendar kundan oshmaydi.`,
    ],
  };
}

const YES_NO = [
  { value: 'no', label: "Yo'q" },
  { value: 'yes', label: 'Ha' },
];

export const tatilPuli: Calculator = {
  id: 'tatil',
  title: "Ta'til kalkulyatori",
  short: "Ta'til puli (mode=pay), bo'shaganda foydalanilmagan ta'til kompensatsiyasi yoki ushlab qolish (mode=comp), necha kun ta'til tegishli (mode=days)",
  category: 'mehnat',
  fields: [
    {
      key: 'mode',
      label: 'Nimani hisoblaymiz',
      type: 'select',
      optional: true,
      options: [
        { value: 'pay', label: "Ta'til puli" },
        { value: 'comp', label: "Bo'shaganda kompensatsiya" },
        { value: 'days', label: "Necha kun ta'til tegishli" },
      ],
    },
    { key: 'salary', label: "O'rtacha oylik ish haqi", type: 'money', hint: "So'nggi 12 oy bo'yicha, mukofotlar bilan", showIf: (v) => modeOf(v) !== 'days' },
    { key: 'days', label: "Ta'til kunlari (kalendar)", type: 'int', optional: true, hint: 'Kamida 21 kun', min: 1, showIf: (v) => modeOf(v) === 'pay' },
    { key: 'start', label: "Ta'til boshlanadigan sana", type: 'date', optional: true, hint: 'Yakshanba va bayramlar aniq sanaladi', showIf: (v) => modeOf(v) === 'pay' },
    { key: 'work_start', label: 'Ishga kirgan sana', type: 'date', hint: 'Ish yili shu kundan boshlanadi', showIf: (v) => modeOf(v) === 'comp' },
    { key: 'work_end', label: "Ishdan bo'shash sanasi", type: 'date', hint: 'Oxirgi ish kuni', showIf: (v) => modeOf(v) === 'comp' },
    { key: 'annual', label: "Yillik ta'til kunlari", type: 'int', optional: true, hint: 'Odatda 21', showIf: (v) => modeOf(v) === 'comp' },
    { key: 'used', label: "Shu ish yilida olingan ta'til kunlari", type: 'int', optional: true, hint: "Olinmagan bo'lsa 0", showIf: (v) => modeOf(v) === 'comp' },
    { key: 'under18', label: '18 yoshga to‘lmaganmisiz', type: 'select', optional: true, options: YES_NO, showIf: (v) => modeOf(v) === 'days' },
    { key: 'disability', label: 'I yoki II guruh nogironligi bormi', type: 'select', optional: true, options: YES_NO, showIf: (v) => modeOf(v) === 'days' },
    { key: 'service_years', label: 'Shu tashkilot yoki sohadagi staj (yil)', type: 'int', optional: true, hint: 'Har 5 yilga 2 kun', showIf: (v) => modeOf(v) === 'days' },
    { key: 'kids', label: '12 yoshgacha ikki va undan ortiq farzand bormi', type: 'select', optional: true, options: YES_NO, showIf: (v) => modeOf(v) === 'days' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const mode = modeOf(v);
    return mode === 'comp' ? comp(v) : mode === 'days' ? entitlement(v) : pay(v);
  },
};
