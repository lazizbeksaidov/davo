// LLM'ga yuborishdan oldin shaxsiy identifikatorlarni yashirish.
// JShShIR (PINFL) — 14 raqam; pasport — 2 lotin harfi + 7 raqam (AA1234567); karta raqami — 16 raqam.

export function maskPII(text: string): string {
  return text
    .replace(/\b(?:\d[ -]?){15}\d\b/g, '[KARTA]')
    .replace(/\b\d{14}\b/g, '[JSHSHIR]')
    .replace(/\b[A-Za-z]{2}\s?\d{7}\b/g, '[PASPORT]');
}
