// Bitta HTML qachon ilova, qachon tanishtiruv sahifasi bo'lib ochiladi: sof qoida va <head> dagi skriptning o'zi.
import { describe, expect, it } from 'vitest';
import { inTelegramContainer } from '../src/account';
import { LANDING_THEME_COLOR, renderGateScript } from '../src/landing/gate';
import { pageMode, readModeEnv, resolveMode, type ModeEnv, type ModeWindow } from '../src/landing/mode';

const env = (patch: Partial<ModeEnv> = {}): ModeEnv => ({ pathname: '/', search: '', hash: '', hasProxy: false, hasNotify: false, inFrame: false, ...patch });

/** Oddiy brauzer oynasi: ota-oynasi o'zi, external'da faqat eski qidiruv funksiyalari */
const plainTab = (url = 'https://davoai.uz/'): ModeWindow & Record<string, unknown> => {
  const u = new URL(url);
  const w: ModeWindow & Record<string, unknown> = { location: { pathname: u.pathname, search: u.search, hash: u.hash }, external: { AddSearchProvider() {}, IsSearchProviderInstalled() {} } };
  w.parent = w;
  return w;
};

describe('pageMode: tanishtiruv sahifasi', () => {
  it('uch til manzili — oxirgi chiziqcha bilan ham, usiz ham', () => {
    for (const pathname of ['/', '/ru', '/ru/', '/en', '/en/']) expect(pageMode(env({ pathname }))).toBe('landing');
  });

  it('oddiy brauzerda /?v=abc ham tanishtiruv sahifasi (Mini App manzili Telegram tashqarisida ochilgan)', () => {
    expect(pageMode(env({ search: '?v=abc' }))).toBe('landing');
    expect(pageMode(env({ pathname: '/ru/', search: '?utm_source=google' }))).toBe('landing');
    expect(pageMode(env({ hash: '#faq' }))).toBe('landing');
  });

  it('"open" ga o‘xshash boshqa parametrlar ilovani ochmaydi', () => {
    for (const search of ['?reopen=1', '?opened=1', '?q=open', '?v=open']) expect(pageMode(env({ search }))).toBe('landing');
  });
});

describe('pageMode: ilova', () => {
  it('Telegram’ning har bir yo‘li alohida yetarli', () => {
    expect(pageMode(env({ hash: '#tgWebAppData=query_id%3DAAE&tgWebAppVersion=9.1' }))).toBe('app');
    expect(pageMode(env({ hasProxy: true }))).toBe('app');
    expect(pageMode(env({ hasNotify: true }))).toBe('app');
    expect(pageMode(env({ inFrame: true }))).toBe('app');
  });

  it('Telegram ichida til manzillari ham ilova', () => {
    for (const pathname of ['/', '/ru/', '/en']) expect(pageMode(env({ pathname, hasProxy: true }))).toBe('app');
    expect(pageMode(env({ search: '?v=abc', hash: '#tgWebAppData=x' }))).toBe('app');
  });

  it('ilova yo‘llari: /app, /admin, /shartlar va boshqa har qanday yo‘l', () => {
    for (const pathname of ['/app', '/app/', '/admin', '/shartlar', '/shartlar/', '/index.html', '/ru/app', '/uz', '/RU', '/anything/else']) {
      expect(pageMode(env({ pathname }))).toBe('app');
    }
    expect(pageMode(env({ pathname: '/admin', search: '?v=abc' }))).toBe('app');
  });

  it('advokat kabinetiga havola: ?open=cabinet', () => {
    for (const search of ['?open=cabinet', '?v=abc&open=cabinet', '?open=cabinet&v=abc', '?open', '?open&v=1', '?open=']) {
      expect(pageMode(env({ search }))).toBe('app');
    }
  });

  it('bosh ekranga o‘rnatilgan ilova (brauzer panelisiz oyna): eski belgi "/" ni ochsa ham ilova chiqadi', () => {
    for (const pathname of ['/', '/ru/', '/en']) expect(pageMode(env({ pathname, standalone: true }))).toBe('app');
    // Belgi berilmagan yoki yolg'on bo'lsa — hech narsa o'zgarmaydi (oldingi olti maydonli ko'rinish ham ishlayveradi)
    expect(pageMode(env({ standalone: false }))).toBe('landing');
    expect(pageMode({ pathname: '/', search: '', hash: '', hasProxy: false, hasNotify: false, inFrame: false })).toBe('landing');
  });
});

