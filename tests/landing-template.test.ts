// Tanishtiruv sahifasining HTML'i va <head> teglari: tuzilishi, havolalari, qidiruv uchun ma'lumotlari. Tarmoqsiz, sof funksiyalar.
import { afterEach, describe, expect, it } from 'vitest';
import { BOT_USERNAME } from '../src/account';
import { LANGS, type Lang } from '../src/domain/lang';
import { LANDING } from '../src/landing/content';
import { APP_PATH, BOT_URL, HERO_IMAGE, LANG_PATH, LAWYER_URL, OG_IMAGE, SITE, TERMS_PATH, esc, jsonLd, pageUrl, renderHead, renderLanding, typo } from '../src/landing/template';

const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const attrs = (html: string, name: string) => [...html.matchAll(new RegExp(` ${name}="([^"]*)"`, 'g'))].map((m) => m[1]);
const tags = (html: string, tag: string) => html.match(new RegExp(`<${tag}\\b[^>]*>`, 'g')) ?? [];

describe('renderLanding: tuzilish', () => {
  it('bitta h1, sarlavhalar tartibi uzilmagan', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      const levels = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
      expect(levels.filter((l) => l === 1), lang).toHaveLength(1);
      expect(levels[0], lang).toBe(1);
      // Daraja bittadan ortiq sakramaydi (h2 dan to'g'ri h4 ga o'tish yo'q)
      levels.forEach((l, i) => i && expect(l - levels[i - 1], `${lang} #${i}`).toBeLessThanOrEqual(1));
      expect(html).toContain(`${esc(typo(LANDING[lang].hero.h1))} <span class="lp-accent">${esc(typo(LANDING[lang].hero.h1Accent))}</span></h1>`);
    }
  });

  it('asosiy bo‘laklar: o‘tkazib yuborish havolasi, sarlavha, navigatsiya, main, sakkiz bo‘lim, pastki qism', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      expect(html.startsWith('<a class="lp-skip" href="#main">'), lang).toBe(true);
      for (const part of ['<header class="lp-header">', '<main id="main">', '</main>', '<footer class="lp-footer">']) expect(html.split(part), `${lang} ${part}`).toHaveLength(2);
      expect(tags(html, 'nav').length, lang).toBeGreaterThanOrEqual(4);
      for (const nav of tags(html, 'nav')) expect(nav, lang).toMatch(/ aria-label="[^"]+"/);
      // Hero, tur, ishonch, advokatlar, narx, savollar, yakun — har biri sarlavhasi bilan bog'langan bo'lim
      const sections = tags(html, 'section');
      expect(sections, lang).toHaveLength(7);
      for (const s of sections) {
        const id = / aria-labelledby="([^"]+)"/.exec(s)?.[1];
        expect(html, `${lang} ${s}`).toContain(` id="${id}"`);
      }
      expect(html.indexOf('<footer'), lang).toBeGreaterThan(html.indexOf('</main>'));
      expect(tags(html, 'details'), lang).toHaveLength(6);
      expect(html.match(/<li class="lp-chapter/g), lang).toHaveLength(4);
      // Narx — ikki tarif kartasi (alohida taqqoslash jadvali yo'q: kartalar uning hamma qatorini o'z ichiga oladi)
      expect(tags(html, 'tr'), lang).toHaveLength(0);
      expect(html.match(/class="lp-plan[ "]/g), lang).toHaveLength(2);
    }
  });

  it('to‘ldirilmay qolgan joy yo‘q', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      expect(html, lang).not.toMatch(/<!--|\{\{|\$\{|undefined|\[object |NaN|null/);
      // Har bir matn sahifada bor (kodlangan holda)
      const texts: string[] = [];
      const walk = (v: unknown, path: string): void => {
        // price.rows/cols/caption — sahifada chiqmaydigan manba: tarif kartalaridagi raqamlar ular bilan solishtiriladi (landing-content.test.ts)
        if (typeof v === 'string') texts.push(/^(meta|price\.(rows|cols|caption))/.test(path) ? '' : v);
        else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, path ? `${path}.${k}` : k));
      };
      walk(LANDING[lang], '');
      for (const t of texts.filter(Boolean)) expect(html, `${lang}: ${t.slice(0, 40)}`).toContain(esc(typo(t)));
    }
  });

  it('havolalar faqat ruxsat etilgan manzillarga olib boradi', () => {
    expect(BOT_URL).toBe(`https://t.me/${BOT_USERNAME}`);
    expect(LAWYER_URL).toBe(`https://t.me/${BOT_USERNAME}?start=lawyer`);
    expect([APP_PATH, TERMS_PATH, LANG_PATH]).toEqual(['/app', '/shartlar', { uz: '/', ru: '/ru/', en: '/en/' }]);
    const allowed = new Set([BOT_URL, `${BOT_URL}?start=sub`, LAWYER_URL, '/app', '/shartlar', '/', '/ru/', '/en/']);
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      const hrefs = attrs(html, 'href');
      expect(hrefs.length, lang).toBeGreaterThan(15);
      for (const href of hrefs) {
        if (href.startsWith('#')) expect(html, `${lang} ${href}`).toContain(` id="${href.slice(1)}"`);
        else expect(allowed.has(href), `${lang} ${href}`).toBe(true);
      }
      // Har bir maqsad kamida bir marta uchraydi
      for (const target of allowed) expect(hrefs, `${lang} ${target}`).toContain(target);
      // Tashqi skript, forma yoki ramka yo'q
      expect(html, lang).not.toMatch(/<script|<iframe|<form|javascript:|\son[a-z]+=/i);
    }
  });

  it('tugmalar statistikadagi uch maqsadga bog‘langan', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      const links = tags(html, 'a');
      const goalOf = (href: string) => links.filter((a) => a.includes(` href="${href}"`)).map((a) => / data-goal="([^"]+)"/.exec(a)?.[1]);
      expect(new Set(goalOf(BOT_URL)), lang).toEqual(new Set(['cta_telegram']));
      expect(new Set(goalOf(LAWYER_URL)), lang).toEqual(new Set(['cta_lawyer']));
      expect(new Set(goalOf('/app')), lang).toEqual(new Set(['cta_web']));
      expect(goalOf(BOT_URL).length, lang).toBeGreaterThanOrEqual(3); // sarlavha, birinchi ekran, yakun
      expect(new Set(attrs(html, 'data-goal')), lang).toEqual(new Set(['cta_telegram', 'cta_web', 'cta_lawyer']));
    }
  });

  it('ilovaga olib kiradigan har bir havola (/app, /shartlar) belgilangan: ilova shu sahifa tilida ochiladi', () => {
    for (const lang of LANGS) {
      const links = tags(renderLanding(lang), 'a');
      const hrefOf = (a: string) => / href="([^"]*)"/.exec(a)![1];
      const marked = links.filter((a) => / data-app[ >]/.test(a));
      // Belgi aynan ilova manzillarida va faqat ularda: Telegram, til va bo'lim havolalarida yo'q
      expect(new Set(marked.map(hrefOf)), lang).toEqual(new Set(['/app', '/shartlar']));
      for (const a of links) if (['/app', '/shartlar'].includes(hrefOf(a))) expect(marked, `${lang} ${a}`).toContain(a);
      expect(marked.length, lang).toBe(3); // birinchi ekran va yakundagi «Brauzerda sinab ko'rish», pastdagi shartlar
      // /app robots.txt da yopiq: qidiruv tizimi uni shu havolalar orqali topib, tavsifsiz natija qilmasin
      for (const a of links) expect(a.includes(' rel="nofollow"'), `${lang} ${a}`).toBe(hrefOf(a) === '/app');
    }
  });

  it('«Advokatlar uchun»: sarlavhada ham, pastda ham bo‘limga olib boradi; botga faqat bo‘limdagi tugma kiritadi', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      const c = LANDING[lang];
      const section = (nav: string) => new RegExp(`<nav class="${nav}"[^>]*>(.*?)</nav>`, 's').exec(html)![1];
      expect(section('lp-nav'), lang).toContain(`<a href="#lawyers">${esc(typo(c.header.nav.lawyers))}</a>`);
      expect(section('lp-footer-nav'), lang).toContain(`<a href="#lawyers">${esc(typo(c.footer.lawyers))}</a>`);
      // Bitta bo'lim bitta nom bilan ataladi
      expect(c.header.nav.lawyers, lang).toBe(c.footer.lawyers);
      expect(c.lawyers.label, lang).toBe(c.footer.lawyers);
      const join = tags(html, 'a').filter((a) => a.includes(` href="${LAWYER_URL}"`));
      expect(join, lang).toHaveLength(1);
      expect(html, lang).toContain(`${join[0]}<span>${esc(typo(c.lawyers.cta))}</span>`);
    }
  });

  it('til almashtirgich: uch til, har havolada lang, joriy til belgilangan', () => {
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      for (const l of LANGS) expect(html.split(`<a href="${LANG_PATH[l]}" lang="${l}" hreflang="${l}"`).length - 1, `${lang}→${l}`).toBe(2); // sarlavhada va pastda
      expect(html.match(/aria-current="page"/g), lang).toHaveLength(2);
      expect(html, lang).toContain(`<a href="${LANG_PATH[lang]}" lang="${lang}" hreflang="${lang}" title="`);
      expect(html.match(new RegExp(`<a href="${LANG_PATH[lang]}" lang="${lang}"[^>]* aria-current="page"`, 'g')), lang).toHaveLength(2);
    }
  });

  it('rasmlar: o‘lcham, tavsif, kechiktirilgan yuklash; birinchi ekran rasmi ustuvor', () => {
    const shots = ['screen-home', 'screen-answer', 'screen-calc', 'screen-doc', 'screen-lawyers', 'screen-cabinet'];
    for (const lang of LANGS) {
      const html = renderLanding(lang);
      const imgs = tags(html, 'img');
      // Har skrinshot kamida bir marta; tur rasmlari ikki nusxada (kompyuter va telefon ko'rinishi uchun)
      for (const name of shots) expect(imgs.filter((i) => i.includes(`/img/landing/${name}.webp`)).length, `${lang} ${name}`).toBe(name === 'screen-home' || name === 'screen-cabinet' ? 1 : 2);
      // Sarlavhadagi logotip darhol yuklanadi (birinchi ekranda turadi; ilova ham shu faylni ishlatadi). Qolgan hamma rasm lazy:
      // Telegram ichida yashirin turgan sahifa birorta ham skrinshot yuklamasligi kerak
      const eager = imgs.filter((i) => !i.includes(' loading="lazy"'));
      expect(eager, lang).toEqual(['<img src="/img/logo.webp" width="40" height="40" alt="" decoding="async">']);
      expect(/<header class="lp-header">[\s\S]*?<\/header>/.exec(html)![0], lang).toContain(eager[0]);
      expect(imgs.filter((i) => i.includes('/img/logo.webp')), lang).toHaveLength(2); // pastdagisi lazy
      for (const img of imgs) {
        expect(img, lang).toMatch(/ width="\d+" height="\d+"/);
        expect(img, lang).toMatch(/ alt="[^"]*"/);
        if (img.includes('/img/landing/')) expect(img, lang).toContain(' loading="lazy"');
        if (img.includes('/img/landing/screen-')) {
          expect(img, lang).toContain(' width="692" height="1498"');
          expect(/ alt="([^"]*)"/.exec(img)![1].length, lang).toBeGreaterThan(20);
        }
      }
      const priority = imgs.filter((i) => i.includes('fetchpriority="high"'));
      expect(priority, lang).toHaveLength(1);
      expect(priority[0], lang).toContain(` src="${HERO_IMAGE}"`);
      // Bezak rasmi faqat fayl bor bo'lganda qo'yiladi
      expect(html, lang).not.toContain('orb.webp');
      expect(renderLanding(lang, { orb: true }), lang).toContain('<img class="lp-orb" src="/img/landing/orb.webp" width="1000" height="1000" alt=""');
    }
  });
});

