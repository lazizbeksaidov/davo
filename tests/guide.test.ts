import { describe, expect, it } from 'vitest';
import { executeTool } from '../src/agent/tools';
import { guideToText, parseGuide } from '../src/domain/guide';
import { linkActs } from '../src/domain/legal-acts';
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

  it("manba topilmasa ham bot matnida qonun matniga havola bo'ladi, ogohlantirish yo'q", () => {
    const g = { ...parseGuide(raw)!, acts: [{ title: 'Mehnat kodeksi', url: 'https://lex.uz/docs/-6257288' }] };
    const t = guideToText('Ish haqi', g, 'uz');
    expect(t).toContain('Qonun matni — lex.uz:');
    expect(t).toContain('https://lex.uz/docs/-6257288');
    expect(t).not.toMatch(/topilmadi/);
    // Qidiruv manbasida bor manzil ikkinchi marta yozilmaydi
    const dup = guideToText('Ish haqi', { ...g, sources: [{ title: 'lex.uz', url: 'https://lex.uz/docs/-6257288' }] }, 'uz');
    expect(dup.match(/docs\/-6257288/g)).toHaveLength(1);
  });
});

describe('qonuniy asosdagi hujjatlarga lex.uz havolasi', () => {
  const urls = (basis: string[], lang: 'uz' | 'ru' | 'en' = 'uz') => linkActs(basis, lang).map((a) => a.url);

  it("o'zbekcha: kodeks nomi lotincha matnga olib boradi", () => {
    expect(linkActs(["Jinoyat-protsessual kodeksi, 158-modda — shaxsiy tintuv"], 'uz')).toEqual([{ title: 'Jinoyat-protsessual kodeksi', url: 'https://lex.uz/docs/-111460' }]);
    expect(urls(['Mehnat kodeksining 161-moddasi — ish haqini to‘lash muddati'])).toEqual(['https://lex.uz/docs/-6257288']);
    expect(urls(["Ma’muriy javobgarlik to‘g‘risidagi kodeks, 194-modda"])).toEqual(['https://lex.uz/docs/-97664']);
    expect(urls(['Konstitutsiyaning 31-moddasi'])).toEqual(['https://lex.uz/docs/-6445145']);
  });

  it("o'xshash nomlar adashmaydi", () => {
    expect(urls(['Jinoyat kodeksi, 168-modda'])).toEqual(['https://lex.uz/docs/-111453']);
    expect(urls(['Fuqarolik protsessual kodeksi, 189-modda'])).toEqual(['https://lex.uz/docs/-3517337']);
    expect(urls(["Ma'muriy sud ishlarini yuritish to'g'risidagi kodeks, 186-modda"])).toEqual(['https://lex.uz/docs/-3527353']);
    expect(urls(['Гражданский процессуальный кодекс, статья 189'], 'ru')).toEqual(['https://lex.uz/ru/docs/3517334']);
    expect(urls(['Уголовно-процессуальный кодекс, статья 158'], 'ru')).toEqual(['https://lex.uz/ru/docs/111463']);
  });

  it("Fuqarolik kodeksi: modda raqamiga qarab birinchi yoki ikkinchi qism", () => {
    expect(urls(['Fuqarolik kodeksi, 327-modda — pul majburiyati'])).toEqual(['https://lex.uz/docs/-111189']);
    expect(urls(['Fuqarolik kodeksi, 734-modda — qarz shartnomasi'])).toEqual(['https://lex.uz/docs/-180552']);
    expect(urls(['Гражданский кодекс, статья 734'], 'ru')).toEqual(['https://lex.uz/ru/docs/180550']);
    expect(urls(['Civil Code, Article 327'], 'en')).toEqual(['https://lex.uz/docs/-111189']);
  });

  it('rus va kirill yozuvidagi nomlar ham taniladi; ruscha matn bo‘lmasa o‘zbekchasi beriladi', () => {
    expect(linkActs(['Трудовой кодекс, статья 161'], 'ru')).toEqual([{ title: 'Трудовой кодекс', url: 'https://lex.uz/ru/docs/6257291' }]);
    expect(urls(['Меҳнат кодекси, 161-модда'])).toEqual(['https://lex.uz/docs/-6257288']);
    // Advokatura va davlat boji qonunlarining ruscha matni ham bor (lex.uz/ru/docs/58372, 4680955) — rus tilida o'shanga ochiladi
    expect(urls(['Закон «Об адвокатуре», статья 9-1'], 'ru')).toEqual(['https://lex.uz/ru/docs/58372']);
    expect(urls(['Закон «О государственной пошлине», статья 8'], 'ru')).toEqual(['https://lex.uz/ru/docs/4680955']);
    expect(urls(["«Davlat boji to'g'risida»gi Qonun, 8-modda"])).toEqual(['https://lex.uz/docs/-4680944']);
    expect(urls(['Family Code, Article 99'], 'en')).toEqual(['https://lex.uz/docs/-104720']);
  });

  it("takror va notanish hujjat: havola bir marta, taxminiy manzil yo'q", () => {
    expect(urls(['Oila kodeksi, 99-modda', 'Oila kodeksi, 142-modda', 'Mehnat kodeksi, 217-modda'])).toEqual(['https://lex.uz/docs/-104720', 'https://lex.uz/docs/-6257288']);
    expect(urls(["Vazirlar Mahkamasining 758-son qarori, 8-band", 'Pensiya to‘g‘risidagi qonun'])).toEqual([]);
    expect(urls([])).toEqual([]);
  });
});
