// Bot tili: doim o'zbekcha boshlanadi, faqat foydalanuvchi tanlasa o'zgaradi. Baza o'rnida xotiradagi soxta nusxa.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = new Map<string, Record<string, unknown>>();
const state = { down: false, off: false, healthy: true, hang: false };
vi.mock('../src/server/store.js', () => ({
  // Baza holati (store.ts uzgichi): ishlamayotgan bazadan til o'qilmaydi
  dbHealthy: () => state.healthy,
  getDb: async () =>
    state.off
      ? null
      : {
          doc: (path: string) => ({
            get: async () => {
              if (state.hang) return new Promise<never>(() => {}); // baza osilib qoldi: javob ham, xato ham yo'q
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
  state.healthy = true;
  state.hang = false;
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

  it("til o'qilishi yangilanishni ushlab qolmaydi: baza osilib qolsa 1,5 soniyadan ortiq kutilmaydi, uzgich ochiq bo'lsa umuman o'qilmaydi", async () => {
    await L.pickLang(7, 'ru');
    state.hang = true;
    vi.useFakeTimers();
    try {
      let got: string | undefined;
      void L.primeLang(7).then((v) => (got = v));
      await vi.advanceTimersByTimeAsync(1400);
      expect(got).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      expect(got).toBe('ru'); // oxirgi ma'lum til
      let other: string | undefined;
      void L.langFor(8).then((v) => (other = v));
      await vi.advanceTimersByTimeAsync(1600);
      expect(other).toBe('uz');
    } finally {
      vi.useRealTimers();
    }
    // Baza hozirgina javob bermagan: so'rov yuborilmaydi — javob darhol
    state.healthy = false;
    expect(await L.primeLang(7)).toBe('ru');
  });

  it('tugmalar: uch til, boshqa qiymat qabul qilinmaydi', () => {
    expect(L.langRow().map((b) => b.callback_data)).toEqual(['lang:uz', 'lang:ru', 'lang:en']);
    expect(L.LANG_CB_RE.test('lang:ru')).toBe(true);
    for (const bad of ['lang:de', 'lang:', 'lang:ru:x', 'xlang:ru']) expect(L.LANG_CB_RE.test(bad)).toBe(false);
  });

  it("tugma qaysi oynada turganini olib yuradi: til almashgach o'sha oyna qayta yuboriladi", () => {
    expect(L.langRow('lawyer').map((b) => b.callback_data)).toEqual(['lang:uz:lawyer', 'lang:ru:lawyer', 'lang:en:lawyer']);
    expect(L.langRow('need').map((b) => b.callback_data)).toEqual(['lang:uz:need', 'lang:ru:need', 'lang:en:need']);
    expect(L.langRow('need').map((b) => b.text)).toEqual(L.langRow().map((b) => b.text)); // yozuvi o'zgarmaydi
    expect(L.LANG_CB_RE.exec('lang:ru:need')?.slice(1)).toEqual(['ru', 'need']);
    expect(L.LANG_CB_RE.exec('lang:en:lawyer')?.slice(1)).toEqual(['en', 'lawyer']);
    expect(L.LANG_CB_RE.exec('lang:uz')?.slice(1)).toEqual(['uz', undefined]); // belgisiz — salomlashuv
    for (const bad of ['lang:ru:', 'lang:ru:admin', 'lang:de:need', 'lang:ru:need:x', 'lang:ru:need ']) expect(L.LANG_CB_RE.test(bad)).toBe(false);
  });

  it("boshqa odamga xabar tili — uning o'zi tanlagani; hisobdagi eski `lang` hisobga olinmaydi", async () => {
    docs.set('accounts/5', { langPick: 'ru', lang: 'en' });
    docs.set('accounts/6', { lang: 'en' }); // tanlamagan: `lang` Telegram ilovasi tilidan olingan
    docs.set('accounts/7', { langPick: 'de' });
    expect(await L.langFor(5)).toBe('ru');
    expect(await L.langFor(6)).toBe('uz');
    expect(await L.langFor(7)).toBe('uz');
    expect(await L.langFor(404)).toBe('uz');
    expect(L.botLang(5)).toBe('uz'); // boshqa odamning tilini o'qish shu yangilanishdagi foydalanuvchi tiliga ta'sir qilmaydi
  });

  it("boshqa odamning tilini o'qib bo'lmasa — oxirgi ma'lum tili, u ham bo'lmasa o'zbekcha", async () => {
    docs.set('accounts/5', { langPick: 'ru' });
    await L.primeLang(5);
    state.down = true;
    expect(await L.langFor(5)).toBe('ru');
    expect(await L.langFor(6)).toBe('uz');
    state.down = false;
    state.off = true;
    expect(await L.langFor(5)).toBe('ru');
    expect(await L.langFor(6)).toBe('uz');
  });
});
