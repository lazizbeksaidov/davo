// Telegram Mini App: to'liq ekran, ranglar va tasodifan yopilib ketmaslik. Telegram'dan tashqarida hech narsa qilmaydi.
interface WebApp {
  ready(): void;
  expand(): void;
  platform?: string;
  isVersionAtLeast?(v: string): boolean;
  requestFullscreen?(): void;
  disableVerticalSwipes?(): void;
  onEvent?(event: string, cb: () => void): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
}
const webApp = () => (window as unknown as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;
const safe = (f: () => void) => {
  try {
    f();
  } catch {
    /* eski Telegram: bu imkoniyat yo'q */
  }
};

/** Telegram sarlavhasi va pastki chizig'ini ilova foniga moslaydi (kun/tun almashganda ham chaqiriladi) */
export function paintMiniApp() {
  const wa = webApp();
  if (!wa) return;
  const bg = document.documentElement.dataset.theme === 'dark' ? '#08120f' : '#f5f4ee';
  safe(() => wa.setHeaderColor?.(bg));
  safe(() => wa.setBackgroundColor?.(bg));
  safe(() => wa.setBottomBarColor?.(bg));
}

/**
 * Telegram oynasi yig'ildi yoki boshqa chatga o'tildi (sahifa «ko'rinadigan» bo'lib qolsa ham). Telegram skripti ilova ochilgandan keyin
 * yuklanadi, shuning uchun Telegram hodisasi shu yerda (skript tayyor bo'lgach) ulanadi va window'ga shu nom bilan uzatiladi:
 * sahifa ochilishida `window.Telegram` ni qidirgan tinglovchi hech qachon ulanmay qolardi
 */
export const MINIAPP_DEACTIVATED = 'davo:deactivated';

const goBack = () => history.back();
let backShown = false;
let backWanted = false;

/** Telegram'ning o'z "Orqaga" tugmasi: ichki sahifada ko'rinadi, bosilsa bir qadam orqaga qaytadi */
export function setMiniAppBack(visible: boolean) {
  backWanted = visible;
  const b = webApp()?.BackButton;
  if (!b || backShown === visible) return;
  backShown = visible;
  safe(() => {
    if (visible) {
      b.onClick(goBack);
      b.show();
    } else {
      b.offClick(goBack);
      b.hide();
    }
  });
}

/**
 * Qaysi Telegram ilovasida butun ekran so'raladi: telefon (ios, android) va kompyuter ilovalari (macos, tdesktop, unigram).
 * Brauzerdagi Telegram (weba, webk) kirmaydi: u yerda so'rov brauzerning o'zini to'liq ekranga o'tkazib yuboradi.
 */
export const wantsFullscreen = (platform?: string) => ['ios', 'android', 'macos', 'tdesktop', 'unigram'].includes(platform ?? '');

export function setupMiniApp() {
  const wa = webApp();
  if (!wa) return;
  wa.ready();
  wa.expand();
  document.documentElement.classList.add('in-telegram');
  const atLeast = (v: string) => !!wa.isVersionAtLeast?.(v);
  // Butun ekran (Bot API 8.0+): telefonda tepada Telegram sarlavhasi uchun bo'sh joy qolmaydi,
  // kompyuterdagi Telegram'da esa tor oyna o'rniga katta oyna ochiladi.
  if (wantsFullscreen(wa.platform) && atLeast('8.0')) safe(() => wa.requestFullscreen?.());
  // Sahifani pastga tortganda ilova yopilib ketmasin
  if (atLeast('7.7')) safe(() => wa.disableVerticalSwipes?.());
  paintMiniApp();
  setMiniAppBack(backWanted); // skript yuklanguncha so'ralgan holat
  // Jonli suhbat orqa fonda davom etmasin (useAgent shu hodisani tinglaydi)
  safe(() => wa.onEvent?.('deactivated', () => window.dispatchEvent(new Event(MINIAPP_DEACTIVATED))));
}
