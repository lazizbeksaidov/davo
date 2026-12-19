// Huquqiy raqamlar va kiritish bo'yicha tuzatishlar (legal.json: LN-2…LN-8, F4…F18). Har bir qoida lex.uz matni bilan solishtirilgan.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aliment, alimentPenya, davlatBoji, days360, qarzFoiz, tatilPuli } from '../src/domain/calculators';
import { fmtMoney, missingOf, moneyDigits, num, type CalcResult } from '../src/domain/calculators/types';
import { alimentDavo, DOCUMENTS, docFileName, istemolchiPretenziya, qarzDavo, zakalatTalab } from '../src/domain/documents';
import { SRC } from '../src/domain/legal';

const ok = (r: ReturnType<typeof aliment.compute>) => {
  if ('missing' in r) throw new Error('missing ' + r.missing.join());
  return r as CalcResult;
};
const digits = (s: string) => Number(s.replace(/\D/g, ''));
const line = (r: CalcResult, label: string) => r.lines.find((l) => l.label === label)?.value;
const at = () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-19T09:00:00Z'));
};
afterEach(() => vi.useRealTimers());

describe('LN-2: aliment eng kam miqdori (Oila kodeksi 99-modda 2-qism)', () => {
  it("eng kam miqdor olinganda «daromadning 1/4 qismi» deyilmaydi", () => {
    const r = ok(aliment.compute({ income: 1_000_000, children: 1 }));
    expect(digits(r.headline)).toBe(360_400);
    expect(r.speech).not.toMatch(/Bu daromadning/);
    expect(r.speech).toContain("26,5 foizi — 360 400 so'm");
    expect(ok(aliment.compute({ income: 8_000_000, children: 1 })).speech).toContain('Bu daromadning 1/4 qismi');
  });
  it("da'vo arizasi: ulush bilan birga eng kam miqdor sharti yoziladi", () => {
    const req = (income: number) => alimentDavo.render({ income, children: 1 }).requests[0];
    expect(req(1_000_000)).toContain("26,5 foizidan kam bo'lmagan miqdorda (taxminan oyiga 360 400 so'm)");
    expect(req(8_000_000)).toContain("1/4 (1 ta bola) qismi miqdorida (taxminan oyiga 2 000 000 so'm)");
    expect(alimentDavo.render({ income: 1_000_000, children: 1 }).paragraphs.join(' ')).toContain('ikkinchi qismiga ko');
  });
});

describe('LN-3: davlat boji sharti (O‘RQ-600 8-modda 2-qism, FPK 138-modda)', () => {
  it("iste'molchi: da'vo berishda ozod, rad etilsa mutanosib boj", () => {
    const r = ok(davlatBoji.compute({ claim: 'istemolchi' }));
    expect(digits(r.headline)).toBe(0);
    expect(r.notes!.join(' ')).toMatch(/rad etilsa, boj rad etilgan qismiga mutanosib undiriladi \(8-modda, 2-qism\)/);
    expect(r.speech).not.toMatch(/to'lanmaydi\. Iste'molchilar/);
  });
  it('mulkiy: to‘langan boj javobgardan undirib beriladi', () => {
    const r = ok(davlatBoji.compute({ claim: 'mulkiy', amount: 1_000_000 }));
    expect(r.notes).toEqual(["Da'vo qanoatlantirilsa, to'langan boj javobgardan qanoatlantirilgan qismga mutanosib undirib beriladi (FPK 138-modda)."]);
  });
  it('pretenziya: ozodlik faqat da‘vo berishda', () =>
    expect(istemolchiPretenziya.render({}).paragraphs.join(' ')).toContain("da'vo berishda iste'molchi davlat bojidan ozod"));
});

describe('LN-4: aliment penyasi (Oila kodeksi 142-modda)', () => {
  it('har bir oylik to‘lov alohida; faqat sud qarori bo‘yicha', () => {
    expect(alimentPenya.fields.map((f) => f.hint)).toEqual(["Bitta oylik to'lov summasi", "Shu to'lov kechikkan kunlar"]);
    const notes = ok(alimentPenya.compute({ debt: 1_000_000, days: 30 })).notes!.join(' ');
    expect(notes).toContain('har oy uchun alohida hisoblang');
    expect(notes).toContain('142-modda, 1-qism');
  });
});

describe('LN-5: 30/360 (Plenum №163, 8-band)', () => {
  it('bir yillik kechikish — 360 kun, foiz aynan yillik stavka', () => {
    const r = ok(qarzFoiz.compute({ debt: 10_000_000, from: '2025-12-31', to: '2026-12-31' }));
    expect(line(r, 'Kechikish')).toBe('360 kun');
    expect(digits(r.headline)).toBe(1_400_000);
  });
  it('oy 30 kun: 31-kun 30 deb olinadi, fevral oxiri o‘z kuni bilan', () => {
    const d = (a: string, b: string) => days360(Date.parse(a), Date.parse(b));
    expect(d('2026-01-31', '2026-03-31')).toBe(60);
    expect(d('2026-01-31', '2026-02-28')).toBe(28);
    expect(d('2026-03-05', '2026-03-05')).toBe(0);
    expect(d('2026-06-10', '2026-01-10')).toBe(0);
  });
});