describe('renderLanding: matn kodlanadi', () => {
  const saved = { caption: LANDING.uz.hero.caption, q: LANDING.uz.faq.items[0].q, alt: LANDING.uz.hero.alt };
  afterEach(() => {
    LANDING.uz.hero.caption = saved.caption;
    LANDING.uz.faq.items[0].q = saved.q;
    LANDING.uz.hero.alt = saved.alt;
  });

  it('matndagi teg va qo‘shtirnoq HTML bo‘lib ishlamaydi', () => {
    LANDING.uz.hero.caption = '<script>alert(1)</script> & "Davo"';
    LANDING.uz.faq.items[0].q = 'A < B > C';
    LANDING.uz.hero.alt = 'x" onerror="alert(1)';
    const html = renderLanding('uz');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Davo&quot;');
    expect(html).toContain('<h3>A &lt; B &gt; C</h3>');
    expect(html).toContain('alt="x&quot; onerror=&quot;alert(1)"');
    expect(html).not.toContain('<script>');
    const head = renderHead('uz');
    // schema.org bloki ichida ham teg yopilib qolmaydi
    expect(head.match(/<\/script>/g)).toHaveLength(1);
    expect(JSON.parse(/<script type="application\/ld\+json">(.*)<\/script>/.exec(head)![1])['@graph'][3].mainEntity[0].name).toBe('A < B > C');
  });

  it('esc va typo', () => {
    expect(esc('<a href="x">T&C</a>')).toBe('&lt;a href=&quot;x&quot;&gt;T&amp;C&lt;/a&gt;');
    // Son guruhlari ham, sondan keyingi pul birligi ham qator oxirida ajralib qolmaydi ("29 000" bir qatorda, "so'm" keyingisida emas)
    expect(typo("30 kunga 29 000 so'm")).toBe("30 kunga 29\u00a0000\u00a0so'm");
    expect(typo('6 000 000 сум — 2 000 000 сум')).toBe('6\u00a0000\u00a0000\u00a0сум\u00a0— 2\u00a0000\u00a0000\u00a0сум');
    expect(typo('29,000 UZS for 30 days')).toBe('29,000\u00a0UZS for 30 days');
    expect(typo("0 so'm")).toBe("0\u00a0so'm");
    // Boshqa so'zlarga tegilmaydi: sondan keyingi oddiy so'z, yoki pul birligiga o'xshab boshlanadigan so'z
    expect(typo('2 daqiqa, 15 daqiqa, 5 ta')).toBe('2 daqiqa, 15 daqiqa, 5 ta');
    expect(typo('5 сумок, 3 UZSX')).toBe('5 сумок, 3 UZSX');
  });
});

