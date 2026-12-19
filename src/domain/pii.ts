// LLM'ga yuborishdan oldin shaxsiy identifikatorlarni yashirish (server va brauzerdagi jonli suhbat uchun umumiy).
// JShShIR (PINFL) — 14 raqam; pasport — 2 lotin harfi + 7 raqam (AA1234567); karta raqami — 16 raqam.

export function maskPII(text: string): string {
  return text
    // Karta: to'rttadan guruhlangan 16 raqam. Yonma-yon ikki summa ("15 000 000 20 000 000") yoki ikki sana karta deb olinmaydi
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[KARTA]')
    .replace(/\b\d{14}\b/g, '[JSHSHIR]')
    // Faqat katta harf va probelsiz: aks holda "har oy 3500000" yoki "is 4500000" kabi summalar yashirilib qolardi
    .replace(/\b[A-Z]{2}\d{7}\b/g, '[PASPORT]');
}