describe('readModeEnv: oynadan o‘qish', () => {
  it('oddiy brauzer oynasida Telegram belgilari yo‘q', () => {
    expect(readModeEnv(plainTab('https://davoai.uz/ru/?v=1#faq'))).toEqual({ pathname: '/ru/', search: '?v=1', hash: '#faq', hasProxy: false, hasNotify: false, inFrame: false, standalone: false });
  });

  it('o‘rnatilgan ilova oynasi: iPhone’da navigator.standalone, boshqa brauzerlarda display-mode', () => {
    const ios = plainTab();
    ios.navigator = { standalone: true };
    expect(readModeEnv(ios).standalone).toBe(true);
    ios.navigator = { standalone: 'yes' }; // faqat aniq `true`
    expect(readModeEnv(ios).standalone).toBe(false);

    const asked: unknown[] = [];
    const pwa = plainTab();
    pwa.matchMedia = function (this: unknown, query: string) {
      asked.push(this === pwa, query);
      return { matches: query === '(display-mode: standalone)' };
    };
    expect(readModeEnv(pwa).standalone).toBe(true);
    // matchMedia oynaning o'zida chaqiriladi (brauzerda boshqa `this` bilan xato beradi)
    expect(asked).toEqual([true, '(display-mode: standalone)']);

    const tab = plainTab();
    tab.navigator = { standalone: false };
    tab.matchMedia = () => ({ matches: false });
    expect(readModeEnv(tab).standalone).toBe(false);
    expect(pageMode(readModeEnv(tab))).toBe('landing');

    // So'rov xato bersa — o'rnatilmagan deb olinadi, qolgan belgilar o'qilaveradi
    const broken = plainTab('https://davoai.uz/en/');
    broken.matchMedia = () => {
      throw new Error('no media');
    };
    expect(readModeEnv(broken)).toMatchObject({ pathname: '/en/', standalone: false });
    // Bu Telegram belgisi emas: src/account.ts uni Telegram deb hisoblamaydi
    expect(inTelegramContainer(pwa)).toBe(false);
    expect(readModeEnv(pwa)).toMatchObject({ hasProxy: false, hasNotify: false, inFrame: false });
  });

  it('uch yo‘lning har biri taniladi', () => {
    const proxy = plainTab();
    proxy.TelegramWebviewProxy = { postEvent() {} };
    expect(readModeEnv(proxy).hasProxy).toBe(true);

    const notify = plainTab();
    notify.external = { notify() {} };
    expect(readModeEnv(notify).hasNotify).toBe(true);
    notify.external = 'notify'; // obyekt emas: xato ham chiqmaydi
    expect(readModeEnv(notify).hasNotify).toBe(false);

    const frame = plainTab();
    frame.parent = { name: 'web.telegram.org' };
    expect(readModeEnv(frame).inFrame).toBe(true);
  });

  it('src/account.ts dagi inTelegramContainer bilan bir xil xulosa beradi', () => {
    const samples: (ModeWindow & Record<string, unknown>)[] = [plainTab(), plainTab(), plainTab(), plainTab(), plainTab()];
    samples[1].TelegramWebviewProxy = {};
    samples[2].external = function notifyHost() {};
    (samples[2].external as { notify?: unknown }).notify = () => {};
    samples[3].parent = {};
    samples[4].external = null;
    for (const w of samples) {
      const e = readModeEnv(w);
      expect(e.hasProxy || e.hasNotify || e.inFrame).toBe(inTelegramContainer(w));
    }
  });

  it('bitta belgiga tegib bo‘lmasa, qolganlari baribir o‘qiladi', () => {
    const hostile: ModeWindow = {
      location: { pathname: '/', search: '', hash: '' },
      get external(): unknown {
        throw new Error('blocked');
      },
      TelegramWebviewProxy: {},
    };
    expect(readModeEnv(hostile)).toMatchObject({ hasProxy: true, hasNotify: false, inFrame: false });
    const noLocation = { TelegramWebviewProxy: {} } as unknown as ModeWindow;
    expect(pageMode(readModeEnv(noLocation))).toBe('app');
  });
});

