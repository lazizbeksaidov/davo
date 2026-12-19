// Tashrif statistikasi — FAQAT tanishtiruv sahifasida. Ilovada odamlar huquqiy muammosini yozadi va aytadi:
// u yerga hech qanday tashqi hisoblagich qo'yilmaydi (bu fayl faqat ./landing.ts dan yuklanadi, ilova bo'lagiga kirmaydi).
// Hisoblagich raqamlari build vaqtida muhitdan olinadi (VITE_YM_ID, VITE_GA_ID). Raqam bo'lmasa bu fayl umuman so'ralmaydi.

export interface CounterIds {
  /** Yandex Metrika hisoblagichi raqami */
  ym?: string;
  /** Google Analytics 4 o'lchov identifikatori (G-XXXXXXXXXX) */
  ga?: string;
}

/** Shakli noto'g'ri qiymat hisobga olinmaydi: skript manziliga begona matn tushmasin */
export function counterIds(env: { ym?: unknown; ga?: unknown }): CounterIds {
  const clean = (v: unknown, shape: RegExp): string | undefined => (typeof v === 'string' && shape.test(v.trim()) ? v.trim() : undefined);
  return { ym: clean(env.ym, /^\d{4,12}$/), ga: clean(env.ga, /^G-[A-Z0-9]{4,16}$/i) };
}

type YmQueue = ((...args: unknown[]) => void) & { a?: unknown[]; l?: number };
interface AnalyticsWindow {
  ym?: YmQueue;
  dataLayer?: unknown[];
}
interface AnalyticsDocument {
  createElement(tag: 'script'): { async: boolean; src: string };
  head: { appendChild(node: unknown): unknown };
}

/**
 * Hisoblagichlarni ishga tushiradi va maqsadni (tugma bosildi) yuboradigan funksiyani qaytaradi.
 * Raqam yo'q yoki yaroqsiz bo'lsa hech narsa so'ralmaydi; qaytgan funksiya baribir xavfsiz chaqiriladi.
 */
export function startAnalytics(env: { ym?: unknown; ga?: unknown }, w: AnalyticsWindow = window as unknown as AnalyticsWindow, d: AnalyticsDocument = document as unknown as AnalyticsDocument): (goal: string) => void {
  const { ym, ga } = counterIds(env);
  const load = (src: string) => {
    const s = d.createElement('script');
    s.async = true;
    s.src = src;
    d.head.appendChild(s);
  };

  if (ym) {
    // Metrika skripti yuklanguncha chaqiruvlar navbatda turadi: skript ularni ym.a dan o'qiydi, ym.l — sahifa ochilgan vaqt
    if (!w.ym) {
      const queue: YmQueue = (...args: unknown[]) => void (queue.a ??= []).push(args);
      queue.l = Date.now();
      w.ym = queue;
    }
    load('https://mc.yandex.ru/metrika/tag.js');
    // Vebvizor ataylab o'chiq: seans yozib olinmaydi. Bosishlar xaritasi ham o'chiq: uni ko'rish uchun Metrika sahifani ramkada ochadi,
    // bizning xavfsizlik sarlavhamiz (frame-ancestors) esa bunga yo'l qo'ymaydi — ko'rib bo'lmaydigan ma'lumot yig'ilmaydi.
    // Tashqi havolalar va aniq rad etish ko'rsatkichi yoqilgan
    w.ym(Number(ym), 'init', { clickmap: false, trackLinks: true, accurateTrackBounce: true, webvisor: false });
  }

  let gtag: ((...command: unknown[]) => void) | undefined;
  if (ga) {
    const layer = (w.dataLayer ??= []);
    // gtag buyruqlari dataLayer'ga aynan `arguments` obyekti bo'lib tushishi kerak (massivni Google boshqacha o'qiydi) — shuning uchun oddiy funksiya
    gtag = function () {
      layer.push(arguments);
    };
    gtag('js', new Date());
    // Faqat tashrif statistikasi: reklama uchun shaxsiylashtirish va Google signallari o'chiq (shartlarda «ma'lumot reklama uchun sotilmaydi» deyilgan)
    gtag('config', ga, { allow_google_signals: false, allow_ad_personalization_signals: false });
    load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga)}`);
  }

  return (goal: string) => {
    try {
      if (ym) w.ym?.(Number(ym), 'reachGoal', goal);
      gtag?.('event', goal);
    } catch {
      /* statistika sahifani to'xtatmaydi */
    }
  };
}
