// index.html → uch tildagi tayyor hujjat (config/landing-plugin.ts) va qidiruv tizimlari uchun fayllar (robots, sitemap, manifest, vercel.json).
// Vite ishga tushirilmaydi: plagin funksiyalari to'g'ridan-to'g'ri chaqiriladi, tarmoq ishlatilmaydi.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PLACE, appAssets, fillDocument, landingPlugin, langOfUrl } from '../config/landing-plugin';
import { LANGS, type Lang } from '../src/domain/lang';
import { LANDING } from '../src/landing/content';
import { pageMode } from '../src/landing/mode';
import { pageUrl } from '../src/landing/template';

const ROOT = join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const INDEX = read('index.html');
/** Vite o'z ishini tugatgandan keyingi ko'rinish: kirish skripti va uslub havolalari xesh bilan */
const BUILT = INDEX.replace(/\s*<link rel="stylesheet" href="\/src\/landing\/landing\.css" \/>/, '')
  .replace(/\s*<script type="module" src="\/src\/main\.tsx"><\/script>/, '')
  .replace('</head>', '  <script type="module" crossorigin src="/assets/index-a1.js"></script>\n    <link rel="stylesheet" crossorigin href="/assets/index-a1.css">\n  </head>');

const chunk = (fileName: string, o: Record<string, unknown> = {}) => ({ type: 'chunk', fileName, isEntry: false, isDynamicEntry: false, facadeModuleId: null, imports: [], viteMetadata: { importedCss: new Set<string>() }, ...o });
const BUNDLE = {
  'assets/index-a1.js': chunk('assets/index-a1.js', { isEntry: true, facadeModuleId: '/repo/index.html', imports: ['assets/helper-h1.js'], viteMetadata: { importedCss: new Set(['assets/index-a1.css']) } }),
  'assets/helper-h1.js': chunk('assets/helper-h1.js'),
  'assets/app-main-b2.js': chunk('assets/app-main-b2.js', { isDynamicEntry: true, facadeModuleId: '/repo/src/app-main.tsx', imports: ['assets/index-a1.js', 'assets/helper-h1.js', 'assets/lang-d4.js', 'assets/vendor-e5.js'], viteMetadata: { importedCss: new Set(['assets/app-main-b2.css']) } }),
  'assets/vendor-e5.js': chunk('assets/vendor-e5.js', { imports: ['assets/lang-d4.js'], viteMetadata: { importedCss: new Set(['assets/vendor-e5.css', 'assets/app-main-b2.css']) } }),
  'assets/lang-d4.js': chunk('assets/lang-d4.js'),
  'assets/landing-c3.js': chunk('assets/landing-c3.js', { isDynamicEntry: true, facadeModuleId: '/repo/src/landing/landing.ts', imports: ['assets/index-a1.js', 'assets/lang-d4.js'] }),
  'assets/Admin-f6.js': chunk('assets/Admin-f6.js', { isDynamicEntry: true, facadeModuleId: '/repo/src/pages/Admin.tsx', imports: ['assets/app-main-b2.js'] }),
  'assets/app-main-b2.css': { type: 'asset', fileName: 'assets/app-main-b2.css', source: '' },
  'index.html': { type: 'asset', fileName: 'index.html', source: '' },
} as never;

