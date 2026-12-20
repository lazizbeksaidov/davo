// Tanishtiruv sahifasining HTML'i: build vaqtida uch tilda bitta andozadan chiqadi (config/landing-plugin.ts).
// Sof funksiyalar: kirish — til, chiqish — satr. Har bir matn HTML'ga qo'yilishidan oldin kodlanadi (T),
// shuning uchun matnda "<" yoki qo'shtirnoq uchrasa ham sahifa buzilmaydi.
import { LANGS, type Lang } from '../domain/lang.ts';
import { LANDING, type Chapter, type LandingContent } from './content.ts';

export const SITE = 'https://davoai.uz';
/** Bot manzili: src/account.ts dagi BOT_USERNAME bilan bir xil (test solishtiradi). U fayl React'ni tortib keladi, shuning uchun bu yerga import qilinmaydi */
export const BOT_URL = 'https://t.me/mydavo_bot';
export const LAWYER_URL = `${BOT_URL}?start=lawyer`;
/** Ilova oddiy brauzerda shu manzilda ochiladi ("/" endi tanishtiruv sahifasi) */
export const APP_PATH = '/app';
export const TERMS_PATH = '/shartlar';
export const LANG_PATH: Record<Lang, string> = { uz: '/', ru: '/ru/', en: '/en/' };
export const pageUrl = (lang: Lang): string => SITE + LANG_PATH[lang];
export const OG_IMAGE = `${SITE}/img/landing/og.jpg`;
/** Birinchi ekrandagi rasm: <head> dagi skript uni brauzerda darhol so'raydi (./gate.ts) */
export const HERO_IMAGE = '/img/landing/screen-home.webp';

