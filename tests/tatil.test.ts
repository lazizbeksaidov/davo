import { describe, expect, it } from 'vitest';
import { addMonths, leavePeriod, monthsWorked, parseDay, roundDays, showDay, tatilPuli } from '../src/domain/calculators/tatil';
import type { CalcResult } from '../src/domain/calculators/types';

const day = (s: string) => parseDay(s)!;
const ok = (r: CalcResult | { missing: string[] }) => {
  if ('missing' in r) throw new Error('missing: ' + r.missing.join(','));
  return r;
};
const digits = (s: string) => Number(s.replace(/\D/g, ''));
const SALARY = 5_060_000; // o'rtacha kunlik = 5 060 000 / 25,3 = 200 000

describe('sana yordamchilari', () => {
  it("mavjud bo'lmagan sana rad etiladi", () => {
    expect(parseDay('2026-02-30')).toBeUndefined();
    expect(parseDay('30.02.2026')).toBeUndefined();
    expect(parseDay('31.04.2026')).toBeUndefined();
    expect(parseDay('29.02.2027')).toBeUndefined(); // kabisa yili emas
    expect(showDay(day('29.02.2028'))).toBe('29.02.2028');
    expect(showDay(day('2027-01-04'))).toBe('04.01.2027');
  });
  it('KK.OO.YYYY — kun.oy (oy.kun emas); YYYY-MM-DD bilan bir xil kun', () => {
    expect(parseDay('05.03.2026')).toBe(Date.UTC(2026, 2, 5));
    expect(parseDay('03.05.2026')).toBe(Date.UTC(2026, 4, 3));
    expect(parseDay('05.03.2026')).toBe(parseDay('2026-03-05'));
    expect(parseDay('15.03.2026')).toBe(parseDay('2026-03-15'));
    for (const s of ['05/03/2026', '05-03-2026', '5.3.2026', '2026-3-5', '2026/03/05', '  05.03.2026 ']) expect(parseDay(s)).toBe(Date.UTC(2026, 2, 5));
  });
  it("boshqa ko'rinishlar taxmin qilinmaydi", () => {
    for (const s of ['', '   ', 'bugun', '05.03.26', '5 mart 2026', '2026-03', '03.2026', '05.03/2026', '2026-03-05T10:00:00Z', '0026-03-05', '20260305', '2026-00-10', '00.03.2026'])
      expect(parseDay(s)).toBeUndefined();
    for (const v of [undefined, null, 20260305, {}, []]) expect(parseDay(v)).toBeUndefined();
  });
  it("oy qo'shish oy oxiriga tushadi", () => expect(showDay(addMonths(day('2026-01-31'), 1))).toBe('28.02.2026'));
  it('MK 224: 0,5 va undan katta kasr bir kun', () => {
    expect(roundDays(12.5)).toBe(13);
    expect(roundDays(12.49)).toBe(12);
  });
});

describe("ta'til davri (MK 221, 233)", () => {
  it('21 kun, bayramsiz: 3 yakshanba chiqadi, 18 kunga haq', () => {
    const p = leavePeriod(day('2027-01-04'), 21); // dushanba
    expect(showDay(p.end)).toBe('24.01.2027');
    expect([p.paid, p.sundays, p.holidays.length]).toEqual([18, 3, 0]);
  });
  it("bayramlar ta'tilni uzaytiradi va haq to'lanmaydi (8-mart, 21-mart)", () => {
    const p = leavePeriod(day('2027-03-01'), 21);
    expect(showDay(p.end)).toBe('23.03.2027');
    expect(p.holidays.map(showDay)).toEqual(['08.03.2027', '21.03.2027']);
    expect([p.paid, p.sundays]).toEqual([19, 2]);
  });
});

describe('ishlab berilgan oylar (MK 224, 225)', () => {
  it("15 kun va undan ko'p ortiqcha kun — bir oy", () => {
    expect(monthsWorked(day('2026-01-10'), day('2026-07-24')).months).toBe(7); // 6 oy + 15 kun
    expect(monthsWorked(day('2026-01-10'), day('2026-07-23')).months).toBe(6); // 6 oy + 14 kun
  });
  it("ish yili ishga kirgan kundan sanaladi, yillar o'tsa oxirgisi olinadi", () => {
    const w = monthsWorked(day('2024-03-01'), day('2026-08-31'));
    expect([w.months, showDay(w.yearStart)]).toEqual([6, '01.03.2026']);
  });
  it("to'liq yil tugagan kuni bo'shasa — 12 oy", () => expect(monthsWorked(day('2025-01-01'), day('2025-12-31')).months).toBe(12));
});