type Hook = { order: string; handler: (...args: any[]) => any };
const temp: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'davo-landing-'));
  temp.push(dir);
  return dir;
};
afterAll(() => temp.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** Plaginni sozlangan holda qaytaradi. publicDir bo'sh papka bo'lsa — qo'shimcha rasmlar yo'q deb olinadi */
function setup(o: { publicDir?: string; mode?: string; envDir?: string } = {}) {
  const plugin = landingPlugin();
  (plugin.configResolved as (c: unknown) => void)({ root: ROOT, base: '/', publicDir: o.publicDir ?? tempDir(), mode: o.mode ?? 'test', envDir: o.envDir ?? tempDir() });
  const emitted: { type: string; fileName: string; source: string }[] = [];
  const ctx = {
    emitFile: (f: (typeof emitted)[number]) => void emitted.push(f),
    error: (m: string) => {
      throw new Error(m);
    },
  };
  return {
    transform: (html: string, c: Record<string, unknown>) => (plugin.transformIndexHtml as Hook).handler.call(ctx, html, { path: '/index.html', filename: join(ROOT, 'index.html'), ...c }) as string,
    generate: (bundle: unknown = BUNDLE) => (plugin.generateBundle as Hook).handler.call(ctx, {}, bundle),
    write: (dir: string) => (plugin.writeBundle as (o: { dir: string }) => void).call(ctx, { dir }),
    emitted,
    plugin,
  };
}

const langOf = (html: string) => /<html lang="([a-z]+)"/.exec(html)?.[1];
const canonicalOf = (html: string) => /<link rel="canonical" href="([^"]+)">/.exec(html)?.[1];
const assetLinks = (html: string) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);

describe('index.html', () => {
  it('uch o‘rin, ikki ildiz va rejimga qarab yashirish qoidalari joyida', () => {
    for (const mark of Object.values(PLACE)) expect(INDEX.split(mark), mark).toHaveLength(2);
    expect(INDEX).toContain('<div id="root"></div>');
    expect(INDEX).toContain(`<div id="landing">${PLACE.body}</div>`);
    expect(INDEX).toContain('<link rel="stylesheet" href="/src/landing/landing.css" />');
    expect(INDEX).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(INDEX).toContain("html[data-mode='app'] #landing { display: none; }");
    expect(INDEX).toContain("html[data-mode='landing'] #root { display: none; }");
    // Rejim skripti mavzu skriptidan keyin, uslublardan oldin turadi
    expect(INDEX.indexOf("localStorage.getItem('davo_theme')")).toBeLessThan(INDEX.indexOf(PLACE.mode));
    expect(INDEX.indexOf(PLACE.mode)).toBeLessThan(INDEX.indexOf('<link rel="stylesheet"'));
    // Sarlavha va tavsif endi faqat andozadan keladi: qo'lda yozilgan nusxasi qolmagan
    expect(INDEX).not.toMatch(/<title>|name="description"|property="og:/);
  });

  it('ilova rejimida fon rangi faqat body’ga beriladi, html’ga emas', () => {
    // html'ga fon berilsa, body o'z rangini chizadi va admin paneldagi orqa fon nurini (.aurora, z-index: -1) yopib qo'yadi
    const style = /<style>([\s\S]*?)<\/style>/.exec(INDEX)![1].replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
    expect(rules.length).toBeGreaterThanOrEqual(4);
    for (const r of rules) if (/background/.test(r.body)) expect(r.selector, r.selector).toMatch(/\) body$/);
    expect(style).toContain(":where(html[data-mode='app']) body { background-color: #f5f4ee; color: #0b3d2e; }");
    expect(style).toContain(":where(html[data-mode='app'][data-theme='dark']) body { background-color: #08120f; color: #e9f3ee; }");
  });
});

