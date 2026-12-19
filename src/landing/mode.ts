// Sahifa rejimi: bitta HTML ikki xil ochiladi. Telegram oynasida va ilova manzillarida — ilova; oddiy brauzerda
// davoai.uz (yoki /ru, /en) ochilganda — mahsulotni tanishtiruvchi sahifa.
//
// DIQQAT: pageMode va readModeEnv funksiyalarining matni (toString) index.html dagi <head> skriptiga ham qo'yiladi
// (./gate.ts → config/landing-plugin.ts): qaror sahifa chizilishidan oldin shu kod bilan qabul qilinadi.
// Shuning uchun ikkalasi o'z-o'ziga yetarli va eski WebView tushunadigan uslubda yozilgan: import yo'q,
// tashqi o'zgaruvchi yo'q, `?.`, `??`, `=>` va `const/let` ishlatilmaydi.

export type PageMode = 'app' | 'landing';

export interface ModeEnv {
  pathname: string;
  search: string;
  hash: string;
  /** window.TelegramWebviewProxy bor: telefon va kompyuterdagi Telegram ilovalari */
  hasProxy: boolean;
  /** window.external.notify bor: eski Windows ilovasi */
  hasNotify: boolean;
  /** Sahifa iframe ichida: brauzerdagi Telegram Mini App'ni shunday ochadi */
  inFrame: boolean;
  /**
   * Sahifa bosh ekrandagi belgidan, brauzer panelisiz ochilgan (o'rnatilgan ilova). Bu Telegram belgisi emas — alohida belgi:
   * manifestdagi start_url faqat yangi o'rnatishlarga ta'sir qiladi, avval qo'yilgan belgi (ayniqsa iPhone'da) "/" ni ochaveradi.
   */
  standalone?: boolean;
}

/** Rejimni aniqlash uchun oynadan o'qiladigan narsalar (brauzerdagi `window` shunga mos keladi) */
export interface ModeWindow {
  location: { pathname: string; search: string; hash: string };
  TelegramWebviewProxy?: unknown;
  external?: unknown;
  parent?: unknown;
  navigator?: unknown;
  matchMedia?: unknown;
}

/**
 * Ilova yoki tanishtiruv sahifasi. Telegram belgilari — rasmiy Mini App skripti va src/account.ts (inTelegramContainer)
 * ishlatadigan o'sha uch yo'l; ularga manzildagi tgWebAppData, advokat kabinetiga olib kiradigan ?open, o'rnatilgan ilova oynasi
 * va ilova yo'llari qo'shiladi.
 */
export function pageMode(env: ModeEnv): PageMode {
  if (env.hash.indexOf('tgWebAppData') !== -1) return 'app';
  if (env.hasProxy || env.hasNotify || env.inFrame) return 'app';
  // Bosh ekranga o'rnatilgan ilova: odam belgini ilova uchun qo'ygan, reklama sahifasi uchun emas
  if (env.standalone === true) return 'app';
  // Botdagi «Kabinet» tugmasi: /?v=...&open=cabinet. "reopen=1" kabi boshqa nomlar bunga kirmaydi
  if (/(^|[?&])open(=|&|$)/.test(env.search)) return 'app';
  var path = env.pathname;
  if (path === '/' || path === '/ru' || path === '/ru/' || path === '/en' || path === '/en/') return 'landing';
  // /app, /admin, /shartlar va boshqa har qanday yo'l — ilova (avvalgidek)
  return 'app';
}

/** Oynadan rejim uchun kerakli belgilarni o'qiydi. Har biri alohida himoyalangan: bittasiga tegib bo'lmasa, qolganlari baribir o'qiladi */
export function readModeEnv(w: ModeWindow): ModeEnv {
  var env: ModeEnv = { pathname: '/', search: '', hash: '', hasProxy: false, hasNotify: false, inFrame: false, standalone: false };
  try {
    env.pathname = String(w.location.pathname);
    env.search = String(w.location.search);
    env.hash = String(w.location.hash);
  } catch (e) {
    /* manzilni o'qib bo'lmadi: odatiy qiymatlar qoladi */
  }
  try {
    env.hasProxy = w.TelegramWebviewProxy != null;
  } catch (e) {
    /* yo'q deb olinadi */
  }
  try {
    var ext = w.external;
    env.hasNotify = ext != null && (typeof ext === 'object' || typeof ext === 'function') && 'notify' in (ext as object);
  } catch (e) {
    /* yo'q deb olinadi */
  }
  try {
    env.inFrame = w.parent != null && w.parent !== w;
  } catch (e) {
    /* yo'q deb olinadi */
  }
  try {
    // iPhone: navigator.standalone; qolgan brauzerlar: display-mode so'rovi (matchMedia oynaning o'zida chaqiriladi, boshqa obyektda xato beradi)
    var nav = w.navigator as { standalone?: unknown } | null | undefined;
    env.standalone = (nav != null && nav.standalone === true) || (typeof w.matchMedia === 'function' && (w as { matchMedia(q: string): { matches: boolean } }).matchMedia('(display-mode: standalone)').matches === true);
  } catch (e) {
    /* yo'q deb olinadi */
  }
  return env;
}

/**
 * Yakuniy qaror (src/main.tsx): <head> dagi skript "app" degan bo'lsa — ilova. U "landing" degan yoki umuman ishlamagan bo'lsa,
 * qoida shu yerda yana bir marta tekshiriladi: Telegram belgisi skriptdan keyin paydo bo'lsa yoki skript matni buzilgan bo'lsa ham,
 * Mini App ichidagi odam tanishtiruv sahifasida qolib ketmaydi. Oddiy brauzerda ikkala tekshiruv ham "landing" deydi.
 * (Bu funksiya <head> skriptiga qo'yilmaydi.)
 */
export function resolveMode(preset: string | null | undefined, w: ModeWindow): PageMode {
  return preset === 'app' ? 'app' : pageMode(readModeEnv(w));
}
