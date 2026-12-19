import { describe, expect, it } from 'vitest';
import { analysisToText, lockAnalysis, lockedCount, parseAnalysis, type Analysis } from '../src/domain/analysis';
import { sniffMime } from '../src/server/analyze';

const RAW = JSON.stringify({
  is_document: true,
  doc_type: 'Ijara shartnomasi',
  summary: 'Kvartira 12 oyga ijaraga berilmoqda.',
  facts: [{ label: 'Summa', value: "4 000 000 so'm" }, { label: '', value: 'x' }],
  risks: [
    { level: 'low', title: 'Kichik xavf', detail: 'izoh 1' },
    { level: 'high', title: 'Garov qaytarilmaydi', detail: 'izoh 2' },
    { level: 'weird', title: 'Jarima', detail: 'izoh 3' },
  ],
  missing: ['Topshirish dalolatnomasi'],
  advice: ['Shartni o‘zgartirishni so‘rang', 'Imzolamang'],
});

describe('hujjat tahlili', () => {
  const a = parseAnalysis(RAW) as Analysis;
  it('javobni tozalaydi va xavflarni jiddiyligi bo‘yicha tartiblaydi', () => {
    expect(a.facts).toHaveLength(1);
    expect(a.risks.map((r) => r.level)).toEqual(['high', 'medium', 'low']); // noma'lum daraja — o'rtacha
  });
  it('hujjat emas va yaroqsiz javob', () => {
    expect(parseAnalysis('{"is_document":false}')).toBe('not_document');
    expect(parseAnalysis('uzr')).toBeNull();
    expect(parseAnalysis('{"is_document":true,"summary":"x"}')).toBeNull();
  });
  it('bepul ko‘rinish: faqat birinchi xavf izohi, qolgani qulflangan', () => {
    const free = lockAnalysis(a);
    expect(free.risks.map((r) => !!r.detail)).toEqual([true, false, false]);
    expect(free.risks.map((r) => r.title)).toEqual(a.risks.map((r) => r.title)); // nomlar ko'rinadi
    expect(free.missing).toEqual([]);
    expect(free.advice).toEqual([]);
    expect(lockedCount(free)).toBe(2 + 1 + 2);
    expect(JSON.stringify(free)).not.toContain('izoh 3'); // yashirilgan matn javobda umuman yo'q
    expect(lockedCount(a)).toBe(0);
  });
  it('bot matni: qulf belgisi va obuna eslatmasi', () => {
    const t = analysisToText(lockAnalysis(a), 'uz');
    expect(t).toContain('IJARA SHARTNOMASI');
    expect(t).toContain('🔒');
    expect(analysisToText(a, 'uz')).not.toContain('🔒');
  });
  it('bot matni: uzun tahlil butun qatorda kesiladi, ogohlantirish har doim oxirida (uch tilda)', () => {
    const long = 'Bu band ijarachining majburiyatlarini juda keng belgilaydi va ularni bir tomonlama o‘zgartirishga yo‘l qo‘yadi. '.repeat(4);
    const big: Analysis = { ...a, facts: Array.from({ length: 6 }, (_, i) => ({ label: `Fakt ${i}`, value: long })), risks: Array.from({ length: 6 }, (_, i) => ({ level: 'high' as const, title: `Xavf ${i}`, detail: long })), missing: [long, long, long, long], advice: [long, long, long, long] };
    for (const lang of ['uz', 'ru', 'en'] as const) {
      const t = analysisToText(big, lang);
      expect(t.length).toBeLessThanOrEqual(3902);
      expect(t).toContain('\n…\n\n');
      expect(t.endsWith({ uz: 'yuridik maslahat emas. Imzolashdan yoki javob berishdan oldin advokat bilan tekshiring.', ru: 'Перед подписанием или ответом проверьте у адвоката.', en: 'Check with a lawyer before you sign or reply.' }[lang])).toBe(true);
      // Kesilgan joydan oldingi qator to'liq (so'z o'rtasida uzilmagan)
      expect(t.split('\n…')[0]).toMatch(/(qo‘yadi\. |:|\n)$/);
    }
    expect(analysisToText(a, 'uz')).not.toContain('…');
  });
  it('fayl turi birinchi baytlardan aniqlanadi', () => {
    expect(sniffMime(new TextEncoder().encode('%PDF-1.7 ...'))).toBe('application/pdf');
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(new TextEncoder().encode('<html><script>'))).toBeNull();
  });
});
