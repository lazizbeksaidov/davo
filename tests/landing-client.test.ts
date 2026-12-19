// Tanishtiruv sahifasining brauzerdagi kichik qismi: tilni ilovaga yetkazish, statistika (faqat raqam berilganda) va
// kirish nuqtasining bo'linishi (tanishtiruv sahifasi ilova kodini, ilova esa statistikani tortib kelmasligi kerak).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TERMS_SECTIONS } from '../src/domain/terms';
import dict from '../src/i18n-dict.json';
import { counterIds, startAnalytics } from '../src/landing/analytics';
import { activeChapter, keepLang, onLinkClick, tour, type Goal } from '../src/landing/landing';
import { RETRY_MS, failText, loadWithRetry } from '../src/main';

const SRC = join(import.meta.dirname, '../src');
const source = (file: string) => readFileSync(join(SRC, file), 'utf8');
/** Fayldagi import manzillari (statik va dinamik) */
const imports = (code: string) => [...code.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)].map((m) => m[1]);

const store = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('keepLang: ilova sahifa tilida ochiladi', () => {
  it('til hali tanlanmagan bo‘lsa — sahifa tili saqlanadi', () => {
    for (const lang of ['uz', 'ru', 'en']) {
      const s = store();
      keepLang(lang, () => s);
      expect(s.data.get('davo_lang')).toBe(lang);
    }
  });

  it('avval tanlangan til o‘zgartirilmaydi', () => {
    const s = store({ davo_lang: 'ru' });
    keepLang('en', () => s);
    expect(s.data.get('davo_lang')).toBe('ru');
  });

  it('sahifaning o‘zi avval yozgan til yangilanadi: o‘zbekcha sahifadan keyin ruscha sahifadan kirilsa — ruscha', () => {
    const s = store();
    keepLang('uz', () => s);
    keepLang('ru', () => s);
    expect(s.data.get('davo_lang')).toBe('ru');
    keepLang('en', () => s);
    expect(s.data.get('davo_lang')).toBe('en');
  });

  it('ilova ichida boshqa til tanlangan bo‘lsa, sahifa uni endi o‘zgartirmaydi', () => {
    const s = store();
    keepLang('uz', () => s);
    // Ilovadagi til tugmasi (src/lang.ts: setLang) faqat davo_lang ni yozadi
    s.setItem('davo_lang', 'ru');
    keepLang('en', () => s);
    expect(s.data.get('davo_lang')).toBe('ru');
    // Yaroqsiz qiymat ham odamniki deb olinadi: ustidan yozilmaydi
    const odd = store({ davo_lang: 'de' });
    keepLang('en', () => odd);
    expect(odd.data.get('davo_lang')).toBe('de');
  });

  it('notanish til yozilmaydi', () => {
    const s = store();
    for (const lang of ['de', '', 'UZ', null, undefined]) keepLang(lang, () => s);
    expect(s.data.size).toBe(0);
  });

  it('xotiraga tegib bo‘lmasa xato chiqmaydi', () => {
    expect(() =>
      keepLang('uz', () => {
        throw new Error('SecurityError');
      }),
    ).not.toThrow();
    expect(() => keepLang('uz', () => ({ getItem: () => null, setItem: () => void (null as never as { x: 1 }).x }))).not.toThrow();
    // Brauzersiz muhitda (odatiy xotira yo'q) ham jim o'tadi
    expect(() => keepLang('uz')).not.toThrow();
  });
});

describe('onLinkClick: ilovaga olib kiradigan havola va statistika maqsadi', () => {
  const link = (attrs: Record<string, string>) => ({ hasAttribute: (k: string) => k in attrs, getAttribute: (k: string) => attrs[k] ?? null });
  const click = (attrs: Record<string, string> | null, lang: string, s = store()) => {
    const goals: Goal[] = [];
    onLinkClick(attrs && link(attrs), lang, (g) => goals.push(g), () => s);
    return { goals, saved: s.data.get('davo_lang') };
  };

  it('shartlar havolasi (maqsadsiz): til saqlanadi, statistikaga hech narsa bormaydi', () => {
    for (const lang of ['uz', 'ru', 'en']) expect(click({ href: '/shartlar', 'data-app': '' }, lang)).toEqual({ goals: [], saved: lang });
  });

  it('«Brauzerda sinab ko‘rish»: til saqlanadi va maqsad yuboriladi', () => {
    expect(click({ href: '/app', 'data-app': '', 'data-goal': 'cta_web' }, 'ru')).toEqual({ goals: ['cta_web'], saved: 'ru' });
  });

  it('Telegram’ga olib boradigan havolalar: faqat maqsad, til saqlanmaydi', () => {
    expect(click({ href: 'https://t.me/mydavo_bot', 'data-goal': 'cta_telegram' }, 'en')).toEqual({ goals: ['cta_telegram'], saved: undefined });
    expect(click({ href: 'https://t.me/mydavo_bot?start=lawyer', 'data-goal': 'cta_lawyer' }, 'uz')).toEqual({ goals: ['cta_lawyer'], saved: undefined });
  });

  it('boshqa joy bosilsa yoki maqsad nomi notanish bo‘lsa — hech narsa', () => {
    expect(click(null, 'ru')).toEqual({ goals: [], saved: undefined });
    expect(click({ href: '#faq' }, 'ru')).toEqual({ goals: [], saved: undefined });
    expect(click({ href: '/x', 'data-goal': 'something_else' }, 'ru')).toEqual({ goals: [], saved: undefined });
  });
});

