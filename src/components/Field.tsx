import type { CalcField } from '../domain/calculators/types';

const fmtMoney = (v: string) => {
  const d = v.replace(/\D/g, '');
  return d ? Number(d).toLocaleString('ru-RU').replace(/,/g, ' ') : '';
};

export function Field({ f, value, filling, onChange }: { f: CalcField; value: unknown; filling: boolean; onChange(v: string | undefined): void }) {
  const v = value === undefined || value === null ? '' : String(value);
  const cls = `field ${filling ? 'field-filling' : ''}`;
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between gap-2 text-base font-semibold text-ink">
        {f.label}
        {f.optional && <span className="text-sm font-normal text-muted">ixtiyoriy</span>}
      </span>
      {f.type === 'select' && f.options ? (
        <select key={filling ? 'f' + v : v} className={cls} value={v} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">Tanlang…</option>
          {f.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <div className="relative">
          <input
            key={filling ? 'f' + v : 'i'}
            className={cls}
            type={f.type === 'date' ? 'date' : 'text'}
            inputMode={f.type === 'money' || f.type === 'int' || f.type === 'percent' ? 'numeric' : undefined}
            value={f.type === 'money' ? fmtMoney(v) : v}
            placeholder={f.hint}
            onChange={(e) => onChange(f.type === 'money' ? e.target.value.replace(/\D/g, '') || undefined : e.target.value || undefined)}
          />
          {f.type === 'money' && v && <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted">so'm</span>}
        </div>
      )}
      {f.hint && f.type !== 'money' && f.type !== 'text' && <span className="mt-1 block text-sm text-muted">{f.hint}</span>}
    </label>
  );
}
