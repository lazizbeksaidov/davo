// Matnni nusxalash. Ba'zi ichki brauzerlarda (masalan, Telegram ichida) clipboard API bo'lmaydi yoki rad etadi —
// shunda eski usul (vaqtinchalik matn maydoni) sinab ko'riladi. true — nusxalandi.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* pastdagi usulga o'tamiz */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