describe('resolveMode: yakuniy qaror (src/main.tsx)', () => {
  it('<head> skripti "app" degan bo‘lsa — ilova, qoida qayta so‘ralmaydi', () => {
    expect(resolveMode('app', plainTab())).toBe('app');
    expect(resolveMode('app', plainTab('https://davoai.uz/ru/'))).toBe('app');
  });

  it('"landing" degani qayta tekshiriladi: Telegram belgisi skriptdan keyin paydo bo‘lgan bo‘lsa — ilova', () => {
    const late = plainTab();
    expect(resolveMode('landing', late)).toBe('landing');
    late.TelegramWebviewProxy = { postEvent() {} };
    expect(resolveMode('landing', late)).toBe('app');
    // Skript matni buzilib, hammaga "landing" qo'ygan bo'lsa ham ilova manzillari ilova bo'lib ochiladi
    for (const url of ['https://davoai.uz/app', 'https://davoai.uz/admin', 'https://davoai.uz/shartlar', 'https://davoai.uz/?open=cabinet', 'https://davoai.uz/#tgWebAppData=x']) {
      expect(resolveMode('landing', plainTab(url)), url).toBe('app');
    }
  });

  it('skript ishlamagan yoki notanish qiymat qo‘ygan bo‘lsa — qoidaning o‘zi', () => {
    for (const preset of [undefined, null, '', 'APP', 'other']) {
      expect(resolveMode(preset, plainTab()), String(preset)).toBe('landing');
      expect(resolveMode(preset, plainTab('https://davoai.uz/app')), String(preset)).toBe('app');
    }
  });
});

