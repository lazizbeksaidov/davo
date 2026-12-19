import { afterEach, describe, expect, it, vi } from 'vitest';
import { aliment, alimentPenya, davlatBoji, qarzFoiz, tatilPuli } from '../src/domain/calculators';
import { isoDay, missingOf, withIsoDates, type CalcField, type CalcResult } from '../src/domain/calculators/types';
import { qarzDavo, zakalatTalab } from '../src/domain/documents';
import { executeTool } from '../src/agent/tools';

const ok = (r: ReturnType<typeof aliment.compute>) => {
  if ('missing' in r) throw new Error('missing ' + r.missing.join());
  return r as CalcResult;
};
const digits = (s: string) => Number(s.replace(/\D/g, ''));

describe('aliment (Oila kodeksi 99)', () => {
  it('2 bola, 5 mln → 1/3', () => expect(digits(ok(aliment.compute({ income: 5_000_000, children: 2 })).headline)).toBe(1_666_667));
  it('1 bola → 1/4', () => expect(digits(ok(aliment.compute({ income: 8_000_000, children: 1 })).headline)).toBe(2_000_000));
  it('3+ bola → 1/2', () => expect(digits(ok(aliment.compute({ income: 6_000_000, children: 4 })).headline)).toBe(3_000_000));
  it('eng kam miqdor: har bolaga 26,5% × 1 360 000', () =>
    expect(digits(ok(aliment.compute({ income: 1_000_000, children: 2 })).headline)).toBe(720_800));
  it("matnli raqamni tushunadi", () => expect(digits(ok(aliment.compute({ income: '5 000 000', children: '2' })).headline)).toBe(1_666_667));
  it("yetishmayotgan maydonlarni qaytaradi", () => expect(aliment.compute({ income: 5_000_000 })).toEqual({ missing: ['children'] }));
});

describe('davlat boji', () => {
  it('mulkiy 4%', () => expect(digits(ok(davlatBoji.compute({ claim: 'mulkiy', amount: 50_000_000 })).headline)).toBe(2_000_000));
  it('mulkiy kamida 1 BHM', () => expect(digits(ok(davlatBoji.compute({ claim: 'mulkiy', amount: 1_000_000 })).headline)).toBe(440_000));
  it('ajrashish 2 BHM', () => expect(digits(ok(davlatBoji.compute({ claim: 'ajrashish' })).headline)).toBe(880_000));
  it('aliment ozod', () => expect(digits(ok(davlatBoji.compute({ claim: 'aliment' })).headline)).toBe(0));
  it('mulkiyda summa so\'raladi', () => expect(davlatBoji.compute({ claim: 'mulkiy' })).toEqual({ missing: ['amount'] }));
});

