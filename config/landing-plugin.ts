// Vite plagini: index.html dagi uch o'rinni (<!--landing:mode-->, <!--landing:head-->, <!--landing:body-->) to'ldiradi.
// Bosh sahifa o'zbekcha chiqadi; build oxirida xuddi shu fayl havolalari bilan ru/index.html va en/index.html ham yoziladi,
// dev rejimida esa /ru va /en shu tildagi sahifani beradi. Matn va andoza src/landing/ ichida (sof funksiyalar).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnv, type IndexHtmlTransformContext, type Plugin } from 'vite';
// Kengaytma (.ts) ataylab yozilgan: bu fayllarni vite.config Node'ning o'zida yuklaydi (shu zanjirdagi src/landing fayllarida ham shunday)
import { LANGS, type Lang } from '../src/domain/lang.ts';
import { renderGateScript, type GateOptions } from '../src/landing/gate.ts';
import { HERO_IMAGE, SITE, renderHead, renderLanding, type HeadOptions } from '../src/landing/template.ts';

export const PLACE = { mode: '<!--landing:mode-->', head: '<!--landing:head-->', body: '<!--landing:body-->' } as const;
const HTML_LANG = /<html lang="[^"]*"/;

/** '/ru', '/ru/', '/en', '/en/' (so'rov qatori bilan ham) → til. Boshqa manzil (jumladan "/") — undefined */
export function langOfUrl(url: string | undefined): Lang | undefined {
  const m = /^\/(ru|en)\/?(?:[?#]|$)/.exec(url ?? '');
  return m ? (m[1] as Lang) : undefined;
}

export interface DocumentOptions {
  /** Qidiruv tizimlarining tasdiqlash kodlari (muhit o'zgaruvchilaridan) */
  verify?: Pick<HeadOptions, 'googleVerification' | 'yandexVerification'>;
  /** Shu tilga alohida tayyorlangan ulashish rasmi (to'liq manzil) */
  ogImages?: Partial<Record<Lang, string>>;
  /** public/img/landing/orb.webp bor */
  orb?: boolean;
  /** Ilova rejimida darhol so'raladigan fayllar */
  app?: GateOptions['app'];
}

/** index.html (o'rinlari bilan) → shu tildagi tayyor hujjat. O'rin topilmasa xato: yarim to'lgan sahifa jimgina chiqib ketmasin */
export function fillDocument(template: string, lang: Lang, opts: DocumentOptions = {}): string {
  for (const mark of Object.values(PLACE)) if (!template.includes(mark)) throw new Error(`index.html: ${mark} o'rni topilmadi`);
  if (!HTML_LANG.test(template)) throw new Error('index.html: <html lang="..."> topilmadi');
  // Almashtirish funksiya orqali: matndagi "$" belgisi maxsus ma'noda o'qilmaydi
  return template
    .replace(HTML_LANG, () => `<html lang="${lang}"`)
    .replace(PLACE.mode, () => `<script>${renderGateScript({ app: opts.app, heroImage: HERO_IMAGE })}</script>`)
    .replace(PLACE.head, () => renderHead(lang, { ...opts.verify, ogImage: opts.ogImages?.[lang] }))
    .replace(PLACE.body, () => renderLanding(lang, { orb: opts.orb }));
}

type Bundle = NonNullable<IndexHtmlTransformContext['bundle']>;
type Chunk = Extract<Bundle[string], { type: 'chunk' }>;

/**
 * Ilova bo'lagi (src/app-main.tsx) va u bilan birga keladigan fayllar: <head> dagi skript ularni Telegram ichida darhol so'raydi.
 * Kirish skripti o'zi yuklaydigan fayllar kirmaydi. Bo'lak topilmasa — bo'sh ro'yxat (ilova baribir ochiladi, faqat bir so'rovga kech).
 */
export function appAssets(bundle: Bundle | undefined, base = '/'): { js: string[]; css: string[] } {
  const chunks = Object.values(bundle ?? {}).filter((c): c is Chunk => c.type === 'chunk');
  const byFile = new Map(chunks.map((c) => [c.fileName, c]));
  const collect = (start: Chunk[], skip: Set<string>): Chunk[] => {
    const seen: Chunk[] = [];
    const walk = (c: Chunk | undefined) => {
      if (!c || skip.has(c.fileName) || seen.includes(c)) return;
      seen.push(c);
      c.imports.forEach((f) => walk(byFile.get(f)));
    };
    start.forEach(walk);
    return seen;
  };
  const app = chunks.find((c) => c.isDynamicEntry && /\/src\/app-main\.tsx$/.test(c.facadeModuleId ?? ''));
  if (!app) return { js: [], css: [] };
  const preloaded = new Set(collect(chunks.filter((c) => c.isEntry), new Set()).map((c) => c.fileName));
  const mine = collect([app], preloaded);
  const css = new Set<string>();
  for (const c of mine) for (const f of (c as { viteMetadata?: { importedCss?: Iterable<string> } }).viteMetadata?.importedCss ?? []) css.add(f);
  return { js: mine.map((c) => base + c.fileName), css: [...css].map((f) => base + f) };
}

export function landingPlugin(): Plugin {
  let root = process.cwd();
  let base = '/';
  let publicDir = '';
  let verify: DocumentOptions['verify'] = {};
  /** Build paytida tayyorlangan rus va ingliz sahifalari (generateBundle'da faylga aylanadi) */
  const localized = new Map<Lang, string>();

  const inPublic = (file: string) => !!publicDir && existsSync(join(publicDir, file));
  /** Rasmlar keyinroq qo'shilishi mumkin: har safar diskdan qaraladi */
  const documentOptions = (bundle?: Bundle): DocumentOptions => ({
    verify,
    orb: inPublic('img/landing/orb.webp'),
    ogImages: Object.fromEntries(LANGS.filter((l) => inPublic(`img/landing/og-${l}.jpg`)).map((l) => [l, `${SITE}/img/landing/og-${l}.jpg`])),
    app: appAssets(bundle, base),
  });

  return {
    name: 'davo-landing',
    configResolved(config) {
      root = config.root;
      base = config.base;
      publicDir = config.publicDir;
      // Test rejimida muhit kalitlari yuklanmaydi (vite.config.ts dagi qoida bilan bir xil)
      const env = config.mode === 'test' ? {} : loadEnv(config.mode, config.envDir, 'VITE_');
      verify = { googleVerification: env.VITE_GOOGLE_SITE_VERIFICATION?.trim() || undefined, yandexVerification: env.VITE_YANDEX_VERIFICATION?.trim() || undefined };
    },
    transformIndexHtml: {
      // Vite o'z ishini tugatgandan keyin: fayl havolalari tayyor, sahifa matniga esa Vite tegmaydi (rasm manzillarini qidirib yurmaydi)
      order: 'post',
      handler(html, ctx) {
        // Boshqa HTML fayl (o'rinlari yo'q) bo'lsa tegilmaydi
        if (!Object.values(PLACE).some((mark) => html.includes(mark))) return;
        if (!ctx.bundle) return fillDocument(html, langOfUrl(ctx.originalUrl) ?? 'uz', documentOptions());
        const opts = documentOptions(ctx.bundle);
        for (const lang of LANGS) if (lang !== 'uz') localized.set(lang, fillDocument(html, lang, opts));
        return fillDocument(html, 'uz', opts);
      },
    },
    generateBundle: {
      // Vite index.html ni shu qadamda tayyorlaydi: til nusxalari undan keyin qo'shiladi
      order: 'post',
      handler(_options, bundle) {
        if (!localized.size) {
          if ('index.html' in bundle) this.error("davo-landing: index.html tayyor, lekin rus va ingliz sahifalari yig'ilmadi");
          return;
        }
        for (const [lang, source] of localized) this.emitFile({ type: 'asset', fileName: `${lang}/index.html`, source });
        localized.clear();
      },
    },
    writeBundle(options) {
      // Ehtiyot chorasi: Vite'ning keyingi versiyasida qadamlar tartibi o'zgarib, sahifalar yuqoridagi qadamdan KEYIN tayyor bo'lsa,
      // ular shu yerda to'g'ridan-to'g'ri diskka yoziladi — rus va ingliz sahifasiz build jim chiqib ketmaydi
      if (!localized.size || !options.dir) return;
      for (const [lang, source] of localized) {
        mkdirSync(join(options.dir, lang), { recursive: true });
        writeFileSync(join(options.dir, lang, 'index.html'), source);
      }
      localized.clear();
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const lang = langOfUrl(req.url);
        if (!lang || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        try {
          const raw = await readFile(join(root, 'index.html'), 'utf8');
          // Til transformIndexHtml'ga asl manzil orqali yetadi (yuqoridagi handler: ctx.originalUrl)
          const html = await server.transformIndexHtml('/index.html', raw, req.url);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        } catch (e) {
          next(e);
        }
      });
    },
    configurePreviewServer(server) {
      // `vite preview` ham Vercel kabi javob bersin: /ru va /en — o'z fayliga (vercel.json dagi qoidalar)
      server.middlewares.use((req, _res, next) => {
        const lang = langOfUrl(req.url);
        if (lang) req.url = `/${lang}/index.html`;
        next();
      });
    },
  };
}