describe('renderHead: qidiruv tizimlari va ulashish', () => {
  const metaOf = (head: string, key: string) => new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`).exec(head)?.[1];

  it('har tilda sarlavha (≤60) va tavsif (≤160), o‘z asosiy manzili', () => {
    for (const lang of LANGS) {
      const head = renderHead(lang);
      const title = decode(/<title>(.*)<\/title>/.exec(head)![1]);
      expect(head.match(/<title>/g), lang).toHaveLength(1);
      expect(title, lang).toBe(typo(LANDING[lang].meta.title));
      expect(title.length, lang).toBeLessThanOrEqual(60);
      const description = decode(metaOf(head, 'description')!);
      expect(description.length, lang).toBeLessThanOrEqual(160);
      expect(description, lang).toBe(typo(LANDING[lang].meta.description));
      expect(head.match(/<link rel="canonical"/g), lang).toHaveLength(1);
      expect(head, lang).toContain(`<link rel="canonical" href="${pageUrl(lang)}">`);
    }
    expect(LANGS.map(pageUrl)).toEqual(['https://davoai.uz/', 'https://davoai.uz/ru/', 'https://davoai.uz/en/']);
  });

  it('til nusxalari bir-birini ko‘rsatadi (hreflang uch sahifada bir xil), x-default — o‘zbekcha', () => {
    const alternates = (lang: Lang) => [...renderHead(lang).matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => `${m[1]} ${m[2]}`);
    const expected = ['uz https://davoai.uz/', 'ru https://davoai.uz/ru/', 'en https://davoai.uz/en/', 'x-default https://davoai.uz/'];
    for (const lang of LANGS) expect(alternates(lang), lang).toEqual(expected);
  });

  it('ulashish kartasi: Open Graph va Twitter', () => {
    const locale = { uz: 'uz_UZ', ru: 'ru_RU', en: 'en_US' };
    for (const lang of LANGS) {
      const head = renderHead(lang);
      expect(metaOf(head, 'og:type'), lang).toBe('website');
      expect(metaOf(head, 'og:url'), lang).toBe(pageUrl(lang));
      expect(decode(metaOf(head, 'og:title')!), lang).toBe(typo(LANDING[lang].meta.title));
      expect(decode(metaOf(head, 'og:description')!), lang).toBe(typo(LANDING[lang].meta.description));
      expect(metaOf(head, 'og:image'), lang).toBe('https://davoai.uz/img/landing/og.jpg');
      expect(metaOf(head, 'og:image'), lang).toBe(OG_IMAGE);
      expect([metaOf(head, 'og:image:width'), metaOf(head, 'og:image:height')], lang).toEqual(['1200', '630']);
      expect(metaOf(head, 'og:locale'), lang).toBe(locale[lang]);
      expect([...head.matchAll(/<meta property="og:locale:alternate" content="([^"]+)">/g)].map((m) => m[1]).sort(), lang).toEqual(
        LANGS.filter((l) => l !== lang)
          .map((l) => locale[l])
          .sort(),
      );
      expect(metaOf(head, 'twitter:card'), lang).toBe('summary_large_image');
      expect(metaOf(head, 'twitter:image'), lang).toBe(OG_IMAGE);
      // Shu tilga alohida rasm berilsa — o'sha
      const own = renderHead(lang, { ogImage: `${SITE}/img/landing/og-${lang}.jpg` });
      expect(metaOf(own, 'og:image'), lang).toBe(`https://davoai.uz/img/landing/og-${lang}.jpg`);
      expect(metaOf(own, 'twitter:image'), lang).toBe(`https://davoai.uz/img/landing/og-${lang}.jpg`);
    }
  });

  it('tasdiqlash kodlari faqat berilganda qo‘shiladi', () => {
    const plain = renderHead('uz');
    expect(plain).not.toContain('google-site-verification');
    expect(plain).not.toContain('yandex-verification');
    expect(renderHead('uz', { googleVerification: '', yandexVerification: undefined })).toBe(plain);
    const both = renderHead('ru', { googleVerification: 'g-abc_123', yandexVerification: 'ya"<1>' });
    expect(both).toContain('<meta name="google-site-verification" content="g-abc_123">');
    expect(both).toContain('<meta name="yandex-verification" content="ya&quot;&lt;1&gt;">');
    expect(renderHead('en', { yandexVerification: 'y1' })).not.toContain('google-site-verification');
  });

  it('schema.org: tashkilot, sayt, bepul ilova va sahifadagi savol-javoblarning o‘zi', () => {
    for (const lang of LANGS) {
      const head = renderHead(lang);
      const raw = /<script type="application\/ld\+json">(.*)<\/script>/.exec(head)![1];
      const data = JSON.parse(raw) as { '@context': string; '@graph': Record<string, any>[] };
      expect(data).toEqual(JSON.parse(JSON.stringify(jsonLd(lang))));
      expect(data['@context']).toBe('https://schema.org');
      const byType = Object.fromEntries(data['@graph'].map((n) => [n['@type'], n]));
      expect(Object.keys(byType).sort(), lang).toEqual(['FAQPage', 'Organization', 'SoftwareApplication', 'WebSite']);
      expect(byType.Organization, lang).toMatchObject({ name: 'Davo', url: 'https://davoai.uz/', logo: 'https://davoai.uz/logo-512.png', sameAs: [BOT_URL] });
      expect(byType.WebSite, lang).toMatchObject({ url: 'https://davoai.uz/', inLanguage: ['uz', 'ru', 'en'] });
      expect(byType.SoftwareApplication, lang).toMatchObject({ name: 'Davo', url: pageUrl(lang), operatingSystem: 'Web, Telegram', inLanguage: lang, offers: { '@type': 'Offer', price: '0', priceCurrency: 'UZS' } });
      // Savol-javob matni sahifadagi <details> lar bilan aynan bir xil
      const onPage = [...renderLanding(lang).matchAll(/<details><summary><h3>(.*?)<\/h3><\/summary><p>(.*?)<\/p><\/details>/g)].map((m) => [decode(m[1]), decode(m[2])]);
      const inData = (byType.FAQPage.mainEntity as Record<string, any>[]).map((q) => [q.name, q.acceptedAnswer.text]);
      expect(onPage, lang).toHaveLength(6);
      expect(inData, lang).toEqual(onPage);
      expect(byType.FAQPage.mainEntity.every((q: Record<string, any>) => q['@type'] === 'Question' && q.acceptedAnswer['@type'] === 'Answer'), lang).toBe(true);
    }
  });
});
