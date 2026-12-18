// Telegram Mini App: to'liq ekran, ranglar va tasodifan yopilib ketmaslik. Telegram'dan tashqarida hech narsa qilmaydi.
interface WebApp {
  ready(): void;
  expand(): void;
  platform?: string;
  isVersionAtLeast?(v: string): boolean;
  requestFullscreen?(): void;
  disableVerticalSwipes?(): void;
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

export function setupMiniApp() {
  const wa = webApp();
  if (!wa) return;
  wa.ready();
  wa.expand();
  document.documentElement.classList.add('in-telegram');
  const atLeast = (v: string) => !!wa.isVersionAtLeast?.(v);
  // Telefonda butun ekran: tepada Telegram sarlavhasi uchun bo'sh joy qolmaydi (Bot API 8.0+).
  // Kompyuterda oddiy oyna qoladi — u yerda to'liq ekran noqulay.
  if ((wa.platform === 'ios' || wa.platform === 'android') && atLeast('8.0')) safe(() => wa.requestFullscreen?.());
  // Sahifani pastga tortganda ilova yopilib ketmasin
  if (atLeast('7.7')) safe(() => wa.disableVerticalSwipes?.());
  paintMiniApp();
  setMiniAppBack(backWanted); // skript yuklanguncha so'ralgan holat
}