describe("LN-6: ta'tilni pulga almashtirish (MK 234-modda 4-qism)", () => {
  it('uzaytirilgan ta‘til almashtirilmaydi, staj kunlari almashtiriladi', () => {
    const cash = (v: Record<string, string | number>) => line(ok(tatilPuli.compute({ mode: 'days', ...v })), 'Pulga almashtirish mumkin');
    expect(cash({ disability: 'yes', service_years: 10 })).toBe("4 kun (ish staji uchun qo'shimcha kunlar)");
    expect(cash({ under18: 'yes' })).toBe("yo'q");
    expect(cash({ service_years: 10 })).toBe("4 kun (21 kundan ortig'i)");
  });
});

describe('LN-7: ajrashish — FHDYo qayd etishdagi boj (O‘RQ-600 ilovasi 5(b), Oila kodeksi 45-modda)', () => {
  it('ikkala ajrashish turida ham eslatiladi', () => {
    for (const claim of ['ajrashish', 'ajrashish_takroriy']) {
      const notes = ok(davlatBoji.compute({ claim })).notes!.join(' ');
      expect(notes).toContain("(660 000 so'm – 1 320 000 so'm)");
      expect(notes).toContain("(1 320 000 so'm – 1 760 000 so'm)");
    }
  });
});

describe('LN-8: ruscha manbalar', () => {
  it('kalkulyator manbalarida ruscha matn manzili bor', () => {
    expect(SRC.boji.ru).toBe('https://lex.uz/ru/docs/4680955');
    expect(SRC.oila99.ru).toBe('https://lex.uz/ru/docs/104723');
    expect(SRC.pf115.ru).toBe('https://lex.uz/ru/docs/8283680');
    expect(SRC.plenum163.ru).toBe('https://lex.uz/ru/docs/1636812');
  });
});

describe('F4: vergulli o‘nlik va nusxalangan summa', () => {
  it('num: 14,5 — 14,5; 5 000 000,00 — 5 mln; 1,000 — ming', () => {
    expect(num('14,5')).toBe(14.5);
    expect(num('5 000 000,00')).toBe(5_000_000);
    expect(num('1,000')).toBe(1000);
    expect(num("2 000 000 so'm")).toBe(2_000_000);
  });
  it('kalkulyatorlarda: stavka 14,5% (145% emas), 2,5 bola va 1,5 kun qayta so‘raladi', () => {
    const r = ok(qarzFoiz.compute({ debt: 10_000_000, from: '2026-06-01', to: '2026-09-01', rate: '14,5' }));
    expect(line(r, 'Yillik stavka')).toBe('14,5%');
    expect(digits(r.headline)).toBe(362_500);
    expect(aliment.compute({ income: 5_000_000, children: '2,5' })).toEqual({ missing: ['children'] });
    expect(alimentPenya.compute({ debt: 1_000_000, days: '1,5' })).toEqual({ missing: ['days'] });
  });
  it('pul maydoni: oxiridagi tiyin tashlanadi', () => {
    expect(moneyDigits('5 000 000,00')).toBe('5000000');
    expect(moneyDigits('5.000.000')).toBe('5000000');
    expect(moneyDigits('1 250 000')).toBe('1250000');
  });
});

describe('F5: pul maydoni birinchi raqam o‘chirilganda', () => {
  it('nollar saqlanadi, ustiga yozilgan raqam bilan butun summa chiqadi', () => {
    expect(fmtMoney('000000')).toBe('000 000');
    expect(fmtMoney('6000000')).toBe('6 000 000');
    expect(fmtMoney('1234')).toBe('1 234');
    expect(fmtMoney('')).toBe('');
  });
});

describe("F6: arizadagi foiz kalkulyator stavkasi bilan", () => {
  it('stavka arizaga o‘tadi va matnda aytiladi', () => {
    at();
    const calc = ok(qarzFoiz.compute({ debt: 10_000_000, from: '2026-06-01', rate: 24 }));
    const text = (rate?: number) => [...qarzDavo.render({ debt: 10_000_000, from: '2026-06-01', rate }).paragraphs, ...qarzDavo.render({ debt: 10_000_000, from: '2026-06-01', rate }).requests].join(' ');
    expect(text(24)).toContain(`yillik 24,0% stavka bo'yicha bugungi kungacha foiz ${calc.headline}ni`);
    expect(text()).toContain("yillik 14,0% stavka bo'yicha");
    expect(qarzDavo.fields.find((f) => f.key === 'rate')?.optional).toBe(true);
  });
});

