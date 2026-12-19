// LLM'ga yuborishdan oldin shaxsiy identifikatorlarni yashirish (server va brauzerdagi jonli suhbat uchun umumiy).
// JShShIR (PINFL) — 14 raqam; pasport — 2 lotin harfi + 7 raqam (AA1234567, AA 1234567, AA-1234567, AA №1234567); karta raqami — 16 raqam.

/** Raqamdan keyin kelgan pul birligi: so'm, sum, сум, сўм, UZS, USD, $ */
const MONEY_AFTER = /^[ \u00A0]{0,2}(?:so['ʻʼ’‘`]?m|sum|сум|сўм|uzs|usd|\$)/i;

export function maskPII(text: string): string {
  return text
    // Karta: to'rttadan guruhlangan 16 raqam. Yonma-yon ikki summa ("15 000 000 20 000 000") yoki ikki sana karta deb olinmaydi
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[KARTA]')
    .replace(/\b\d{14}\b/g, '[JSHSHIR]')
    // Odamlar seriya va raqamni ko'pincha ajratib yozadi: orasida bitta probel, chiziqcha yoki № bo'lishi mumkin.
    // Ikkita KATTA harf sharti qoladi: aks holda "har oy 3500000" yoki "is 4500000" kabi summalar yashirilib qolardi.
    .replace(/\b[A-Z]{2} {0,2}№ {0,2}\d{7}\b/g, '[PASPORT]')
    // Probel yoki chiziqcha bilan ajratilgan raqamdan keyin pul birligi kelsa — bu summa ("TV 1200000 so'm turadi"): model uni ko'rishi kerak.
    // Yopishib yozilgan (AA1234567), № li yoki «pasport» so'zidan keyingi raqam pul birligidan qat'i nazar yashiriladi
    .replace(/\b[A-Z]{2}(?: {1,2}|-)\d{7}\b/g, (m, at: number, all: string) => (MONEY_AFTER.test(all.slice(at + m.length)) ? m : '[PASPORT]'))
    // Kichik harf bilan ham: seriya raqamga yopishgan bo'lsa (ab1234567) yoki oldida «pasport» so'zi turgan bo'lsa (pasportim Ab 1234567)
    .replace(/\b[A-Za-z]{2}\d{7}\b/g, '[PASPORT]')
    .replace(/(pasport|паспорт|passport)([^\s\d]{0,6}[\s:]{1,3}(?:seriya(?:si)?\s+)?)[A-Za-z]{2}(?: {0,2}№ {0,2}| {1,2}|-)?\d{7}\b/gi, '$1$2[PASPORT]');
}