const LANG_NAME: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English' };

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Son guruhlari ("29 000"), sondan keyingi pul birligi ("29 000 so'm") va tire satr oxirida uzilib qolmasin: oralariga uzilmas bo'shliq qo'yiladi */
export const typo = (s: string): string =>
  s
    .replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
    .replace(/(\d) (?=(?:so'm|сум|UZS)(?![\p{L}\d]))/gu, '$1\u00a0')
    .replace(/ —/g, '\u00a0—');
const T = (s: string): string => esc(typo(s));

// ---------- belgilar (faqat ma'no beradigan joyda) ----------

const svg = (body: string, size = 20): string => `<svg class="lp-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
/** Qog'oz samolyot: tugma Telegram'ga olib borishini bildiradi */
const PLANE = svg('<path d="M21 3 2.6 10.3l6.4 2.5L11.4 20l3.3-4.8 4.5 3.3L21 3Z"/><path d="M9 12.8 21 3"/>');
const ARROW = svg('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>', 18);
const CALC = svg('<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8"/><path d="M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/>', 20);
const SHIELD = svg('<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>', 20);
const CHECK = svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 16);

// ---------- umumiy bo'laklar ----------

/** Skrinshot (692×1498). Hammasi lazy: Telegram ichida yashirin turgan sahifa birorta ham skrinshot yuklamaydi */
const shot = (name: string, alt: string, attrs = ''): string => `<img src="/img/landing/${name}.webp" width="692" height="1498" alt="${T(alt)}" loading="lazy" decoding="async"${attrs}>`;
const phone = (img: string, cls = ''): string => `<div class="lp-phone${cls ? ` ${cls}` : ''}">${img}</div>`;
/**
 * Logotip va nom. Sarlavhadagisi (`eager`) darhol yuklanadi: u birinchi ekranda turadi, kechiksa nom yonida bo'sh joy ko'rinib qoladi.
 * Ilova ham aynan shu faylni ishlatadi, shuning uchun Telegram ichida bu ortiqcha yuk emas. Pastdagisi — lazy.
 */
const brand = (lang: Lang, c: LandingContent, eager = false): string =>
  `<a class="lp-brand" href="${LANG_PATH[lang]}" aria-label="${T(c.header.home)}"><img src="/img/logo.webp" width="40" height="40" alt=""${eager ? '' : ' loading="lazy"'} decoding="async"><span>Davo</span></a>`;
const langs = (lang: Lang, c: LandingContent): string =>
  `<nav class="lp-langs" aria-label="${T(c.header.langLabel)}">${LANGS.map((l) => `<a href="${LANG_PATH[l]}" lang="${l}" hreflang="${l}" title="${esc(LANG_NAME[l])}"${l === lang ? ' aria-current="page"' : ''}>${l.toUpperCase()}</a>`).join(' ')}</nav>`;
const telegramBtn = (text: string, cls = ''): string => `<a class="lp-btn${cls ? ` ${cls}` : ''}" href="${BOT_URL}" data-goal="cta_telegram">${PLANE}<span>${T(text)}</span></a>`;
/**
 * Ilovaga olib kiradigan havola. data-app — bosilganda sahifa tili eslab qolinadi (./landing.ts: onLinkClick), ilova shu tilda ochiladi.
 * nofollow — /app robots.txt da yopiq: qidiruv tizimi uni shu havola orqali topib, tavsifsiz natija qilib chiqarmasin.
 */
const webLink = (text: string): string => `<a class="lp-link" href="${APP_PATH}" rel="nofollow" data-app data-goal="cta_web"><span>${T(text)}</span>${ARROW}</a>`;

// ---------- bo'limlar ----------

function header(lang: Lang, c: LandingContent): string {
  // Havolalar orasida bo'shliq qoldiriladi (bu yerda va pastda): matnni o'qiydigan dasturlar so'zlarni yopishtirib yubormasin
  const nav = (['tour', 'lawyers', 'price', 'faq'] as const).map((id) => `<a href="#${id}">${T(c.header.nav[id])}</a>`).join(' ');
  return `<a class="lp-skip" href="#main">${T(c.header.skip)}</a>
<header class="lp-header"><div class="lp-wrap lp-header-row">
${brand(lang, c, true)}
<nav class="lp-nav" aria-label="${T(c.header.navLabel)}">${nav}</nav>
<div class="lp-header-side">${langs(lang, c)} ${telegramBtn(c.header.cta, 'lp-btn-ink')}</div>
</div></header>`;
}

function hero(c: LandingContent, orb: boolean): string {
  return `<section class="lp-hero" aria-labelledby="lp-h1"><div class="lp-wrap lp-hero-grid">
<div class="lp-hero-text">
<p class="lp-label">${T(c.hero.label)}</p>
<h1 id="lp-h1" class="lp-h1">${T(c.hero.h1)} <span class="lp-accent">${T(c.hero.h1Accent)}</span></h1>
<p class="lp-lead">${T(c.hero.lead)}</p>
<div class="lp-cta">${telegramBtn(c.hero.primary)} ${webLink(c.hero.secondary)}</div>
<p class="lp-caption">${T(c.hero.caption)}</p>
</div>
<div class="lp-hero-art"><span class="lp-glow" aria-hidden="true"></span>${orb ? '<img class="lp-orb" src="/img/landing/orb.webp" width="1000" height="1000" alt="" loading="lazy" decoding="async">' : ''}<div class="lp-hero-stage">${phone(shot('screen-home', c.hero.alt, ' fetchpriority="high"'), 'lp-phone-hero')}<p class="lp-chip lp-chip-calc"><span class="lp-chip-ico" aria-hidden="true">${CALC}</span><span><small>${T(c.hero.chipCalc)}</small> <b>${T(c.hero.chipCalcValue)}</b></span></p><p class="lp-chip lp-chip-law"><span class="lp-chip-ico" aria-hidden="true">${SHIELD}</span><span>${T(c.hero.chipLawyer)}</span></p></div></div>
</div></section>`;
}

const SHOTS = ['screen-answer', 'screen-calc', 'screen-doc', 'screen-lawyers'] as const;

function chapter(ch: Chapter, i: number): string {
  return `<li class="lp-chapter${i === 0 ? ' is-active' : ''}">
<div class="lp-chapter-text">
<p class="lp-label"><span class="lp-num">${i + 1}</span> ${T(ch.label)}</p>
<h3 class="lp-h3">${T(ch.title)}</h3>
<p>${T(ch.text)}</p>
<p class="lp-example">${T(ch.example)}</p>
</div>
<figure class="lp-chapter-shot">${phone(shot(SHOTS[i], ch.alt), 'lp-phone-sm')}</figure>
</li>`;
}

function tour(c: LandingContent): string {
  // Kompyuterda chapdagi bitta telefon turadi va ekrani bo'limga qarab almashadi (landing.ts); telefonda har bo'limning o'z rasmi bor.
  // Ikkala nusxa ham shu yerda: qaysi biri ko'rinishini CSS hal qiladi, yashirin nusxa esa yuklanmaydi (lazy)
  const stage = c.tour.chapters.map((ch, i) => shot(SHOTS[i], ch.alt, i === 0 ? ' class="is-active"' : '')).join('');
  return `<section id="tour" class="lp-tour" aria-labelledby="lp-tour-title"><div class="lp-wrap">
<div class="lp-head"><p class="lp-label">${T(c.tour.label)}</p><h2 id="lp-tour-title" class="lp-h2">${T(c.tour.title)}</h2></div>
<div class="lp-tour-grid">
<div class="lp-stage">${phone(stage, 'lp-phone-stage')}</div>
<ol class="lp-chapters">
${c.tour.chapters.map(chapter).join('\n')}
</ol>
</div>
</div></section>`;
}

function trust(c: LandingContent): string {
  return `<section id="trust" class="lp-trust" aria-labelledby="lp-trust-title"><div class="lp-wrap">
<p class="lp-label">${T(c.trust.label)}</p>
<h2 id="lp-trust-title" class="lp-statement">${T(c.trust.statement)}</h2>
<ul class="lp-facts">
${c.trust.facts.map((f) => `<li><h3>${T(f.title)}</h3> <p>${T(f.text)}</p></li>`).join('\n')}
</ul>
</div></section>`;
}

function lawyers(c: LandingContent): string {
  return `<section id="lawyers" class="lp-lawyers" aria-labelledby="lp-lawyers-title"><div class="lp-wrap"><div class="lp-panel">
<div class="lp-lawyers-art">${phone(shot('screen-cabinet', c.lawyers.alt))}</div>
<div class="lp-lawyers-text">
<p class="lp-label">${T(c.lawyers.label)}</p>
<h2 id="lp-lawyers-title" class="lp-h2">${T(c.lawyers.title)}</h2>
<ul class="lp-checks">
${c.lawyers.points.map((p) => `<li>${CHECK}<span>${T(p)}</span></li>`).join('\n')}
</ul>
<a class="lp-btn" href="${LAWYER_URL}" data-goal="cta_lawyer"><span>${T(c.lawyers.cta)}</span>${ARROW}</a>
</div>
</div></div></section>`;
}

/** Tarif kartasi. PRO — ajratilgan (to'q fon, oltin tugma); tugma botni ochadi: PRO uchun to'g'ridan-to'g'ri obuna bo'limi (?start=sub) */
function plan(p: LandingContent['price']['plans']['free'], pro: false): string;
function plan(p: LandingContent['price']['plans']['pro'], pro: true): string;
function plan(p: LandingContent['price']['plans']['free'] & { badge?: string }, pro: boolean): string {
  const cta = pro
    ? `<a class="lp-btn lp-plan-btn" href="${BOT_URL}?start=sub" data-goal="cta_telegram">${PLANE}<span>${T(p.cta)}</span></a>`
    : telegramBtn(p.cta, 'lp-plan-btn lp-plan-btn-free');
  return `<article class="lp-plan${pro ? ' lp-plan-pro' : ''}">
${pro && p.badge ? `<p class="lp-plan-badge">${T(p.badge)}</p>` : ''}<h3 class="lp-plan-name">${T(p.name)}</h3>
<p class="lp-plan-price"><b>${T(p.price)}</b> <span>${T(p.per)}</span></p>
<p class="lp-plan-blurb">${T(p.blurb)}</p>
<ul class="lp-plan-list">${p.points.map((x) => `<li>${CHECK}<span>${T(x)}</span></li>`).join('')}</ul>
${cta}
</article>`;
}

function price(c: LandingContent): string {
  const { cols, rows } = c.price;
  // Tor ekranda jadval ustma-ust ko'rinishga o'tadi (display o'zgaradi): ekran o'quvchi jadvalligini yo'qotmasligi uchun rollar ochiq yozilgan
  const row = (r: (typeof rows)[number]) =>
    `<tr role="row"><th scope="row" role="rowheader">${T(r.feature)}</th><td role="cell" data-plan="${T(cols.free)}">${T(r.free)}</td><td role="cell" data-plan="${T(cols.pro)}">${T(r.pro)}</td></tr>`;
  return `<section id="price" class="lp-price" aria-labelledby="lp-price-title"><div class="lp-wrap">
<div class="lp-head"><p class="lp-label">${T(c.price.label)}</p><h2 id="lp-price-title" class="lp-h2">${T(c.price.title)}</h2></div>
<div class="lp-plans">${plan(c.price.plans.free, false)}${plan(c.price.plans.pro, true)}</div>
<h3 class="lp-compare-title">${T(c.price.plans.compare)}</h3>
<table class="lp-table" role="table"><caption>${T(c.price.caption)}</caption>
<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">${T(cols.feature)}</th><th scope="col" role="columnheader">${T(cols.free)}</th><th scope="col" role="columnheader">${T(cols.pro)}</th></tr></thead>
<tbody role="rowgroup">
${rows.map(row).join('\n')}
</tbody></table>
<p class="lp-note">${T(c.price.note)}</p>
</div></section>`;
}

function faq(c: LandingContent): string {
  return `<section id="faq" class="lp-faq" aria-labelledby="lp-faq-title"><div class="lp-wrap lp-faq-grid">
<div class="lp-head"><p class="lp-label">${T(c.faq.label)}</p><h2 id="lp-faq-title" class="lp-h2">${T(c.faq.title)}</h2></div>
<div class="lp-qa">
${c.faq.items.map((f) => `<details><summary><h3>${T(f.q)}</h3></summary><p>${T(f.a)}</p></details>`).join('\n')}
</div>
</div></section>`;
}

function closing(c: LandingContent): string {
  return `<section class="lp-closing" aria-labelledby="lp-closing-title"><div class="lp-wrap">
<h2 id="lp-closing-title" class="lp-h2">${T(c.closing.title)}</h2>
<div class="lp-cta">${telegramBtn(c.closing.primary)} ${webLink(c.closing.secondary)}</div>
</div></section>`;
}

function footer(lang: Lang, c: LandingContent): string {
  // «Advokatlar uchun» sarlavhadagi shu nomli havola kabi bo'limga olib boradi (bitta nom — bitta manzil); botga faqat bo'limdagi tugma olib kiradi.
  // Shartlar sahifasi ilovaning ichida: data-app bilan u ham shu sahifa tilida ochiladi
  return `<footer class="lp-footer"><div class="lp-wrap">
<div class="lp-footer-row">
${brand(lang, c)}
<nav class="lp-footer-nav" aria-label="${T(c.footer.navLabel)}"><a href="${TERMS_PATH}" data-app>${T(c.footer.terms)}</a> <a href="${BOT_URL}" data-goal="cta_telegram">${T(c.footer.bot)}</a> <a href="#lawyers">${T(c.footer.lawyers)}</a></nav>
${langs(lang, c)}
</div>
<p class="lp-legal"><span>${T(c.footer.rights)}</span> <em>${T(c.footer.tagline)}</em> <span>${T(c.footer.disclaimer)}</span></p>
</div></footer>`;
}

export interface LandingOptions {
  /** public/img/landing/orb.webp bor: telefon ortiga bezak sifatida qo'yiladi (usiz ham sahifa to'liq ko'rinadi) */
  orb?: boolean;
}

/** <div id="landing"> ichiga qo'yiladigan HTML */
export function renderLanding(lang: Lang, opts: LandingOptions = {}): string {
  const c = LANDING[lang];
  return [header(lang, c), '<main id="main">', hero(c, !!opts.orb), tour(c), trust(c), lawyers(c), price(c), faq(c), closing(c), '</main>', footer(lang, c)].join('\n');
}

// ---------- <head>: qidiruv tizimlari va ulashish uchun ----------

export interface HeadOptions {
  /** Google Search Console va Yandex Webmaster tasdiqlash kodlari: bo'lsagina meta qo'shiladi */
  googleVerification?: string;
  yandexVerification?: string;
  /** Ulashganda chiqadigan rasmning to'liq manzili (shu tilga alohida rasm bo'lsa) */
  ogImage?: string;
}

/** schema.org ma'lumoti: tashkilot, sayt, ilova (bepul) va sahifadagi savol-javoblar (matni sahifadagi bilan bir xil) */
export function jsonLd(lang: Lang): Record<string, unknown> {
  const c = LANDING[lang];
  const org = { '@id': `${SITE}/#organization` };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', ...org, name: 'Davo', url: `${SITE}/`, logo: `${SITE}/logo-512.png`, sameAs: [BOT_URL] },
      { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'Davo', inLanguage: LANGS, publisher: org },
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl(lang)}#app`,
        name: 'Davo',
        description: typo(c.meta.description),
        url: pageUrl(lang),
        applicationCategory: 'ReferenceApplication',
        operatingSystem: 'Web, Telegram',
        inLanguage: lang,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'UZS' },
        publisher: org,
      },
      {
        '@type': 'FAQPage',
        '@id': `${pageUrl(lang)}#faq`,
        inLanguage: lang,
        mainEntity: c.faq.items.map((f) => ({ '@type': 'Question', name: typo(f.q), acceptedAnswer: { '@type': 'Answer', text: typo(f.a) } })),
      },
    ],
  };
}