describe('«Davo nima qiladi»: telefondagi rasm ekrandagi bo‘limga mos', () => {
  const el = () => {
    const on = new Set<string>();
    return { on, classList: { toggle: (name: string, force: boolean) => (force ? on.add(name) : on.delete(name), force) } };
  };
  /** Soxta sahifa va kuzatuvchi: `cross(i, started)` — i-bo'lim tepasi ekran o'rtasidan o'tdi (yoki qaytib chiqdi) */
  const page = () => {
    const chapters = [el(), el(), el(), el()];
    const shots = [el(), el(), el(), el()];
    const removed: string[] = [];
    const doc = {
      querySelectorAll: (sel: string) => (sel === '.lp-chapter' ? chapters : sel === '.lp-phone-stage img' ? shots : []),
      documentElement: { removeAttribute: (name: string) => void removed.push(name) },
    } as never as Document;
    const seen: { margin?: string; watched: unknown[]; fire?: (entries: { target: unknown; isIntersecting: boolean }[]) => void } = { watched: [] };
    class Observer {
      constructor(onChange: (entries: { target: Element; isIntersecting: boolean }[]) => void, options: { rootMargin: string }) {
        seen.fire = onChange as never;
        seen.margin = options.rootMargin;
      }
      observe(target: Element) {
        seen.watched.push(target);
      }
    }
    const active = () => ({ chapters: chapters.map((c) => c.on.has('is-active')), shots: shots.map((c) => c.on.has('is-active')) });
    const cross = (...changes: [number, boolean][]) => seen.fire!(changes.map(([i, started]) => ({ target: chapters[i], isIntersecting: started })));
    const only = (i: number) => [0, 1, 2, 3].map((n) => n === i);
    return { doc, Observer, seen, removed, active, cross, only, chapters };
  };

  it('faol bo‘lim — boshlangan bo‘limlarning oxirgisi', () => {
    expect(activeChapter([])).toBe(0);
    expect(activeChapter([false, false, false, false])).toBe(0);
    expect(activeChapter([true, false, false, false])).toBe(0);
    expect(activeChapter([true, true, false, false])).toBe(1);
    expect(activeChapter([true, true, true, true])).toBe(3);
  });

  it('pastga surilganda bo‘limlar navbat bilan faollashadi; kuzatiladigan joy — ekran o‘rtasidan yuqorisi', () => {
    const p = page();
    tour(p.doc, p.Observer);
    expect(p.seen.watched).toEqual(p.chapters);
    // Tepaga cheksiz ochiq, pastdan ekranning yarmi olib tashlangan: bo'lim tepasi o'rtadan o'tgach «boshlangan» bo'ladi
    expect(p.seen.margin).toBe('100000px 0px -50% 0px');
    p.cross([0, false], [1, false], [2, false], [3, false]);
    expect(p.active()).toEqual({ chapters: p.only(0), shots: p.only(0) });
    p.cross([0, true]);
    p.cross([1, true]);
    expect(p.active()).toEqual({ chapters: p.only(1), shots: p.only(1) });
    p.cross([2, true]);
    expect(p.active()).toEqual({ chapters: p.only(2), shots: p.only(2) });
  });

  it('orqaga surilganda oldingi bo‘lim qaytadi (eski kod oxirgi kirgan bo‘limda qotib qolardi)', () => {
    const p = page();
    tour(p.doc, p.Observer);
    p.cross([0, true], [1, true], [2, true]);
    expect(p.active().shots).toEqual(p.only(2));
    // 3-bo'lim tepasi yana ekran o'rtasidan pastga tushdi: ekranda 2-bo'lim
    p.cross([2, false]);
    expect(p.active()).toEqual({ chapters: p.only(1), shots: p.only(1) });
    p.cross([1, false], [0, false]);
    expect(p.active().shots).toEqual(p.only(0));
  });

  it('sahifa bo‘limdan pastda ochilgan bo‘lsa (holat tiklangan) — oxirgi bo‘limning rasmi turadi', () => {
    const p = page();
    tour(p.doc, p.Observer);
    p.cross([0, true], [1, true], [2, true], [3, true]);
    expect(p.active()).toEqual({ chapters: p.only(3), shots: p.only(3) });
    // Begona element haqidagi xabar holatni buzmaydi
    p.seen.fire!([{ target: {}, isIntersecting: false }]);
    expect(p.active().shots).toEqual(p.only(3));
  });

  it('kuzatuvchisi yo‘q brauzerda belgi olib tashlanadi: CSS har bo‘limni o‘z skrinshoti bilan ko‘rsatadi', () => {
    const p = page();
    tour(p.doc, undefined);
    expect(p.removed).toEqual(['data-mode']);
    // Bo'lim yo'q sahifada (boshqa hujjat) hech narsaga tegilmaydi
    const empty = { querySelectorAll: () => [], documentElement: { removeAttribute: () => p.removed.push('x') } } as never as Document;
    tour(empty, undefined);
    tour(empty, p.Observer);
    expect(p.removed).toEqual(['data-mode']);
  });
});