describe('<head> dagi skript', () => {
  /** Skriptni soxta oyna va hujjat bilan ishga tushiradi: nima yozgani va qaysi fayllarni so'ragani qaytadi */
  const run = (w: ModeWindow, opts: Parameters<typeof renderGateScript>[0] = {}) => {
    const attrs: Record<string, string> = {};
    const links: Record<string, string>[] = [];
    const meta = { content: '#08120f' };
    /** Sahifa `error` hodisasiga qo'ygan tinglovchilar (ushlash bosqichida): [hodisa nomi, funksiya, capture] */
    const listeners: [string, (e: unknown) => void, unknown][] = [];
    Object.assign(w, { addEventListener: (type: string, fn: (e: unknown) => void, capture: unknown) => void listeners.push([type, fn, capture]) });
    const document = {
      documentElement: { setAttribute: (k: string, v: string) => void (attrs[k] = v), removeAttribute: (k: string) => void delete attrs[k] },
      head: { appendChild: (l: { a: Record<string, string> }) => void links.push(l.a) },
      createElement: () => {
        const a: Record<string, string> = {};
        return { a, setAttribute: (k: string, v: string) => void (a[k] = v) };
      },
      querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? { setAttribute: (_k: string, v: string) => void (meta.content = v) } : null),
    };
    new Function('window', 'document', renderGateScript(opts))(w, document);
    return { mode: attrs['data-mode'], links, themeColor: meta.content, listeners, attrs };
  };
  const assets = { app: { js: ['/assets/app-main-abc.js', '/assets/vendor-def.js'], css: ['/assets/app-main-123.css'] }, heroImage: '/img/landing/screen-home.webp' };

  it('brauzerda: tanishtiruv rejimi, yorug‘ panel rangi va birinchi rasm darhol so‘raladi; ilova fayllari so‘ralmaydi', () => {
    const r = run(plainTab(), assets);
    expect(r.mode).toBe('landing');
    expect(r.themeColor).toBe(LANDING_THEME_COLOR);
    expect(r.links).toEqual([{ rel: 'preload', as: 'image', href: '/img/landing/screen-home.webp', fetchpriority: 'high' }]);
  });

  it('Telegram ichida: ilova rejimi, ilova fayllari darhol so‘raladi, tanishtiruv rasmi va panel rangiga tegilmaydi', () => {
    const w = plainTab('https://davoai.uz/?v=abc#tgWebAppData=x');
    const r = run(w, assets);
    expect(r.mode).toBe('app');
    expect(r.themeColor).toBe('#08120f');
    expect(r.links).toEqual([
      { rel: 'modulepreload', crossorigin: '', href: '/assets/app-main-abc.js' },
      { rel: 'modulepreload', crossorigin: '', href: '/assets/vendor-def.js' },
      { rel: 'preload', as: 'style', crossorigin: '', href: '/assets/app-main-123.css' },
    ]);
  });

  it('sof qoida bilan bir xil qaror: har xil manzil va oynalar', () => {
    const urls = ['https://davoai.uz/', 'https://davoai.uz/ru', 'https://davoai.uz/en/', 'https://davoai.uz/?v=abc', 'https://davoai.uz/app', 'https://davoai.uz/admin?v=1', 'https://davoai.uz/shartlar', 'https://davoai.uz/?v=1&open=cabinet'];
    for (const url of urls) expect(run(plainTab(url)).mode).toBe(pageMode(readModeEnv(plainTab(url))));
    const framed = plainTab();
    framed.parent = {};
    expect(run(framed).mode).toBe('app');
    const proxied = plainTab('https://davoai.uz/en/');
    proxied.TelegramWebviewProxy = {};
    expect(run(proxied).mode).toBe('app');
    // Bosh ekrandagi eski belgi "/" ni ochadi: o'rnatilgan ilova oynasida tanishtiruv sahifasi emas, ilova chiqadi
    const installed = plainTab();
    installed.navigator = { standalone: true };
    expect(run(installed, assets)).toMatchObject({ mode: 'app', themeColor: '#08120f' });
    const pwa = plainTab('https://davoai.uz/ru/');
    pwa.matchMedia = () => ({ matches: true });
    expect(run(pwa).mode).toBe('app');
  });

  it('kirish skripti yuklanmasa sahifa skriptsiz ko‘rinishga qaytadi: belgi olib tashlanadi', () => {
    const r = run(plainTab(), assets);
    expect(r.listeners.map(([type, , capture]) => [type, capture])).toEqual([['error', true]]);
    const fail = r.listeners[0][1];
    // Rasm, uslub yoki oddiy skript (hisoblagich) xatosi, JS'ning o'z xatosi — tegilmaydi
    for (const target of [{ tagName: 'IMG' }, { tagName: 'LINK' }, { tagName: 'SCRIPT', type: '' }, { tagName: 'SCRIPT', type: 'text/javascript' }, {}, undefined]) fail({ target });
    fail(undefined);
    expect(r.attrs['data-mode']).toBe('landing');
    fail({ target: { tagName: 'SCRIPT', type: 'module' } });
    expect(r.attrs['data-mode']).toBeUndefined();
    // Ilova rejimida tinglovchi qo'yilmaydi; addEventListener'siz oynada ham skript yiqilmaydi
    expect(run(plainTab('https://davoai.uz/app'), assets).listeners).toEqual([]);
    const bare = plainTab();
    const attrs: Record<string, string> = {};
    const doc = { documentElement: { setAttribute: (k: string, v: string) => void (attrs[k] = v) }, head: { appendChild() {} }, createElement: () => ({ setAttribute() {} }), querySelector: () => null };
    expect(() => new Function('window', 'document', renderGateScript(assets))(bare, doc)).not.toThrow();
    expect(attrs['data-mode']).toBe('landing');
  });

  it('fayllar ro‘yxatisiz ham ishlaydi (dev rejimi)', () => {
    expect(run(plainTab('https://davoai.uz/app'))).toMatchObject({ mode: 'app', links: [] });
    expect(run(plainTab())).toMatchObject({ mode: 'landing', links: [] });
  });

  it('eski WebView tushunadigan uslubda va HTML ichida xavfsiz', () => {
    const code = renderGateScript({ ...assets, heroImage: '/img/</script><b>.webp' });
    expect(code).not.toMatch(/=>|\?\.|\?\?|\bconst\b|\blet\b|`|\basync\b|\bclass\b/);
    expect(code).not.toContain('</');
    expect(code).not.toContain('<!--');
  });
});
