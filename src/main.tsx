// Kirish nuqtasi. Bitta HTML ikki xil ochiladi (./landing/mode.ts): Telegram ichida va ilova manzillarida — ilova,
// oddiy brauzerda davoai.uz ochilganda — tanishtiruv sahifasi. Bu fayl ataylab kichik: qaysi biri kerakligini aniqlab,
// faqat o'shaning bo'lagini yuklaydi. Brauzerdagi mehmon ilovaning JS va CSS fayllarini yuklab o'tirmaydi,
// ilovaga esa tanishtiruv sahifasining kodi qo'shilmaydi.
import { resolveMode } from './landing/mode';

/** Ilovaning brauzer oynasidagi nomi avvalgidek qoladi: HTML'dagi sarlavha qidiruv tizimlari uchun yozilgan */
const APP_TITLE = 'Davo — huquqiy muammoga davo';
/** Ilova bo'lagi yuklanmasa, shuncha kutib yana bir marta so'raladi (aloqa bir lahzaga uzilgan bo'lishi mumkin) */
export const RETRY_MS = 1500;

/** Bo'lakni yuklaydi; yuklanmasa bir marta qayta urinadi. `false` — ikkala urinish ham o'tmadi */
export function loadWithRetry(load: () => Promise<unknown>, wait: (ms: number) => Promise<unknown> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<boolean> {
  return load()
    .catch(() => wait(RETRY_MS).then(load))
    .then(
      () => true,
      () => false,
    );
}

/** Ilova yuklanmaganda chiqadigan matn va tugma yozuvi. Ilova lug'ati hali kelmagan — shuning uchun uch til shu yerda */
export function failText(lang: string | null | undefined): { text: string; button: string } {
  if (lang === 'ru') return { text: 'Не удалось загрузить Davo. Проверьте интернет и обновите страницу.', button: 'Обновить' };
  if (lang === 'en') return { text: 'Davo could not load. Check your connection and reload the page.', button: 'Reload' };
  return { text: "Davo yuklanmadi. Internetni tekshirib, sahifani qayta yuklang.", button: 'Qayta yuklash' };
}

/**
 * Ilova bo'lagi yoki uslubi kelmadi: bo'sh ekran qolmasin. «Qayta yuklash» tugmasi sahifani boshidan ochadi
 * (Telegram ichida manzildagi kirish ma'lumoti ham saqlanadi). Ilova uslubi yo'q — ko'rinish shu yerda, inline yozilgan.
 */
function showReload(doc: Document): void {
  const root = doc.getElementById('root');
  // Ilova nimadir chizib ulgurgan bo'lsa (xato keyinroq chiqqan) — ustidan yozilmaydi
  if (!root || root.firstChild) return;
  let lang: string | null = null;
  try {
    lang = localStorage.getItem('davo_lang');
  } catch {
    /* xotiraga tegib bo'lmadi: o'zbekcha chiqadi */
  }
  const { text, button } = failText(lang);
  const box = doc.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText = 'min-height:80vh;display:grid;place-content:center;justify-items:center;gap:16px;padding:24px;box-sizing:border-box;text-align:center;font:600 17px/1.5 Manrope,system-ui,sans-serif';
  const p = doc.createElement('p');
  p.style.cssText = 'margin:0;max-width:22em';
  p.textContent = text;
  const btn = doc.createElement('button');
  btn.type = 'button';
  // Oltin tugma: yorug' va tungi fonda ham ko'rinadi (fon rangini <head> dagi uslub mavzuga qarab qo'ygan)
  btn.style.cssText = 'min-height:48px;padding:0 24px;border:0;border-radius:14px;background:#d9a520;color:#0b3d2e;font:700 16px/1 Manrope,system-ui,sans-serif;cursor:pointer';
  btn.textContent = button;
  btn.addEventListener('click', () => location.reload());
  box.append(p, btn);
  root.append(box);
}

function start(doc: Document): void {
  const html = doc.documentElement;
  // Rejimni <head> dagi skript sahifa chizilishidan oldin qo'ygan. Uning "landing" degani shu yerda yana bir marta tekshiriladi (resolveMode)
  const mode = resolveMode(html.dataset.mode, window);
  html.dataset.mode = mode;

  if (mode === 'app') {
    doc.title = APP_TITLE;
    // Yashirin turgan tanishtiruv sahifasi ilovaga kerak emas: sahifadan olib tashlanadi (id'lari ilovaniki bilan to'qnashmasin)
    doc.getElementById('landing')?.remove();
    void loadWithRetry(() => import('./app-main')).then((ok) => {
      if (!ok) showReload(doc);
    });
  } else {
    // Bo'lak kelmasa belgi olib tashlanadi: CSS skriptsiz ko'rinishga qaytadi va har bo'lim o'z skrinshoti bilan chiqadi
    // (aks holda «Davo nima qiladi» bo'limida telefon ekrani almashmay, to'rtala bo'lim yonida bitta rasm turib qolardi)
    void import('./landing/landing').catch(() => html.removeAttribute('data-mode'));
  }
}

// Testlarda (brauzersiz) faqat sof funksiyalar ishlatiladi
if (typeof document !== 'undefined') start(document);
