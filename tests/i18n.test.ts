import { describe, expect, it, vi } from 'vitest';
import dict from '../src/i18n-dict.json';
import { collectKeys } from '../src/i18n-keys';

let lang = 'ru';
vi.mock('../src/lang', () => ({ getLang: () => lang }));
const { t, toKey } = await import('../src/i18n');

describe('tarjima', () => {
  it("kalkulyator, hujjat va xizmat matnlarining barchasi lug'atda bor", () => {
    const missing = collectKeys().filter((k) => !(dict as Record<string, unknown>)[k]);
    expect(missing).toEqual([]); // yangi matn qo'shilsa: node scripts/i18n-build.mjs
  });
  it("har bir tarjimada raqam o'rinlari (#) soni manbadagidek", () => {
    const n = (s: string) => (s.match(/#/g) || []).length;
    const bad = Object.entries(dict as Record<string, string[]>).filter(([k, [ru, en]]) => n(ru) !== n(k) || n(en) !== n(k));
    expect(bad.map(([k]) => k)).toEqual([]);
  });
  it("raqamlar tarjimaga o'z o'rniga qaytadi", () => {
    expect(toKey("1 666 667 so'm")).toBe("# so'm");
    expect(t("1 666 667 so'm")).toBe('1 666 667 сум');
    lang = 'en';
    expect(t("1 666 667 so'm")).toBe('1 666 667 UZS');
    expect(t("Yana 6 ta ma'lumot kerak")).toBe('Fields left to fill in: 6');
    expect(t('45 kun × 0,1%')).toBe('45 days × 0.1%'); // inglizchada o'nlik vergul nuqtaga aylanadi
    lang = 'ru';
    expect(t('45 kun × 0,1%')).toBe('45 дн. × 0,1%');
    lang = 'en';
  });
  it("o'zbekchada va lug'atda yo'q matnda o'zgarishsiz qaytadi", () => {
    expect(t("Lug'atda yo'q gap 123")).toBe("Lug'atda yo'q gap 123");
    lang = 'uz';
    expect(t('Hisoblash')).toBe('Hisoblash');
  });
});

describe('inglizcha birlik: 1 day', () => {
  it("andozadagi «# days» bitta kun uchun «1 day» bo'ladi, boshqa sonlar o'zgarmaydi", () => {
    lang = 'en';
    try {
      expect(t('1 kun')).toMatch(/^1 day\b/);
      expect(t('21 kun')).toMatch(/^21 days\b/);
    } finally {
      lang = 'ru';
    }
  });
});
