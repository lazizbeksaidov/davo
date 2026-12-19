// Tarjima: manba til — o'zbek. t("o'zbekcha matn") joriy tilda (rus/ingliz) qaytaradi; tarjima yo'q bo'lsa o'zbekchasi qoladi.
// Lug'at (i18n-dict.json) scripts/i18n-build.mjs bilan yig'iladi: kalit — o'zbekcha matn, qiymat — [ruscha, inglizcha].
// Ichida raqam bor matnlar (summa, sana, modda) andoza sifatida saqlanadi: raqamlar "#" ga almashadi va tarjimaga qayta qo'yiladi.
import dict from './i18n-dict.json';
import { getLang } from './lang';

const DICT = dict as Record<string, string[]>;
// Raqam guruhlari: "1 666 667", "24.01.2027", "0,1" — bitta "#"
const NUM = /\d+(?:[ \u00a0.,]\d+)*/g;

export const toKey = (text: string) => text.replace(NUM, '#');

export function t(text: string): string {
  const lang = getLang();
  if (lang === 'uz' || !text) return text;
  const i = lang === 'ru' ? 0 : 1;
  const exact = DICT[text];
  if (exact?.[i]) return exact[i];
  const nums = text.match(NUM);
  if (!nums) return text;
  const tpl = DICT[toKey(text)];
  if (!tpl?.[i]) return text;
  let n = 0;
  const out = tpl[i].replace(/#/g, () => {
    const v = nums[n++] ?? '';
    return lang === 'en' ? v.replace(/(\d),(\d)/g, '$1.$2') : v;
  });
  // Andoza bitta: «# kun» → «# days». Inglizchada bitta kun birlikda yoziladi («1 day»); «21 days», «0.1 days» o'zgarmaydi
  return lang === 'en' ? out.replace(/(^|[^\d.,])1 days\b/g, '$11 day') : out;
}