describe("ta'til kalkulyatori", () => {
  it("ta'til puli: sanasiz ham, sana bilan ham bir xil formula", () => {
    expect(digits(ok(tatilPuli.compute({ salary: SALARY, days: 21 })).headline)).toBe(3_600_000);
    const r = ok(tatilPuli.compute({ mode: 'pay', salary: SALARY, days: 21, start: '2027-03-01' }));
    expect(digits(r.headline)).toBe(3_800_000); // 19 kun × 200 000
    // Bayram sanalari alohida qatorda: qiymatda faqat sanalar (tarjima qilinadigan gap — sarlavhada)
    expect(r.lines.find((l) => l.label.startsWith("Ta'tilga to'g'ri kelgan bayramlar"))?.value).toBe('08.03.2027, 21.03.2027');
  });
  it("kompensatsiya: 7 oy ishlagan, ta'til olmagan", () => {
    const r = ok(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '2026-01-10', work_end: '2026-07-24' }));
    expect(r.headlineLabel).toBe('Kompensatsiya');
    expect(digits(r.headline)).toBe(2_200_000); // 21/12×7 = 12,25 → 12 kun; 1 yakshanba chiqariladi → 11 × 200 000
  });
  it("avans olingan ta'til: ushlab qolish", () => {
    const r = ok(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '2026-01-10', work_end: '2026-07-24', used: 21 }));
    expect(r.headlineLabel).toBe('Ushlab qolinishi mumkin');
    expect(digits(r.headline)).toBe(1_600_000); // 9 kun ortiqcha, 1 yakshanba → 8 × 200 000
  });
  it("kompensatsiyada sanalar so'raladi; bo'shash sanasi oldin bo'lsa qayta so'raladi", () => {
    expect(tatilPuli.compute({ mode: 'comp', salary: SALARY })).toEqual({ missing: ['work_start', 'work_end'] });
    expect(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '2026-05-01', work_end: '2026-01-01' })).toEqual({ missing: ['work_end'] });
  });
  it('sana KK.OO.YYYY bo‘lsa ham natija YYYY-MM-DD dagidek (10.01 — 10-yanvar, 1-oktabr emas)', () => {
    const iso = ok(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '2026-01-10', work_end: '2026-07-24' }));
    expect(ok(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '10.01.2026', work_end: '24.07.2026' }))).toEqual(iso);
    expect(ok(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '10/01/2026', work_end: '24-07-2026' }))).toEqual(iso);
    const pay = ok(tatilPuli.compute({ mode: 'pay', salary: SALARY, days: 21, start: '2027-03-01' }));
    expect(ok(tatilPuli.compute({ mode: 'pay', salary: SALARY, days: 21, start: '01.03.2027' }))).toEqual(pay);
    expect(digits(pay.headline)).toBe(3_800_000);
  });
  it("o'qib bo'lmaydigan sana jimgina tashlab yuborilmaydi — qayta so'raladi", () => {
    // Boshlanish sanasi ixtiyoriy: bo'sh bo'lsa taxminiy hisob, lekin yozilgan sana o'qilmasa boshqa summa chiqib qolmasin
    expect(tatilPuli.compute({ mode: 'pay', salary: SALARY, days: 21, start: 'mart boshida' })).toEqual({ missing: ['start'] });
    expect(tatilPuli.compute({ mode: 'pay', salary: SALARY, days: 21, start: '31.02.2027' })).toEqual({ missing: ['start'] });
    expect(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '2026-01-10', work_end: 'iyulda' })).toEqual({ missing: ['work_end'] });
    expect(tatilPuli.compute({ mode: 'comp', salary: SALARY, work_start: '10.13.2026', work_end: '2026-07-24' })).toEqual({ missing: ['work_start'] });
    // Boshqa rejimdagi (ko'rinmaydigan) sana maydoni tekshirilmaydi
    expect(digits(ok(tatilPuli.compute({ mode: 'days', start: 'mart boshida' })).headline)).toBe(21);
  });
  it("necha kun tegishli: staj va farzandlar qo'shiladi, 21 dan ortig'i pulga almashadi", () => {
    const r = ok(tatilPuli.compute({ mode: 'days', service_years: 12, kids: 'yes' }));
    expect(r.headline).toBe('29 kun'); // 21 + 4 (12 yil staj) + 4
    expect(r.lines.find((l) => l.label === 'Pulga almashtirish mumkin')!.value).toContain('4 kun');
  });
  it("18 yoshgacha: 30 kun, pulga almashtirilmaydi", () => {
    const r = ok(tatilPuli.compute({ mode: 'days', under18: 'yes' }));
    expect(r.headline).toBe('30 kun');
    expect(r.lines.find((l) => l.label === 'Pulga almashtirish mumkin')!.value).toBe("yo'q");
  });
});
