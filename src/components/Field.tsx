import type { ChangeEvent } from 'react';
import { t } from '../i18n';
import { fmtMoney, moneyDigits, type CalcField } from '../domain/calculators/types';

// Maslahat BIR marta ko'rsatiladi (ilgari "1, 2, 3…" ham maydon ichida, ham ostida turardi):
// qisqa namuna ("Masalan: 5 000 000", "1, 2, 3…") — maydon ichida; izoh ("Bo'sh qolsa — bugun") — maydon ostida, yozayotganda ham ko'rinib turadi.
// Namuna kalit matnidan (o'zbekcha) aniqlanadi: "Masalan" bilan boshlanadi yoki ichida harf yo'q.
const isExample = (hint: string) => /^masalan\b/i.test(hint) || !/\p{L}/u.test(hint);
/** Telefonda maydon ichiga sig'adigan eng uzun namuna (belgi). Uzuni ichkarida kesilib qolardi — u ham maydon ostiga yoziladi */
const INSIDE_MAX = 22;

export function Field({ f, value, filling, onChange }: { f: CalcField; value: unknown; filling: boolean; onChange(v: string | undefined): void }) {
  const v = value === undefined || value === null ? '' : String(value);
  const cls = `field ${filling ? 'field-filling' : ''}`;
  const select = f.type === 'select' && !!f.options;
  const hint = f.hint ? t(f.hint) : '';
  // Sana maydoni brauzerning o'z namunasini ko'rsatadi, ro'yxatda esa namuna uchun joy yo'q: ularda maslahat doim ostida
  const inside = !!f.hint && !select && f.type !== 'date' && isExample(f.hint) && hint.length <= INSIDE_MAX;
  const money = f.type === 'money';
  // Pul maydonida ekrandagi matn (probellar bilan) saqlanadigan raqamlardan farq qiladi: React qiymatni almashtirganda kursor oxirga sakraydi.
  // O'rtadagi raqam tuzatilganda kursor o'sha raqamdan keyin qaytariladi (necha raqamdan keyin turgani bo'yicha)
  const onMoney = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const k = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
    onChange(moneyDigits(el.value) || undefined);
    requestAnimationFrame(() => {
      if (document.activeElement !== el) return;
      let i = 0;
      for (let c = 0; i < el.value.length && c < k; i++) if (/\d/.test(el.value[i])) c++;
      el.setSelectionRange(i, i);
    });
  };
  return (
    <label className="block">
      {/* «ixtiyoriy» belgisi odatda nom bilan bir qatorda, o'ngda. Nomning eng uzun so'zi yoniga sig'masa (320px ekran, ruscha «необязательно»)
          belgi keyingi qatorga tushadi — ilgari oynadan chiqib, kesilib qolardi */}
      <span className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-ink">
        <span className="flex-1">{t(f.label)}</span>
        {f.optional && <span className="shrink-0 text-sm font-normal text-muted">{t('ixtiyoriy')}</span>}
      </span>
      {select ? (
        // text-ellipsis: uzun variant ("Bo'shaganda kompensatsiya") tor ekranda harf o'rtasidan kesilmaydi, "…" bilan tugaydi
        <select key={filling ? 'f' + v : v} className={`${cls} text-ellipsis`} value={v} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">{t('Tanlang…')}</option>
          {f.options!.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.label)}
            </option>
          ))}
        </select>
      ) : (
        <div className="relative">
          <input
            key={filling ? 'f' + v : 'i'}
            // Summa yozilgach o'ngda "so'm" turadi: uzun son uning ostiga kirib ketmasligi uchun o'ngdan joy qoldiriladi
            className={`${cls} placeholder:text-muted ${money && v ? 'pr-16!' : ''}`}
            type={f.type === 'date' ? 'date' : 'text'}
            // Stavka kasr bo'lishi mumkin (14,5%): "decimal" klaviaturasida vergul bor, "numeric"da yo'q
            inputMode={f.type === 'percent' ? 'decimal' : money || f.type === 'int' ? 'numeric' : undefined}
            value={money ? fmtMoney(v) : v}
            placeholder={inside ? hint : undefined}
            onChange={(e) => (money ? onMoney(e) : onChange(e.target.value || undefined))}
          />
          {money && v && <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted">{t("so'm")}</span>}
        </div>
      )}
      {hint && !inside && <span className="mt-1.5 block text-sm leading-snug text-muted wrap-anywhere">{hint}</span>}
    </label>
  );
}
