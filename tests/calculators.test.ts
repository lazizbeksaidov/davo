import { describe, expect, it } from 'vitest';
import { aliment, alimentPenya, davlatBoji, qarzFoiz, tatilPuli } from '../src/domain/calculators';
import type { CalcResult } from '../src/domain/calculators/types';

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
  it('10 mln, 90 kun, 14%', () =>
    expect(digits(ok(qarzFoiz.compute({ debt: 10_000_000, from: '2026-09-01', to: '2026-11-30' })).headline)).toBe(350_000));
});

describe('aliment penya (OK 142)', () => {
  it('2 mln, 30 kun → 60 000', () => expect(digits(ok(alimentPenya.compute({ debt: 2_000_000, days: 30 })).headline)).toBe(60_000));
});

describe("ta'til puli (MK 257)", () => {
  it('60 mln, 21 kun → 18 kun haq', () =>
    expect(digits(ok(tatilPuli.compute({ income12: 60_720_000, days: 21 })).headline)).toBe(3_600_000));
});
