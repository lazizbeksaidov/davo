// Til: o'zbek (asosiy), rus va ingliz. Foydalanuvchi tilini matndan aniqlaymiz, aniq bo'lmasa ilovadagi tanlov ishlaydi.
export type Lang = 'uz' | 'ru' | 'en';
export const LANGS: Lang[] = ['uz', 'ru', 'en'];
export const asLang = (v: unknown): Lang | undefined => (v === 'uz' || v === 'ru' || v === 'en' ? v : undefined);

const EN = /\b(the|my|is|are|was|i|you|how|what|can|do|does|not|have|has|for|with|and|to|of|in|me|he|she|they|we|please|help|salary|paid|court|law|lawyer|debt|divorce|child|children|rent|landlord|employer|months?|husband|wife)\b/g;
const UZ = /\b(men|va|bilan|uchun|qanday|nima|kerak|bor|yo'q|emas|ham|bu|shu|oylik\w*|qarz\w*|bola\w*|ajrash\w*|ish|sud\w*|qancha|menga|mening|qilay|qilish|beri|oydan|million|ming|so'm)\b|[og]['‘’ʻ`]/g;

/** Matn tili. Ishonch yetarli bo'lmasa (masalan, faqat raqam) — undefined. */
export function detectLang(text: string): Lang | undefined {
  const t = text.toLowerCase();
  const cyr = (t.match(/[а-яёўқғҳ]/g) || []).length;
  const lat = (t.match(/[a-z]/g) || []).length;
  if (cyr > lat) return /[ўқғҳ]/.test(t) ? 'uz' : 'ru';
  if (!lat) return undefined;
  const en = (t.match(EN) || []).length;
  const uz = (t.match(UZ) || []).length;
  if (en >= 2 && en > uz) return 'en';
  return uz ? 'uz' : undefined;
}

/** Suhbat tili: oxirgi xabarlardan aniqlanadi, bo'lmasa ilovada tanlangan til */
export function chatLang(userTexts: string[], preferred?: Lang): Lang {
  for (const t of userTexts.slice(-3).reverse()) {
    const l = detectLang(t);
    if (l) return l;
  }
  return preferred ?? 'uz';
}

/** Nutq xizmatlari uchun til kodlari */
export const SPEECH: Record<Lang, { stt: string; tts: string; live: string }> = {
  uz: { stt: 'uzb', tts: 'uz', live: 'uz-UZ' },
  ru: { stt: 'rus', tts: 'ru', live: 'ru-RU' },
  en: { stt: 'eng', tts: 'en', live: 'en-US' },
};