describe('statistika: faqat hisoblagich raqami berilganda', () => {
  const page = () => {
    const scripts: { async: boolean; src: string }[] = [];
    const w: { ym?: any; dataLayer?: unknown[] } = {};
    const d = { createElement: () => ({ async: false, src: '' }), head: { appendChild: (s: unknown) => scripts.push(s as (typeof scripts)[number]) } };
    return { w, d, scripts };
  };

  it('raqamlar shakli tekshiriladi', () => {
    expect(counterIds({ ym: '12345678', ga: 'G-AB12CD34EF' })).toEqual({ ym: '12345678', ga: 'G-AB12CD34EF' });
    expect(counterIds({ ym: ' 98765432 ', ga: ' G-XYZ1234567 ' })).toEqual({ ym: '98765432', ga: 'G-XYZ1234567' });
    for (const bad of [undefined, null, '', 'abc', '12', '123456789012345', 12345678, '1234567"><script>', 'https://evil.example/x.js']) expect(counterIds({ ym: bad }).ym, String(bad)).toBeUndefined();
    for (const bad of [undefined, '', 'UA-12345-1', 'G-', 'G-abc def', 'GTM-ABC123', 'G-AB12&x=1']) expect(counterIds({ ga: bad }).ga, String(bad)).toBeUndefined();
  });

  it('raqam yo‘q yoki yaroqsiz — hech narsa so‘ralmaydi, maqsad yuborish xatosiz o‘tadi', () => {
    for (const env of [{}, { ym: undefined, ga: undefined }, { ym: '', ga: '' }, { ym: 'x', ga: 'UA-1' }]) {
      const p = page();
      const goal = startAnalytics(env, p.w, p.d);
      expect(p.scripts).toEqual([]);
      expect(p.w).toEqual({});
      expect(() => ['cta_telegram', 'cta_web', 'cta_lawyer'].forEach(goal)).not.toThrow();
      expect(p.w).toEqual({});
    }
  });

  it('Yandex Metrika: vebvizorsiz, bosishlar xaritasi va tashqi havolalar bilan', () => {
    const p = page();
    const goal = startAnalytics({ ym: '12345678' }, p.w, p.d);
    expect(p.scripts.map((s) => [s.src, s.async])).toEqual([['https://mc.yandex.ru/metrika/tag.js', true]]);
    expect(p.w.ym.a).toEqual([[12345678, 'init', { clickmap: false, trackLinks: true, accurateTrackBounce: true, webvisor: false }]]);
    expect(typeof p.w.ym.l).toBe('number');
    expect(p.w.dataLayer).toBeUndefined();
    goal('cta_telegram');
    goal('cta_lawyer');
    expect(p.w.ym.a.slice(1)).toEqual([
      [12345678, 'reachGoal', 'cta_telegram'],
      [12345678, 'reachGoal', 'cta_lawyer'],
    ]);
  });

  it('sahifada Metrika allaqachon bo‘lsa, uning navbati almashtirilmaydi', () => {
    const p = page();
    const calls: unknown[][] = [];
    const own = (...a: unknown[]) => void calls.push(a);
    p.w.ym = own;
    startAnalytics({ ym: '12345678' }, p.w, p.d)('cta_web');
    expect(p.w.ym).toBe(own);
    expect(calls.map((c) => c[1])).toEqual(['init', 'reachGoal']);
  });

  it('Google Analytics 4: buyruqlar arguments ko‘rinishida navbatga tushadi', () => {
    const p = page();
    const goal = startAnalytics({ ga: 'G-AB12CD34EF' }, p.w, p.d);
    expect(p.scripts.map((s) => s.src)).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF']);
    expect(p.w.ym).toBeUndefined();
    const layer = p.w.dataLayer as ArrayLike<unknown>[];
    expect(layer.map((c) => Array.from(c).slice(0, 2))).toEqual([['js', expect.any(Date)], ['config', 'G-AB12CD34EF']]);
    // gtag.js massivni buyruq deb tanimaydi: aynan arguments obyekti kerak
    expect(layer.every((c) => Object.prototype.toString.call(c) === '[object Arguments]')).toBe(true);
    goal('cta_web');
    expect(Array.from(layer[2])).toEqual(['event', 'cta_web']);
    // Faqat tashrif statistikasi: reklama uchun shaxsiylashtirish va Google signallari o'chiq
    expect(Array.from(layer[1])[2]).toEqual({ allow_google_signals: false, allow_ad_personalization_signals: false });
  });

  it('shartlarda aytilgan: hisoblagichlar tanishtiruv sahifasida bor, ilovada yo‘q (uch tilda)', () => {
    const items = TERMS_SECTIONS.flatMap((s) => s.items);
    const about = items.filter((x) => x.includes('Yandex Metrika') && x.includes('Google Analytics'));
    expect(about).toHaveLength(1);
    expect(about[0]).toMatch(/brauzerda ochiladigan tanishtiruv sahifasida/);
    expect(about[0]).toMatch(/Telegram Mini App va \/app manzilida — bu hisoblagichlar yuklanmaydi/);
    const [ru, en] = (dict as Record<string, string[]>)[about[0]];
    expect(ru).toMatch(/Яндекс Метрика и Google Analytics/);
    expect(ru).toMatch(/Telegram Mini App и по адресу \/app — эти счётчики не загружаются/);
    expect(en).toMatch(/Yandex Metrika and Google Analytics/);
    expect(en).toMatch(/the Telegram Mini App and \/app — these counters are not loaded/);
    // «Ma'lumot kimga uzatiladi» bo'limida, «uchinchi shaxslarga berilmaydi» degan gapdan keyin darhol turadi va «yana bir holat» deb
    // boshlanadi: o'sha gapdagi istisnolar ro'yxatiga to'rtinchi holat bo'lib qo'shiladi (gapning o'zi tests/cabinet.test.ts da qotirilgan)
    const section = TERMS_SECTIONS.find((s) => s.items.includes(about[0]))!;
    expect(section.title).toMatch(/^6\./);
    const third = section.items.findIndex((x) => x.includes('tashqari uchinchi shaxslarga berilmaydi'));
    expect(third).toBeGreaterThanOrEqual(0);
    expect(section.items.indexOf(about[0])).toBe(third + 1);
    expect(about[0]).toMatch(/^Yana bir holat — tashrif statistikasi/);
    expect(ru).toMatch(/^Ещё один случай — статистика посещений/);
    expect(en).toMatch(/^One more case is visit statistics/);
  });

  it('ikkalasi ham ulangan bo‘lsa maqsad ikkalasiga boradi', () => {
    const p = page();
    const goal = startAnalytics({ ym: '12345678', ga: 'G-AB12CD34EF' }, p.w, p.d);
    expect(p.scripts).toHaveLength(2);
    goal('cta_lawyer');
    expect(p.w.ym.a.at(-1)).toEqual([12345678, 'reachGoal', 'cta_lawyer']);
    expect(Array.from((p.w.dataLayer as ArrayLike<unknown>[]).at(-1)!)).toEqual(['event', 'cta_lawyer']);
  });
});