describe('qarz foizi (FK 327, 360 kun)', () => {
  afterEach(() => vi.useRealTimers());
  const TO = '2026-12-19';
  const run = (from: string, to = TO) => ok(qarzFoiz.compute({ debt: 10_000_000, from, to }));
  const delay = (r: CalcResult) => r.lines.find((l) => l.label === 'Kechikish')!.value;

  it('10 mln, 3 oy = 90 kun (30/360), 14%', () =>
    expect(digits(ok(qarzFoiz.compute({ debt: 10_000_000, from: '2026-09-01', to: '2026-12-01' })).headline)).toBe(350_000));

  it('KK.OO.YYYY kun.oy deb o‘qiladi: 05.03.2026 — 5-mart, 03.05.2026 — 3-may (oy.kun emas)', () => {
    expect(delay(run('05.03.2026'))).toBe('284 kun'); // 30/360: 9 oy × 30 + 14
    expect(digits(run('05.03.2026').headline)).toBe(1_104_444);
    expect(run('05.03.2026')).toEqual(run('2026-03-05'));

    expect(delay(run('03.05.2026'))).toBe('226 kun');
    expect(digits(run('03.05.2026').headline)).toBe(878_889);
    expect(run('03.05.2026')).toEqual(run('2026-05-03'));
  });

  it('kuni 12 dan katta sana ham hisoblanadi (avval NaN chiqardi)', () => {
    const r = run('15.03.2026');
    expect(delay(r)).toBe('274 kun');
    expect(digits(r.headline)).toBe(1_065_556);
    expect(r).toEqual(run('2026-03-15'));
    expect(JSON.stringify(r)).not.toMatch(/NaN|не число/);
  });

  it('"/" va "-" bilan, bir xonali kun va oy bilan ham bir xil natija', () => {
    for (const from of ['05/03/2026', '05-03-2026', '5.3.2026', '5/3/2026', '2026-3-5', '2026.03.05', ' 05.03.2026 ']) expect(run(from)).toEqual(run('2026-03-05'));
  });

  it('hisob sanasi ham ikkala ko‘rinishda; bo‘sh qolsa — bugun', () => {
    expect(run('2026-03-05', '19.12.2026')).toEqual(run('2026-03-05', '2026-12-19'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T09:00:00Z'));
    expect(ok(qarzFoiz.compute({ debt: 10_000_000, from: '05.03.2026' }))).toEqual(run('2026-03-05', '2026-12-19'));
    expect(ok(qarzFoiz.compute({ debt: 10_000_000, from: '05.03.2026', to: '' }))).toEqual(run('2026-03-05', '2026-12-19'));
    vi.setSystemTime(new Date('2026-12-19T20:30:00Z')); // Toshkentda 20-dekabr, 01:30 — «bugun» Toshkent sanasi
    expect(ok(qarzFoiz.compute({ debt: 10_000_000, from: '05.03.2026' }))).toEqual(run('2026-03-05', '2026-12-20'));
  });

  it("o'qib bo'lmaydigan sana — yetishmayotgan maydon: taxminiy summa ham, NaN ham chiqmaydi", () => {
    for (const from of ['kecha', '5 mart 2026', '05.03.26', '15/2026', '2026-02-30', '31.04.2026', '32.01.2026', '15.13.2026', '2026-13-01', '05.03/2026', '05.03.2026 y.', '2026-03-05T00:00:00Z', '0026-03-05', '20260305'])
      expect(qarzFoiz.compute({ debt: 10_000_000, from, to: TO })).toEqual({ missing: ['from'] });
    // Hisob sanasi ixtiyoriy, lekin yozilgan bo'lsa o'qilishi shart: jimgina "bugun"ga almashtirilmaydi
    expect(qarzFoiz.compute({ debt: 10_000_000, from: '2026-03-05', to: 'bugun' })).toEqual({ missing: ['to'] });
    expect(qarzFoiz.compute({ debt: 10_000_000, from: 'kecha', to: 'bugun' })).toEqual({ missing: ['from', 'to'] });
    expect(qarzFoiz.compute({ debt: 10_000_000 })).toEqual({ missing: ['from'] });
  });

  it('muddat hali kelmagan bo‘lsa foiz 0 (manfiy kun chiqmaydi)', () => {
    expect(delay(run('20.12.2026'))).toBe('0 kun');
    expect(digits(run('20.12.2026').headline)).toBe(0);
  });
});

describe('sana maydonlari: umumiy qoida', () => {
  const fields: CalcField[] = [
    { key: 'a', label: 'A', type: 'date' },
    { key: 'b', label: 'B', type: 'date', optional: true },
    { key: 'c', label: 'C', type: 'date', showIf: (v) => v.mode === 'x' },
  ];
  it("majburiy sana bo'sh yoki o'qilmasa, ixtiyoriy sana esa faqat o'qilmasa so'raladi; yashirin maydon tekshirilmaydi", () => {
    expect(missingOf(fields, {})).toEqual(['a']);
    expect(missingOf(fields, { a: '05.03.2026' })).toEqual([]);
    expect(missingOf(fields, { a: '2026-03-05', b: '2026-02-30' })).toEqual(['b']);
    expect(missingOf(fields, { a: 'ertaga', b: '', c: 'ertaga' })).toEqual(['a']);
    expect(missingOf(fields, { a: '2026-03-05', mode: 'x', c: 'ertaga' })).toEqual(['c']);
  });
  it('isoDay: shakl maydoni uchun yagona ko‘rinish', () => {
    expect(isoDay('05.03.2026')).toBe('2026-03-05');
    expect(isoDay('3/5/2026')).toBe('2026-05-03');
    expect(isoDay('2026-03-05')).toBe('2026-03-05');
    expect(isoDay('31.04.2026')).toBeUndefined();
    expect(isoDay(undefined)).toBeUndefined();
  });
  it("withIsoDates: o'qilgan sana YYYY-MM-DD bo'ladi, o'qilmagani bo'shatiladi, boshqa maydonlarga tegilmaydi", () => {
    const dated: CalcField[] = [
      { key: 'd', label: 'D', type: 'date' },
      { key: 'e', label: 'E', type: 'date' },
      { key: 'g', label: 'G', type: 'date' },
      { key: 't', label: 'T', type: 'text' },
    ];
    const src = { d: '5.3.2026', e: 'bahorda', g: '', t: '05.03.2026 dagi tilxat', other: 1 };
    const out = withIsoDates(dated, src);
    expect(out).toEqual({ d: '2026-03-05', e: undefined, g: '', t: '05.03.2026 dagi tilxat', other: 1 });
    expect(out.e).toBeUndefined();
    expect(src.d).toBe('5.3.2026'); // berilgan qiymatlar o'zgarmaydi
    // Hujjat shu qiymatlar bilan chizilsa, sana rasmiy ko'rinishda chiqadi, foiz esa o'sha kundan hisoblanadi
    const body = qarzDavo.render(withIsoDates(qarzDavo.fields, { given: '1.2.2026', from: '5/3/2026' }));
    expect(body.paragraphs[0]).toContain('01.02.2026 kuni men javobgar');
    expect(body.paragraphs[0]).toContain('qarzni 05.03.2026-gacha qaytarish');
  });
});

describe("agent vositasi: modeldan kelgan sana (KK.OO.YYYY)", () => {
  const debtDoc = { court: 'Yunusobod sudi', plaintiff: 'A', plaintiff_address: 'B', defendant: 'C', defendant_address: 'D', debt: '5000000', proof: 'tilxat' };
  it("open_calculator: 05.03.2026 ekrandagi sana maydoniga YYYY-MM-DD bo'lib tushadi", () => {
    const r = executeTool('open_calculator', { id: 'qarz_foiz', values: { debt: '1000000', from: '05.03.2026', to: '15.03.2026' } });
    expect(r.action).toEqual({ type: 'open_calculator', id: 'qarz_foiz', values: { debt: '1000000', from: '2026-03-05', to: '2026-03-15' } });
    expect(r.result).toHaveProperty('natija');
  });
  it("open_calculator: o'qib bo'lmaydigan sana qayta so'raladi, eski sana bilan jimgina hisoblanmaydi", () => {
    const r = executeTool('open_calculator', { id: 'qarz_foiz', values: { from: 'bahorda' } }, { openId: 'qarz_foiz', prev: { debt: '1000000', from: '2026-03-05' } });
    expect(r.result).toEqual({ missing: ["Qaytarish kerak bo'lgan sana"] });
    // Aniq bo'sh qiymat: ekran va bot qiymatlarni qo'shganda eski sana (05.03.2026) o'chadi, maydon bo'sh ko'rinadi
    expect((r.action as { values: object }).values).toEqual({ from: '' });
  });
  it("draft_document: o'qilmagan sana bilan «Ariza tayyor» deyilmaydi", () => {
    const bad = executeTool('draft_document', { id: 'qarz_davo', values: { ...debtDoc, given: '01.02.2026', from: 'kelasi oy' } });
    expect(bad.say).not.toMatch(/Ariza tayyor/);
    expect(bad.result).toEqual({ ochildi: qarzDavo.title, yetishmayapti: ["Qaytarish kerak bo'lgan sana"] });
    const good = executeTool('draft_document', { id: 'qarz_davo', values: { ...debtDoc, given: '1.2.2026', from: '05.03.2026' } });
    expect(good.say).toMatch(/Ariza tayyor/);
    expect((good.action as { values: Record<string, unknown> }).values).toMatchObject({ given: '2026-02-01', from: '2026-03-05' });
  });
  it("hujjat matni: 5.3.2026 faylda 05.03.2026 bo'lib chiqadi (bot faylni to'g'ridan-to'g'ri chizadi)", () => {
    const body = qarzDavo.render({ given: '5.3.2026', from: '2026-04-01' });
    expect(body.paragraphs[0]).toContain('05.03.2026 kuni men javobgar');
    expect(body.paragraphs[0]).toContain('qarzni 01.04.2026-gacha');
    // O'qib bo'lmaydigan matn o'zgartirilmaydi (taxmin qilinmaydi)
    expect(qarzDavo.render({ given: 'bahorda' }).paragraphs[0]).toContain('bahorda kuni');
  });
});

describe('hujjatdagi foiz (kalkulyator bilan bir xil sana qoidasi)', () => {
  afterEach(() => vi.useRealTimers());
  const at = () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T09:00:00Z'));
  };
  it("qarz da'vosi: 15.03.2026 dan foiz hisoblanadi, 05.03 va 03.05 adashmaydi", () => {
    at();
    const text = (from: string) => {
      const d = qarzDavo.render({ debt: 10_000_000, from });
      return [...d.paragraphs, ...d.requests].join(' ');
    };
    expect(text('15.03.2026')).toContain("327-moddasi asosida 1 065 556 so'm foizni undirishni");
    expect(text('05.03.2026')).toContain("foiz 1 104 444 so'mni tashkil etadi");
    expect(text('03.05.2026')).toContain("foiz 878 889 so'mni tashkil etadi");
    expect(text('15.03.2026')).not.toMatch(/NaN|не число/);
  });
  it("o'qib bo'lmaydigan sanada summa o'rni bo'sh qoladi (taxmin yozilmaydi)", () => {
    at();
    const d = qarzDavo.render({ debt: 10_000_000, from: 'bahorda' });
    expect(d.requests.join(' ')).toContain('________ foizni undirishni');
    expect(JSON.stringify(d)).not.toMatch(/NaN|не число/);
  });
  it('zakalat talabnomasi: uy topshirilgan sana KK.OO.YYYY bo‘lsa ham foiz bir xil', () => {
    at();
    const text = (lease_end: string) => zakalatTalab.render({ deposit: 10_000_000, lease_end }).paragraphs.join(' ');
    expect(text('15.03.2026')).toContain("hozircha taxminan 1 065 556 so'm");
    expect(text('2026-03-15')).toContain("hozircha taxminan 1 065 556 so'm");
    expect(text("o'tgan oy")).toContain('hozircha taxminan ________');
  });
});

describe('aliment penya (OK 142)', () => {
  it('2 mln, 30 kun → 60 000', () => expect(digits(ok(alimentPenya.compute({ debt: 2_000_000, days: 30 })).headline)).toBe(60_000));
});

describe("ta'til puli (MK 257)", () => {
  it('60 mln, 21 kun → 18 kun haq', () =>
    expect(digits(ok(tatilPuli.compute({ salary: 5_060_000, days: 21 })).headline)).toBe(3_600_000));
});
