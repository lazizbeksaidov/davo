import { describe, expect, it } from 'vitest';
import { executeTool } from '../src/agent/tools';
import { guideToText, parseGuide } from '../src/domain/guide';
import { chatLang, detectLang } from '../src/domain/lang';

describe('til aniqlash', () => {
  it("o'zbekcha lotin", () => expect(detectLang('2 oydan beri oyligimni bermayapti')).toBe('uz'));
  it('ruscha', () => expect(detectLang('Мне не платят зарплату два месяца')).toBe('ru'));
  it("o'zbekcha kirill", () => expect(detectLang('Ойлигимни бермаяпти, қандай қилай')).toBe('uz'));
  it('inglizcha', () => expect(detectLang('My employer has not paid my salary for two months')).toBe('en'));
  it("faqat raqam — aniqlanmaydi", () => expect(detectLang('5 000 000')).toBeUndefined());
  it("qisqa javobda suhbat tili saqlanadi", () => expect(chatLang(['Мне не платят зарплату', '6 000 000'], 'uz')).toBe('ru'));
  it("aniqlanmasa — ilova tili", () => expect(chatLang(['2'], 'en')).toBe('en'));
});

describe("qo'llanma", () => {
  const raw = '```json\n{"summary":"Ish haqi o\'z vaqtida to\'lanishi shart.","steps":[{"title":"Talabnoma bering","detail":"Ish beruvchiga yozma **talabnoma** topshiring."},{"title":"","detail":""}],"documents":["Pasport"],"where":"Mehnat inspeksiyasi","deadline":"","basis":["Mehnat kodeksi"],"conclusion":"Qarzni undirish mumkin."}\n```';

  it("JSON'ni ajratadi, bo'sh qadamni tashlaydi, markdownni tozalaydi", () => {
    const g = parseGuide(raw)!;
    expect(g.steps).toHaveLength(1);
    expect(g.steps[0].detail).toBe('Ish beruvchiga yozma talabnoma topshiring.');
    expect(g.deadline).toBeUndefined();
    expect(g.sources).toEqual([]);
  });
  it('yaroqsiz javob — null', () => {
    expect(parseGuide('Kechirasiz, javob bera olmayman')).toBeNull();
    expect(parseGuide('{"summary":"bor","steps":[]}')).toBeNull();
  });
  it('bot uchun matn: qadamlar raqamlangan, manba bilan', () => {
    const g = { ...parseGuide(raw)!, sources: [{ title: 'lex.uz', url: 'https://lex.uz/docs/1' }] };
    const t = guideToText('Ish haqi', g, 'ru');
    expect(t).toContain('1. Talabnoma bering');
    expect(t).toContain('Источники:');
    expect(t).toContain('https://lex.uz/docs/1');
  });
  it("show_guide vositasi: oyna ochadi, javob foydalanuvchi tilida", () => {
    const r = executeTool('show_guide', { title: 'Увольнение', question: 'Меня уволили без предупреждения, что делать?' }, { lang: 'ru' });
    expect(r.action).toEqual({ type: 'show_guide', title: 'Увольнение', question: 'Меня уволили без предупреждения, что делать?' });
    expect(r.say).toMatch(/инструкци/);
  });
  it('juda qisqa savol rad etiladi', () => expect(executeTool('show_guide', { title: 'x', question: 'nima' }).action).toBeUndefined());
});