describe('kirish nuqtasi ikkiga bo‘lingan', () => {
  const main = source('main.tsx');
  const landingFiles = readdirSync(join(SRC, 'landing')).filter((f) => f.endsWith('.ts'));

  it('main.tsx faqat rejim qoidasini statik oladi; ilova va tanishtiruv sahifasi alohida bo‘lak bo‘lib yuklanadi', () => {
    const statics = [...main.matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(statics).toEqual(['./landing/mode']);
    expect(main).toContain("import('./app-main')");
    expect(main).toContain("import('./landing/landing')");
    expect(main).not.toMatch(/styles\.css|from 'react/);
    // Yakuniy qaror — resolveMode: <head> skriptining "landing" degani shu yerda yana tekshiriladi
    expect(main).toContain('resolveMode(html.dataset.mode, window)');
    // Ilova bo'lagi qayta urinish bilan yuklanadi, bo'lmasa «Qayta yuklash» chiqadi; tanishtiruv bo'lagi kelmasa belgi olinadi
    expect(main).toContain("loadWithRetry(() => import('./app-main'))");
    expect(main).toContain('if (!ok) showReload(doc)');
    expect(main).toContain("import('./landing/landing').catch(() => html.removeAttribute('data-mode'))");
  });

  it('ilova bo‘lagi yuklanmasa: bir marta qayta urinadi, shunda ham bo‘lmasa — false (bo‘sh ekran o‘rniga xabar)', async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const loader = (...results: boolean[]) => {
      let calls = 0;
      return { load: () => (results[calls++] ? Promise.resolve('module') : Promise.reject(new Error('Unable to preload CSS'))), calls: () => calls };
    };
    const first = loader(true);
    expect(await loadWithRetry(first.load, wait)).toBe(true);
    expect([first.calls(), waits]).toEqual([1, []]);
    const second = loader(false, true);
    expect(await loadWithRetry(second.load, wait)).toBe(true);
    expect([second.calls(), waits]).toEqual([2, [RETRY_MS]]);
    const never = loader(false, false, true);
    expect(await loadWithRetry(never.load, wait)).toBe(false);
    expect(never.calls()).toBe(2);
    expect(RETRY_MS).toBeGreaterThanOrEqual(1000);
  });

  it('yuklanmagandagi xabar uch tilda; notanish til — o‘zbekcha', () => {
    expect(failText('uz').button).toBe('Qayta yuklash');
    expect(failText('ru')).toEqual({ text: expect.stringMatching(/Проверьте интернет/), button: 'Обновить' });
    expect(failText('en')).toEqual({ text: expect.stringMatching(/Check your connection/), button: 'Reload' });
    for (const lang of [null, undefined, '', 'de']) expect(failText(lang)).toEqual(failText('uz'));
    for (const lang of ['uz', 'ru', 'en']) expect(failText(lang).text).toContain('Davo');
  });

  it('ilovaning o‘zi app-main.tsx da: React, uslub va sahifalar o‘sha yerda', () => {
    const app = source('app-main.tsx');
    for (const dep of ['react-dom/client', './App', './components/ErrorBoundary', './store', './styles.css', './pages/Admin', './pages/Terms']) expect(imports(app), dep).toContain(dep);
    expect(app).toContain("location.pathname.startsWith('/admin')");
    expect(app).toContain("location.pathname.startsWith('/shartlar')");
  });

  it('tanishtiruv sahifasi kodi ilovadan hech narsa olmaydi (faqat til turi va o‘z fayllari)', () => {
    expect(landingFiles.sort()).toEqual(['analytics.ts', 'content.ts', 'gate.ts', 'landing.ts', 'mode.ts', 'template.ts']);
    const allowed = /^\.\/(mode|content|analytics)(\.ts)?$|^\.\.\/domain\/lang(\.ts)?$/;
    for (const file of landingFiles) for (const dep of imports(source(`landing/${file}`))) expect(allowed.test(dep), `${file} → ${dep}`).toBe(true);
    // Brauzerga boradigan fayl (landing.ts) andoza va matnlarni tortib kelmaydi: sahifa HTML'i build vaqtida tayyor
    expect(imports(source('landing/landing.ts')).sort()).toEqual(['../domain/lang', './analytics']);
  });

  it('statistika faqat tanishtiruv sahifasidan yuklanadi: ilova kodida unga havola yo‘q', () => {
    const walk = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    const appFiles = walk('.').filter((f) => !f.startsWith('landing/') && f !== 'main.tsx');
    expect(appFiles.length).toBeGreaterThan(50);
    for (const file of appFiles) {
      const code = source(file);
      expect(/landing\/(analytics|landing)|mc\.yandex|googletagmanager|VITE_YM_ID|VITE_GA_ID/.test(code), file).toBe(false);
    }
  });
});