describe('tanishtiruv sahifasi uslubi (src/landing/*.css)', () => {
  const files = ['landing-base.css', 'landing-sections.css', 'landing-wide.css'];
  const css = files.map((f) => read(`src/landing/${f}`)).join('\n');
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

  it('zaxira qiymat ketma-ket ikki qator bilan yozilmaydi: uslubni siqadigan dastur birinchisini tashlab yuboradi', () => {
    // Bir qoidada bir xususiyat ikki marta kelsa (masalan, avval vh, keyin dvh) va qiymatlarida var() bo'lmasa, build'da faqat oxirgisi qoladi —
    // yangi birlikni tushunmaydigan brauzer esa umuman qiymatsiz qoladi. Zaxira @supports yoki o'zgaruvchi (--lp-vh) orqali beriladi
    const blocks = [...plain.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
    expect(blocks.length).toBeGreaterThan(100);
    const repeated: string[] = [];
    for (const block of blocks) {
      const seen = new Map<string, string>();
      for (const decl of block.split(';')) {
        const at = decl.indexOf(':');
        if (at < 0) continue;
        const prop = decl.slice(0, at).trim();
        const value = decl.slice(at + 1).trim();
        if (seen.has(prop) && !value.includes('var(') && !seen.get(prop)!.includes('var(')) repeated.push(`${prop}: ${seen.get(prop)} → ${value}`);
        seen.set(prop, value);
      }
    }
    expect(repeated).toEqual([]);
    // Oyna balandligi bitta o'zgaruvchi orqali: svh bor brauzerda — svh (manzil paneli yig'ilganda telefon rasmi o'lchami o'zgarmaydi)
    expect(plain).not.toMatch(/\d(dvh|lvh)\b/);
    expect(plain.match(/\dsvh\b/g)).toHaveLength(2);
    expect(plain).toMatch(/--lp-vh:\s*100vh;/);
    expect(plain).toMatch(/@supports \(height: 100svh\)\s*\{\s*#landing\s*\{\s*--lp-vh:\s*100svh;/);
    // cqi li ruscha sarlavha o'lchami @supports ichida, tashqarisida esa vw li qiymat turadi
    expect(plain).toMatch(/:lang\(ru\) \.lp-h1\s*\{\s*font-size:\s*clamp\(2rem, [\d.]+vw, [\d.]+rem\);\s*\}\s*@supports \(font-size: 1cqi\)\s*\{\s*:lang\(ru\) \.lp-h1\s*\{\s*font-size:\s*clamp\(2rem, [\d.]+cqi, 4\.4rem\);/);
    // cqi faqat @supports ichida uchraydi yoki shu qoidaning o'zida var() li zaxirasi bor (.lp-h1: font qisqartmasi)
    expect(plain.match(/cqi/g)).toHaveLength(3);
  });

  it('ruscha sarlavhalar bitta (kirillchasi bor) shriftda; sarlavhadagi nom Fraunces’da qoladi', () => {
    expect(plain).toMatch(/#landing:lang\(ru\)\s*\{\s*--lp-serif:\s*Georgia, 'Times New Roman', serif;\s*\}/);
    expect(plain).toMatch(/#landing:lang\(ru\) \.lp-brand\s*\{\s*font-family:\s*'Fraunces', Georgia, serif;\s*\}/);
    // Sarlavha shriftlari o'zgaruvchidan olinadi: to'g'ridan-to'g'ri 'Fraunces' yozilgan boshqa joy yo'q
    expect(plain.match(/'Fraunces'/g)).toHaveLength(2);
  });

  it('hamma selektor #landing ichida yoki lp- bilan boshlanadi (ilovaga tegmaydi)', () => {
    const selectors = [...plain.matchAll(/(^|[{}])\s*([^{}@]+?)\s*\{/g)].map((m) => m[2]).filter((sel) => !/^(from|to|\d+%)$/.test(sel));
    expect(selectors.length).toBeGreaterThan(150);
    // Vergul bo'yicha ajratiladi, lekin qavs ichidagi vergul (:is(h1, h2)) selektorni bo'lmaydi
    const parts = (group: string) => group.split(/,(?![^()]*\))/);
    expect(parts(':where(#landing) :is(h1, h2), .lp-a')).toEqual([':where(#landing) :is(h1, h2)', ' .lp-a']);
    for (const group of selectors) for (const sel of parts(group)) expect(/#landing|\.lp-|html(:not\(\[data-mode='app'\]\)|\[data-mode='landing'\])/.test(sel), sel.trim()).toBe(true);
  });
});

describe('fillDocument', () => {
  it('har tilda: o‘z tili, bitta sarlavha, o‘z asosiy manzili, bo‘sh o‘rin qolmagan', () => {
    for (const lang of LANGS) {
      const html = fillDocument(INDEX, lang);
      expect(langOf(html), lang).toBe(lang);
      expect(html.match(/<html /g), lang).toHaveLength(1);
      expect(html.match(/<title>/g), lang).toHaveLength(1);
      expect(html.match(/<meta name="description"/g), lang).toHaveLength(1);
      expect(canonicalOf(html), lang).toBe(pageUrl(lang));
      expect(html, lang).not.toContain('<!--landing:');
      expect(html.match(/<h1\b/g), lang).toHaveLength(1);
      expect(html, lang).toContain(LANDING[lang].hero.caption);
      expect(html, lang).toMatch(/<div id="landing"><a class="lp-skip" href="#main">[\s\S]*<\/footer><\/div>/);
      // Rejim skripti: o'sha qoidaning o'z matni
      expect(html, lang).toContain(`<script>(function(){`);
      expect(html, lang).toContain(pageMode.toString());
      expect(html, lang).toContain('"/img/landing/screen-home.webp"');
    }
  });

  it('matndagi "$" belgisi almashtirish buyrug‘i bo‘lib o‘qilmaydi', () => {
    const saved = LANDING.en.hero.caption;
    LANDING.en.hero.caption = "Costs $0 to start — $& $1 $'";
    try {
      expect(fillDocument(INDEX, 'en')).toContain("Costs $0 to start\u00a0— $&amp; $1 $'");
    } finally {
      LANDING.en.hero.caption = saved;
    }
  });

  it('o‘rin topilmasa xato beradi (yarim to‘lgan sahifa jim chiqib ketmaydi)', () => {
    expect(() => fillDocument(INDEX.replace(PLACE.body, ''), 'uz')).toThrow(/landing:body/);
    expect(() => fillDocument(INDEX.replace(PLACE.head, ''), 'ru')).toThrow(/landing:head/);
    expect(() => fillDocument(INDEX.replace(PLACE.mode, ''), 'en')).toThrow(/landing:mode/);
    expect(() => fillDocument(INDEX.replace('<html lang="uz">', '<html>'), 'ru')).toThrow(/html lang/);
  });
});

describe('ilova fayllari ro‘yxati (appAssets)', () => {
  it('ilova bo‘lagi va u bilan keladigan fayllar; kirish skripti o‘zi yuklaydiganlar kirmaydi', () => {
    expect(appAssets(BUNDLE)).toEqual({ js: ['/assets/app-main-b2.js', '/assets/lang-d4.js', '/assets/vendor-e5.js'], css: ['/assets/app-main-b2.css', '/assets/vendor-e5.css'] });
    expect(appAssets(BUNDLE, '/base/').js[0]).toBe('/base/assets/app-main-b2.js');
  });

  it('ilova bo‘lagi topilmasa yoki build bo‘lmasa — bo‘sh ro‘yxat', () => {
    expect(appAssets(undefined)).toEqual({ js: [], css: [] });
    expect(appAssets({ 'assets/x.js': chunk('assets/x.js', { isDynamicEntry: true, facadeModuleId: '/repo/src/other.tsx' }) } as never)).toEqual({ js: [], css: [] });
  });
});

describe('plagin: build', () => {
  it('bosh sahifa o‘zbekcha; ru/index.html va en/index.html o‘z tili va manzili bilan, fayl havolalari bir xil', () => {
    const p = setup();
    const uz = p.transform(BUILT, { bundle: BUNDLE });
    p.generate();
    expect(langOf(uz)).toBe('uz');
    expect(canonicalOf(uz)).toBe('https://davoai.uz/');
    expect(p.emitted.map((f) => `${f.type} ${f.fileName}`)).toEqual(['asset ru/index.html', 'asset en/index.html']);
    const docs: Record<Lang, string> = { uz, ru: p.emitted[0].source, en: p.emitted[1].source };
    for (const lang of LANGS) {
      const html = docs[lang];
      expect(langOf(html), lang).toBe(lang);
      expect(canonicalOf(html), lang).toBe(pageUrl(lang));
      expect(html, lang).toContain(`<title>${LANDING[lang].meta.title.replace(' —', '\u00a0—')}</title>`);
      expect(html, lang).toContain(`>${LANDING[lang].header.cta}</span>`);
      expect(html, lang).not.toContain('<!--landing:');
      // Xeshlangan fayllar uch hujjatda bir xil: kirish skripti, tanishtiruv uslubi va ilova rejimida so'raladigan fayllar
      expect(assetLinks(html), lang).toEqual(assetLinks(uz));
      expect(html, lang).toContain('["/assets/app-main-b2.js","/assets/lang-d4.js","/assets/vendor-e5.js"].forEach');
      expect(html, lang).toContain('["/assets/app-main-b2.css","/assets/vendor-e5.css"].forEach');
      // Tanishtiruv sahifasi ilova bo'lagini teg bilan chaqirmaydi: u faqat rejim skriptidagi ro'yxatda turadi
      expect(html, lang).not.toMatch(/<(script|link)[^>]*app-main/);
      // Qo'shimcha rasm fayllari yo'q: umumiy ulashish rasmi, bezaksiz
      expect(html, lang).toContain('<meta property="og:image" content="https://davoai.uz/img/landing/og.jpg">');
      expect(html, lang).not.toContain('orb.webp');
    }
    expect(assetLinks(uz)).toEqual(['/assets/index-a1.js', '/assets/index-a1.css']);
    // Boshqa tildagi matn aralashib qolmagan
    expect(docs.ru).not.toContain(LANDING.uz.hero.lead);
    expect(docs.en).not.toContain(LANDING.ru.hero.lead);
    expect(docs.uz).not.toContain(LANDING.en.hero.lead);
  });

  it('ikkinchi build oldingisidan qolgan sahifalarni qayta chiqarmaydi; sahifalar yig‘ilmagan bo‘lsa xato beradi', () => {
    const p = setup();
    p.transform(BUILT, { bundle: BUNDLE });
    p.generate();
    expect(p.emitted).toHaveLength(2);
    expect(() => p.generate()).toThrow(/rus va ingliz/);
    expect(p.emitted).toHaveLength(2);
    // index.html umuman qatnashmagan build (masalan, boshqa muhit) — jim o'tiladi
    expect(() => p.generate({})).not.toThrow();
  });

  it('qadamlar tartibi o‘zgarsa ham sahifalar yo‘qolmaydi: generateBundle’dan keyin tayyor bo‘lganlari diskka yoziladi', () => {
    const p = setup();
    const out = tempDir();
    // Odatdagi tartib: hammasi generateBundle'da chiqqan — writeBundle hech narsa yozmaydi
    p.transform(BUILT, { bundle: BUNDLE });
    p.generate();
    p.write(out);
    expect(existsSync(join(out, 'ru/index.html'))).toBe(false);
    // Teskari tartib: generateBundle sahifalar tayyor bo'lishidan oldin ishladi (index.html ham hali yo'q)
    p.generate({});
    p.transform(BUILT, { bundle: BUNDLE });
    p.write(out);
    for (const lang of ['ru', 'en'] as const) {
      const html = readFileSync(join(out, lang, 'index.html'), 'utf8');
      expect(langOf(html)).toBe(lang);
      expect(canonicalOf(html)).toBe(pageUrl(lang));
    }
    expect(p.emitted).toHaveLength(2);
  });

  it('public papkasidagi qo‘shimcha rasmlar: tilga xos ulashish rasmi va bezak', () => {
    const publicDir = tempDir();
    mkdirSync(join(publicDir, 'img/landing'), { recursive: true });
    for (const f of ['og-ru.jpg', 'orb.webp']) writeFileSync(join(publicDir, 'img/landing', f), '');
    const p = setup({ publicDir });
    const uz = p.transform(BUILT, { bundle: BUNDLE });
    p.generate();
    const [ru, en] = p.emitted.map((f) => f.source);
    expect(uz).toContain('<meta property="og:image" content="https://davoai.uz/img/landing/og.jpg">');
    expect(ru).toContain('<meta property="og:image" content="https://davoai.uz/img/landing/og-ru.jpg">');
    expect(en).toContain('<meta property="og:image" content="https://davoai.uz/img/landing/og.jpg">');
    for (const html of [uz, ru, en]) expect(html).toContain('<img class="lp-orb" src="/img/landing/orb.webp"');
  });
});

describe('plagin: tasdiqlash kodlari muhitdan', () => {
  const keys = ['VITE_GOOGLE_SITE_VERIFICATION', 'VITE_YANDEX_VERIFICATION'] as const;
  const saved = keys.map((k) => process.env[k]);
  afterEach(() => keys.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i]))));

  it('berilgan bo‘lsa uch sahifaga ham qo‘shiladi, berilmagan bo‘lsa — yo‘q', () => {
    process.env.VITE_GOOGLE_SITE_VERIFICATION = ' g-token-1 ';
    delete process.env.VITE_YANDEX_VERIFICATION;
    const p = setup({ mode: 'production' });
    const docs = [p.transform(BUILT, { bundle: BUNDLE })];
    p.generate();
    docs.push(...p.emitted.map((f) => f.source));
    for (const html of docs) {
      expect(html).toContain('<meta name="google-site-verification" content="g-token-1">');
      expect(html).not.toContain('yandex-verification');
    }
    process.env.VITE_YANDEX_VERIFICATION = 'ya-2';
    delete process.env.VITE_GOOGLE_SITE_VERIFICATION;
    const yandex = setup({ mode: 'production' }).transform(BUILT, { bundle: BUNDLE });
    expect(yandex).toContain('<meta name="yandex-verification" content="ya-2">');
    expect(yandex).not.toContain('google-site-verification');
  });

  it('test rejimida muhit o‘qilmaydi', () => {
    process.env.VITE_GOOGLE_SITE_VERIFICATION = 'g-token-1';
    expect(setup({ mode: 'test' }).transform(BUILT, { bundle: BUNDLE })).not.toContain('google-site-verification');
  });
});

describe('plagin: dev rejimi', () => {
  it('manzilga qarab til: /ru va /en — o‘z tilida, qolgan hamma manzil — o‘zbekcha', () => {
    const p = setup();
    const at = (originalUrl: string) => p.transform(INDEX, { server: {}, originalUrl });
    expect(langOf(at('/'))).toBe('uz');
    expect(langOf(at('/app'))).toBe('uz');
    expect(langOf(at('/ru'))).toBe('ru');
    expect(langOf(at('/ru/?utm=1'))).toBe('ru');
    expect(langOf(at('/en/'))).toBe('en');
    expect(canonicalOf(at('/en'))).toBe('https://davoai.uz/en/');
    // Dev rejimida fayl ro'yxati yo'q: ilova odatdagidek, bir so'rovga keyinroq yuklanadi
    expect(at('/ru/')).toContain('[].forEach');
    expect(p.emitted).toHaveLength(0);
  });

  it('o‘rinlari yo‘q boshqa HTML faylga tegilmaydi', () => {
    const p = setup();
    expect(p.transform('<!doctype html><html lang="en"><head></head><body>boshqa sahifa</body></html>', { bundle: BUNDLE })).toBeUndefined();
    expect(() => p.generate({})).not.toThrow();
    expect(p.emitted).toHaveLength(0);
  });

  it('langOfUrl', () => {
    for (const [url, lang] of [['/ru', 'ru'], ['/ru/', 'ru'], ['/en', 'en'], ['/en/', 'en'], ['/ru?x=1', 'ru'], ['/en/#faq', 'en']] as const) expect(langOfUrl(url), url).toBe(lang);
    for (const url of ['/', '/uz', '/ru/app', '/rus', '/english', '/app', '/RU', '', undefined, '/assets/ru/x.js']) expect(langOfUrl(url), String(url)).toBeUndefined();
  });
});

describe('qidiruv tizimlari uchun fayllar', () => {
  it('robots.txt: hammasi ochiq, ilova, admin va API yopiq, sitemap ko‘rsatilgan', () => {
    const lines = read('public/robots.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    expect(lines[0]).toBe('User-agent: *');
    expect(lines).toContain('Allow: /');
    for (const path of ['/api/', '/admin', '/app']) expect(lines, path).toContain(`Disallow: ${path}`);
    expect(lines).toContain('Sitemap: https://davoai.uz/sitemap.xml');
    // Tanishtiruv sahifalari va ularning fayllari yopilib qolmagan
    const blocked = lines.filter((l) => l.startsWith('Disallow: ')).map((l) => l.slice(10));
    for (const open of ['/', '/ru/', '/en/', '/img/landing/og.jpg', '/assets/index.css', '/shartlar', '/sitemap.xml']) expect(blocked.some((b) => open.startsWith(b)), open).toBe(false);
  });

  it('sitemap.xml: uch sahifa, har birida hamma til nusxalari', () => {
    const xml = read('public/sitemap.xml');
    expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual(LANGS.map(pageUrl));
    expect(xml.match(/<lastmod>2026-12-19<\/lastmod>/g)).toHaveLength(3);
    const blocks = xml.split('<url>').slice(1);
    expect(blocks).toHaveLength(3);
    for (const block of blocks) {
      const alt = [...block.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)" \/>/g)].map((m) => `${m[1]} ${m[2]}`);
      expect(alt).toEqual([...LANGS.map((l) => `${l} ${pageUrl(l)}`), `x-default ${pageUrl('uz')}`]);
    }
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
  });

  it('manifest: o‘rnatilgan ilova tanishtiruv sahifasini emas, ilovani ochadi', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest'));
    expect(manifest.start_url).toBe('/app');
    expect(pageMode({ pathname: manifest.start_url, search: '', hash: '', hasProxy: false, hasNotify: false, inFrame: false })).toBe('app');
    // Avval o'rnatilgan ilova o'sha ilova bo'lib qoladi (id — eski start_url)
    expect(manifest.id).toBe('/');
    expect(manifest.icons).toHaveLength(2);
  });

  it('vercel.json: til sahifalari o‘z fayliga, qolgani index.html ga; api, img va assets tegilmaydi', () => {
    const vercel = JSON.parse(read('vercel.json')) as { rewrites: { source: string; destination: string }[]; headers: { headers: { key: string }[] }[] };
    const route = (path: string) => vercel.rewrites.find((r) => new RegExp(`^${r.source}$`).test(path))?.destination;
    expect(route('/ru')).toBe('/ru/index.html');
    expect(route('/ru/')).toBe('/ru/index.html');
    expect(route('/en')).toBe('/en/index.html');
    expect(route('/en/')).toBe('/en/index.html');
    for (const path of ['/', '/app', '/admin', '/shartlar', '/ru/app', '/russia', '/anything/else']) expect(route(path), path).toBe('/index.html');
    for (const path of ['/api/agent', '/img/logo.webp', '/img/landing/og.jpg', '/assets/index-a1.js']) expect(route(path), path).toBeUndefined();
    // Umumiy qoida oxirida turadi, xavfsizlik sarlavhalari o'zgarmagan
    expect(vercel.rewrites.at(-1)).toEqual({ source: '/((?!api/|img/|assets/).*)', destination: '/index.html' });
    expect(vercel.headers[0].headers.map((h) => h.key)).toEqual(['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Content-Security-Policy']);
  });
});