describe('F7: qaytarish muddati kelajakda', () => {
  it('ogohlantirish chiqadi, 0 so‘m foiz so‘ralmaydi', () => {
    at();
    const d = qarzDavo.render({ debt: 10_000_000, given: '2026-03-01', from: '2027-06-01' });
    expect(d.assumes).toEqual(["Qaytarish muddati hali kelmagan — da'vo muddatidan oldin bo'ladi"]);
    expect([...d.paragraphs, ...d.requests].join(' ')).not.toMatch(/foiz/); // "0 so'm foizni undirishni" ham, foiz jumlasi ham yo'q
    expect(d.requests).toHaveLength(2);
    expect(qarzDavo.render({ debt: 10_000_000, from: '2026-06-01' }).assumes).toBeUndefined();
  });
});

describe("F12: nol va manfiy qiymatlar qayta so'raladi", () => {
  it('bolalar 0 yoki manfiy, stavka manfiy, kunlar manfiy, ta‘til 0 kun', () => {
    expect(aliment.compute({ income: 5_000_000, children: 0 })).toEqual({ missing: ['children'] });
    expect(aliment.compute({ income: 5_000_000, children: -3 })).toEqual({ missing: ['children'] });
    expect(qarzFoiz.compute({ debt: 10_000_000, from: '2026-06-01', to: '2026-09-01', rate: -5 })).toEqual({ missing: ['rate'] });
    expect(alimentPenya.compute({ debt: 3_000_000, days: -10 })).toEqual({ missing: ['days'] });
    expect(tatilPuli.compute({ mode: 'pay', salary: 5_060_000, days: 0 })).toEqual({ missing: ['days'] });
    expect(missingOf(aliment.fields, { income: -1, children: 1 })).toEqual(['income']);
  });
});

describe('F14: qo‘shimchalar so‘zga qo‘shib yoziladi', () => {
  it('pretenziya, qarz va zakalat matnlari', () => {
    at();
    const p = istemolchiPretenziya.render({ product: 'Samsung kir yuvish mashinasi', price: 5_400_000, plaintiff: 'Qodirov Anvar' });
    expect(p.paragraphs[0]).toContain("mashinasini 5 400 000 so'mga sotib oldim");
    expect(p.header).toContain('Qodirov Anvardan');
    const q = qarzDavo.render({ defendant: 'Rahimov Sardor', debt: 10_000_000, from: '2026-06-01' });
    expect(q.paragraphs[0]).toContain('javobgar Rahimov Sardorga');
    expect(q.paragraphs.join(' ')).toMatch(/so'mni tashkil etadi/);
    expect(zakalatTalab.render({ landlord: 'Karimov Aziz' }).header[0]).toBe('Karimov Azizga');
    for (const d of Object.values(DOCUMENTS)) expect(JSON.stringify(d.render({ defendant: 'X', product: 'Y', price: 1, debt: 1 }))).not.toMatch(/ (ni|ga|dan|da) /);
  });
});

describe('F15: raqam ko‘rinishi', () => {
  it('stavka vergul bilan, kunlar uchtalab ajratiladi', () => {
    expect(line(ok(qarzFoiz.compute({ debt: 10_000_000, from: '2026-06-01', to: '2026-09-01' })), 'Yillik stavka')).toBe('14,0%');
    expect(line(ok(alimentPenya.compute({ debt: 3_000_000, days: 36_500 })), 'Kechikish')).toBe('36 500 kun × 0,1%');
  });
});

describe('F18: Word fayl nomi', () => {
  it('so‘z o‘rtasidan kesilmaydi', () => {
    for (const d of Object.values(DOCUMENTS)) expect(docFileName(d)).not.toMatch(/talabno\.doc$/);
    expect(docFileName(zakalatTalab)).toBe('Zakalatni garov pulini qaytarish togrisida talabnoma.doc');
  });
});

describe("«Qayerga topshiraman?»: talabnoma sudga emas, egasiga", async () => {
  const { fallbackAgent } = await import('../src/agent/fallback');
  it("zakalat talabnomasi — sud oynasi ochilmaydi, uy egasiga berilishi aytiladi", () => {
    const r = fallbackAgent('qayerga topshiraman', 'qayerga topshiraman', { kind: 'document', id: 'zakalat_talab', values: {} } as never);
    expect(r.reply).toMatch(/sudga emas/);
    expect(JSON.stringify(r.actions)).not.toContain('e_sud');
  });
  it('sotuvchiga pretenziya — yuridik yordam portali ham, sud ham ochilmaydi', () => {
    const r = fallbackAgent('qayerga topshiraman', 'qayerga topshiraman', { kind: 'document', id: 'istemolchi_pretenziya', values: {} } as never);
    expect(r.actions).toEqual([]);
  });
  it("ish haqi talabnomasi — mehnat inspeksiyasi oynasi", () => {
    const r = fallbackAgent('qayerga topshiraman', 'qayerga topshiraman', { kind: 'document', id: 'ish_haqi_talab', values: {} } as never);
    expect(JSON.stringify(r.actions)).toContain('mehnat');
  });
  it("aliment da'vosi — avvalgidek sudga onlayn", () => {
    const r = fallbackAgent('qayerga topshiraman', 'qayerga topshiraman', { kind: 'document', id: 'aliment_davo', values: {} } as never);
    expect(JSON.stringify(r.actions)).toContain('e_sud');
  });
});
