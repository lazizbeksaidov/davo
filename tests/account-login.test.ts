// Telegram ichida kirish qoidalarining sof qismi: sahifa Telegram oynasidami, manzildagi ma'lumot kimniki va saqlangan hisobni almashtirish mumkinmi.
import { describe, expect, it } from 'vitest';
import { failOf, hashInitData, initDataUser, inTelegramContainer, maySignIn } from '../src/account';

/** Oddiy brauzer oynasi: o'zining ota-oynasi o'zi, external'da faqat eski qidiruv funksiyalari bor */
const plainTab = () => {
  const w: Record<string, unknown> = { external: { AddSearchProvider() {}, IsSearchProviderInstalled() {} } };
  w.parent = w;
  return w;
};

const user = (u: Record<string, unknown>) => `query_id=AAE&user=${encodeURIComponent(JSON.stringify(u))}&auth_date=1797660000&hash=abc`;

describe('sahifa Telegram oynasi ichidami (rasmiy skript ishlatadigan uch yo‘l)', () => {
  it('oddiy brauzer oynasi — yo‘q', () => {
    expect(inTelegramContainer(plainTab())).toBe(false);
    const bare: Record<string, unknown> = {};
    bare.parent = bare;
    expect(inTelegramContainer(bare)).toBe(false);
    expect(inTelegramContainer({})).toBe(false); // ota-oyna noma'lum: iframe deb olinmaydi
    expect(inTelegramContainer({ parent: null, external: null, TelegramWebviewProxy: undefined })).toBe(false);
  });

  it('telefon va kompyuter ilovalari: TelegramWebviewProxy', () => {
    const w = plainTab();
    w.TelegramWebviewProxy = { postEvent() {} };
    expect(inTelegramContainer(w)).toBe(true);
  });

  it('eski Windows ilovasi: external.notify', () => {
    const w = plainTab();
    w.external = { notify() {} };
    expect(inTelegramContainer(w)).toBe(true);
    // external obyekt bo'lmasa xato chiqmaydi
    w.external = 'notify';
    expect(inTelegramContainer(w)).toBe(false);
  });

  it('brauzerdagi Telegram: sahifa iframe ichida', () => {
    const w = plainTab();
    w.parent = { name: 'web.telegram.org' };
    expect(inTelegramContainer(w)).toBe(true);
  });

  it('oynaga tegib bo‘lmasa (xato) — yo‘q deb olinadi', () => {
    const hostile = {
      get TelegramWebviewProxy(): unknown {
        throw new Error('blocked');
      },
    };
    expect(inTelegramContainer(hostile)).toBe(false);
  });
});

describe('manzildagi Mini App ma’lumoti', () => {
  it('# qismidan olinadi', () => {
    expect(hashInitData('#tgWebAppData=query_id%3DAAE%26user%3D%257B%2522id%2522%253A7%257D&tgWebAppVersion=9.1')).toBe('query_id=AAE&user=%7B%22id%22%3A7%7D');
    expect(hashInitData('tgWebAppData=abc')).toBe('abc');
    for (const h of ['', '#', '#section', '#tgWebAppVersion=9.1', '#tgWebAppData=']) expect(hashInitData(h)).toBe('');
  });

  it('kimga tegishli ekani o‘qiladi (imzo serverda tekshiriladi)', () => {
    expect(initDataUser(user({ id: 7001, first_name: 'Ali', last_name: 'Valiyev', username: 'ali_v' }))).toEqual({ id: 7001, name: 'Ali Valiyev', username: 'ali_v' });
    expect(initDataUser(user({ id: 7001, first_name: 'Ali' }))).toEqual({ id: 7001, name: 'Ali', username: null });
    expect(initDataUser(user({ id: '7001', username: 'ali_v' }))).toEqual({ id: 7001, name: 'ali_v', username: 'ali_v' });
  });

  it('o‘qib bo‘lmaydigan ma’lumot — null (taxmin qilinmaydi)', () => {
    for (const bad of ['', 'user=', 'user=%7Bbroken', 'user=null', 'user=5', 'query_id=AAE&hash=abc', user({ id: 0 }), user({ id: -5 }), user({ id: 1.5 }), user({ id: 'abc' }), user({ first_name: 'Ali' })]) expect(initDataUser(bad)).toBeNull();
  });
});

describe('saqlangan hisob jimgina almashtirilmaydi', () => {
  it('hisob saqlanmagan bo‘lsa — kirish mumkin', () => {
    expect(maySignIn(undefined, 7001, false)).toBe(true);
    expect(maySignIn(undefined, undefined, false)).toBe(true); // kimligini server aniqlaydi
  });

  it('o‘sha hisobning o‘zi — kirish mumkin (sessiya yangilanadi)', () => expect(maySignIn(5005, 5005, false)).toBe(true));

  it('boshqa hisob — faqat odam o‘zi tanlasa', () => {
    expect(maySignIn(5005, 7001, false)).toBe(false);
    expect(maySignIn(5005, 7001, true)).toBe(true);
  });

  it('kimligi o‘qilmagan ma’lumot ham boshqa hisob deb olinadi', () => {
    expect(maySignIn(5005, undefined, false)).toBe(false);
    expect(maySignIn(5005, initDataUser('user=%7Bbroken')?.id, false)).toBe(false);
  });

  it('tekshiruvdagi holat: 5005 saqlangan, havolada 7001 ning ma’lumoti', () => {
    const planted = user({ id: 7001, first_name: 'Begona' });
    // Oddiy brauzer oynasida ma'lumot umuman olinmaydi...
    expect(inTelegramContainer(plainTab())).toBe(false);
    // ...Telegram oynasi ichida esa saqlangan 5005 o'rniga 7001 o'zi kirib qolmaydi
    expect(maySignIn(5005, initDataUser(planted)?.id, false)).toBe(false);
  });
});

describe('kirish o‘tmaganda sabab', () => {
  it('imzo yoki muddat o‘tmadi — eskirgan (qayta urinish yordam bermaydi)', () => {
    expect(failOf(401)).toBe('stale');
    expect(failOf(403)).toBe('stale');
  });
  it('juda ko‘p urinish', () => expect(failOf(429)).toBe('many'));
  it('qolgani — server javob bermadi (qayta urinish mumkin)', () => {
    for (const s of [500, 502, 503, 504, 400, 0]) expect(failOf(s)).toBe('network');
  });
});