/** <head> ga qo'yiladigan teglar: sarlavha, tavsif, asosiy manzil, til nusxalari, ulashish kartasi va schema.org */
export function renderHead(lang: Lang, opts: HeadOptions = {}): string {
  const c = LANDING[lang];
  const url = pageUrl(lang);
  const image = opts.ogImage || OG_IMAGE;
  const meta = (name: string, content: string) => `<meta name="${name}" content="${T(content)}">`;
  const og = (property: string, content: string) => `<meta property="${property}" content="${T(content)}">`;
  return [
    `<title>${T(c.meta.title)}</title>`,
    meta('description', c.meta.description),
    `<link rel="canonical" href="${url}">`,
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${pageUrl(l)}">`),
    `<link rel="alternate" hreflang="x-default" href="${pageUrl('uz')}">`,
    og('og:type', 'website'),
    og('og:site_name', 'Davo'),
    og('og:title', c.meta.title),
    og('og:description', c.meta.description),
    og('og:url', url),
    og('og:image', image),
    og('og:image:width', '1200'),
    og('og:image:height', '630'),
    og('og:image:alt', c.meta.ogAlt),
    og('og:locale', c.meta.locale),
    ...LANGS.filter((l) => l !== lang).map((l) => og('og:locale:alternate', LANDING[l].meta.locale)),
    meta('twitter:card', 'summary_large_image'),
    meta('twitter:title', c.meta.title),
    meta('twitter:description', c.meta.description),
    meta('twitter:image', image),
    meta('twitter:image:alt', c.meta.ogAlt),
    opts.googleVerification ? meta('google-site-verification', opts.googleVerification) : '',
    opts.yandexVerification ? meta('yandex-verification', opts.yandexVerification) : '',
    // "<" kodlanadi: matnda </script> uchrasa ham teg yopilib qolmaydi
    `<script type="application/ld+json">${JSON.stringify(jsonLd(lang)).replace(/</g, '\\u003c')}</script>`,
  ]
    .filter(Boolean)
    .join('\n');
}
