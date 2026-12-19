// <head> dagi kichik skript: sahifa chizilishidan OLDIN rejimni (ilova yoki tanishtiruv) <html data-mode> ga yozadi.
// Shu tufayli Telegram ichida tanishtiruv sahifasi bir lahzaga ham ko'rinmaydi, brauzerda esa ilova yuklanmaydi.
// Qaror ./mode.ts dagi funksiyalarning o'z matni bilan qabul qilinadi (toString): qoida bitta joyda yoziladi.
import { pageMode, readModeEnv } from './mode.ts';

/** Tanishtiruv sahifasi doim yorug': brauzer paneli ham qog'oz rangida (ilovaning tungi rejimi bu yerga tegmaydi) */
export const LANDING_THEME_COLOR = '#f5f4ee';

export interface GateOptions {
  /**
   * Ilova rejimida darhol so'raladigan fayllar (build vaqtida ma'lum bo'ladi). Bularsiz ham ishlaydi, lekin ilova bir so'rovga
   * kech ochiladi: kirish skripti yuklanib bo'lgachgina ilova bo'lagini so'raydi.
   */
  app?: { js: string[]; css: string[] };
  /** Tanishtiruv sahifasining birinchi ekranidagi rasm: brauzerda darhol so'raladi, Telegram ichida esa umuman yuklanmaydi */
  heroImage?: string;
}

/** JS matniga qo'yiladigan qiymat: </script> yoki HTML izohi bo'lib qolmasligi uchun "<" belgisi kodlanadi */
const lit = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

/** Skript matni (<script> tegisiz). Faqat ES5: eski WebView'da ham ishlashi kerak */
export function renderGateScript(opts: GateOptions = {}): string {
  const js = opts.app?.js ?? [];
  const css = opts.app?.css ?? [];
  const lines = [
    '(function(){',
    'var d=document,m="landing";',
    // Aniqlab bo'lmasa — tanishtiruv sahifasi: unda ilovaga olib kiradigan tugmalar bor
    `try{m=(${pageMode.toString()})((${readModeEnv.toString()})(window))}catch(e){}`,
    'd.documentElement.setAttribute("data-mode",m);',
    'function hint(a){try{var l=d.createElement("link"),k;for(k in a)l.setAttribute(k,a[k]);d.head.appendChild(l)}catch(e){}}',
    'if(m==="app"){',
    // Vite ilova bo'lagini aynan shu manzil va crossorigin bilan so'raydi: fayl ikki marta yuklanmaydi
    `${lit(js)}.forEach(function(u){hint({rel:"modulepreload",crossorigin:"",href:u})});`,
    // Uslub "preload" bo'lib keladi: Vite keyin uni haqiqiy stylesheet qilib ulaydi va yuklanishini kutadi (uslubsiz ilova chiqmaydi)
    `${lit(css)}.forEach(function(u){hint({rel:"preload",as:"style",crossorigin:"",href:u})});`,
    '}else{',
    `var t=d.querySelector('meta[name="theme-color"]');if(t)t.setAttribute("content",${lit(LANDING_THEME_COLOR)});`,
    opts.heroImage ? `hint({rel:"preload",as:"image",href:${lit(opts.heroImage)},fetchpriority:"high"});` : '',
    // Kirish skripti (type=module) yuklanmay qolsa, belgi olib tashlanadi va CSS skriptsiz ko'rinishga qaytadi: «Davo nima qiladi» bo'limida
    // har bo'lim o'z skrinshoti bilan chiqadi. Aks holda telefon ekranini almashtiradigan kod kelmay, to'rt bo'lim yonida bitta rasm turib qolardi.
    // Boshqa skriptlar (hisoblagichlar — ularni reklama to'sgichlari to'sadi) hisobga olinmaydi
    'try{window.addEventListener("error",function(e){var s=e&&e.target;if(s&&s.tagName==="SCRIPT"&&s.type==="module")d.documentElement.removeAttribute("data-mode")},true)}catch(e){}',
    '}',
    '})();',
  ];
  return lines.filter(Boolean).join('\n');
}
