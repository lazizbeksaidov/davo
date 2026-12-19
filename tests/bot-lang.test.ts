// Bot tili: doim o'zbekcha boshlanadi, faqat foydalanuvchi tanlasa o'zgaradi. Baza o'rnida xotiradagi soxta nusxa.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = new Map<string, Record<string, unknown>>();
const state = { down: false, off: false };
vi.mock('../src/server/store.js', () => ({
  getDb: async () =>
    state.off
      ? null
      : {
          doc: (path: string) => ({
            get: async () => {
              if (state.down) throw new Error('unavailable');
              return { data: () => docs.get(path) };
            },
            set: async (data: Record<string, unknown>) => {
              if (state.down) throw new Error('unavailable');
              docs.set(path, { ...docs.get(path), ...data });
            },
          }),
        },
}));

const L = await import('../src/server/bot-lang');

beforeEach(() => {
  docs.clear();
  state.down = false;
  state.off = false;
  L.resetBotLang();
});

describe('bot tili', () => {
  it("tanlanmagan bo'lsa o'zbekcha — hisobda boshqa til yozilgan bo'lsa ham", async () => {
    docs.set('accounts/1', { lang: 'en' }); // eski yozuv: Telegram ilovasi tilidan olingan, tanlov emas
    expect(L.botLang(1)).toBe('uz');
    expect(await L.primeLang(1)).toBe('uz');
    expect(L.botLang(1)).toBe('uz');
    expect(L.botLang(undefined)).toBe('uz');
  });

  it('tanlangan til darhol kuchga kiradi va hisobga yoziladi', async () => {
    await L.pickLang(7, 'ru');
    expect(L.botLang(7)).toBe('ru');
    expect(docs.get('accounts/7')).toEqual({ langPick: 'ru', lang: 'ru' });
    expect(L.botLang(8)).toBe('uz'); // boshqa odamga ta'sir qilmaydi
  });

  it("boshqa serverda tanlangan til keyingi xabardayoq o'qiladi", async () => {
    docs.set('accounts/7', { langPick: 'en', name: 'Ali' });
    expect(await L.primeLang(7)).toBe('en');
    docs.set('accounts/7', { langPick: 'uz' });
    expect(await L.primeLang(7)).toBe('uz'); // har yangilanishda qayta o'qiladi, eskisi esda qolmaydi
  });

  it("noto'g'ri qiymat o'zbekchaga qaytadi", async () => {
    docs.set('accounts/7', { langPick: 'de' });
    expect(await L.primeLang(7)).toBe('uz');
  });

  it("baza javob bermasa yoki ulanmagan bo'lsa oxirgi tanlov saqlanadi", async () => {
    await L.pickLang(7, 'ru');
    state.down = true;
    expect(await L.primeLang(7)).toBe('ru');
    await L.pickLang(7, 'en'); // yozib bo'lmasa ham shu suhbatda kuchga kiradi
    expect(L.botLang(7)).toBe('en');
    state.down = false;
    state.off = true;
    expect(await L.primeLang(7)).toBe('en');
    expect(await L.primeLang(99)).toBe('uz');
  });

  it('tugmalar: uch til, boshqa qiymat qabul qilinmaydi', () => {
    expect(L.langRow().map((b) => b.callback_data)).toEqual(['lang:uz', 'lang:ru', 'lang:en']);
    expect(L.LANG_CB_RE.test('lang:ru')).toBe(true);
    for (const bad of ['lang:de', 'lang:', 'lang:ru:x', 'xlang:ru']) expect(L.LANG_CB_RE.test(bad)).toBe(false);
  });
});
