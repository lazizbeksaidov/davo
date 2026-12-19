// Admin panel grafiklari. Bitta rang (--viz-1, ikkala rejimda tekshirilgan), ingichka ustunlar,
// ustiga borganda yoki klaviatura bilan tanlaganda aniq sonlar; har grafik ostida jadval ko'rinishi ham bor.
import { useState } from 'react';
import type { AdminText } from './text';

export interface DayRow {
  /** kk.oo */
  date: string;
  active: number;
  fresh: number;
  questions: number;
  tools: number;
  voiceMin: number;
}

/** Bitta ko'rsatkich: nom, katta son, izoh va (bo'lsa) 14 kunlik chiziqcha */
export function StatTile({ label, value, note, spark }: { label: string; value: string; note?: string; spark?: number[] }) {
  return (
    <div className="card flex min-w-0 flex-col p-5">
      <p className="text-[0.95rem] font-medium text-muted">{label}</p>
      <p className="mt-1 text-4xl font-semibold leading-none tracking-tight md:text-5xl">{value}</p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="min-w-0 text-[0.95rem] leading-snug text-muted">{note}</p>
        {spark && spark.some((v) => v > 0) && <Sparkline values={spark} />}
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const w = 96;
  const h = 28;
  const max = Math.max(1, ...values);
  const x = (i: number) => 4 + (i / Math.max(1, values.length - 1)) * (w - 8);
  const y = (v: number) => h - 4 - (v / max) * (h - 8);
  const last = values.length - 1;
  return (
    <svg className="viz-root shrink-0" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--color-muted)" strokeOpacity="0.55" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r="4" fill="var(--viz-1)" stroke="var(--color-paper)" strokeWidth="2" />
    </svg>
  );
}

/** O'qdagi eng katta qiymat: toza songacha yaxlitlanadi */
const niceMax = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 3 ? 3 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 6 ? 6 : m <= 8 ? 8 : 10) * p;
};

/** Kunlik faol foydalanuvchilar: har kunga bitta ustun. `rows` eskidan yangiga qarab keladi. */
export function DailyColumns({ rows, labels, fmt }: { rows: DayRow[]; labels: AdminText['chart']; fmt: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(1, ...rows.map((r) => r.active)));
  const peak = rows.reduce((best, r, i) => (r.active > rows[best].active ? i : best), 0);
  const last = rows.length - 1;
  const ticks = [max, max / 2, 0].filter((t) => Number.isInteger(t));
  const tip = hover === null ? null : rows[hover];
  // Yozuv ustun bilan birga siljiydi: chapdagi ustunda chap chetidan, o'ngdagisida o'ng chetidan boshlanadi — grafikdan chiqmaydi
  const tipAt = hover === null ? 0 : ((hover + 0.5) / rows.length) * 100;
  // Eng baland va oxirgi ustun yonma-yon bo'lsa, ikki son ustma-ust tushmasin: faqat eng balandi yoziladi
  const labelled = (i: number) => i === peak || (i === last && Math.abs(last - peak) > 1);

  return (
    <figure className="viz-root m-0">
      <div className="relative ml-9 mt-8 h-48">
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 border-t border-sand" style={{ bottom: `${(t / max) * 100}%` }}>
            <span className="absolute -left-9 w-8 -translate-y-1/2 text-right text-xs tabular-nums text-muted">{fmt(t)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end">
          {rows.map((r, i) => (
            <div
              key={r.date}
              tabIndex={0}
              role="img"
              aria-label={`${r.date}: ${labels.active} ${fmt(r.active)}, ${labels.fresh} ${fmt(r.fresh)}, ${labels.questions} ${fmt(r.questions)}`}
              className="group relative flex h-full flex-1 cursor-default items-end justify-center outline-none"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover((h) => (h === i ? null : h))}
              onFocus={() => setHover(i)}
              onBlur={() => setHover((h) => (h === i ? null : h))}
            >
              <div
                className="relative w-[min(24px,62%)] rounded-t-[4px] bg-[var(--viz-1)] transition-[filter] group-hover:brightness-110 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ink"
                style={{ height: `${(r.active / max) * 100}%`, minHeight: r.active ? 3 : 0 }}
              >
                {labelled(i) && r.active > 0 && hover === null && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-xs font-semibold tabular-nums text-ink">{fmt(r.active)}</span>
                )}
              </div>
            </div>
          ))}
        </div>
        {tip && hover !== null && (
          <div
            className="pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-full rounded-xl border border-sand bg-paper px-3 py-2 text-sm shadow-lg"
            style={{ left: `${tipAt}%`, transform: `translateX(-${tipAt}%)` }}
          >
            <p className="text-xs text-muted">{tip.date}</p>
            <p className="flex flex-wrap gap-x-3">
              {(
                [
                  [labels.active, tip.active],
                  [labels.fresh, tip.fresh],
                  [labels.questions, tip.questions],
                ] as const
              ).map(([k, v]) => (
                <span key={k}>
                  <span className="text-muted">{k}:</span> <b className="tabular-nums">{fmt(v)}</b>
                </span>
              ))}
            </p>
          </div>
        )}
      </div>
      <div className="ml-9 mt-1.5 flex" aria-hidden>
        {rows.map((r, i) => (
          <span key={r.date} className="flex-1 text-center text-[11px] tabular-nums text-muted">
            {(last - i) % 2 === 0 ? r.date : ''}
          </span>
        ))}
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-[0.95rem] font-semibold text-leaf">{labels.table}</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[0.95rem]">
            <thead className="text-sm text-muted">
              <tr>
                <th className="py-1.5 font-medium">{labels.date}</th>
                <th className="text-right font-medium">{labels.active}</th>
                <th className="text-right font-medium">{labels.fresh}</th>
                <th className="text-right font-medium">{labels.questions}</th>
                <th className="text-right font-medium">{labels.tools}</th>
                <th className="text-right font-medium">{labels.voice}</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.date} className="border-t border-sand/70 tabular-nums">
                  <td className="py-1.5">{r.date}</td>
                  <td className="text-right">{fmt(r.active)}</td>
                  <td className="text-right">{fmt(r.fresh)}</td>
                  <td className="text-right">{fmt(r.questions)}</td>
                  <td className="text-right">{fmt(r.tools)}</td>
                  <td className="text-right">{fmt(r.voiceMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Tartiblangan gorizontal ustunlar: kattasi tepada, qiymat har qator oxirida */
export function RankedBars({ rows, fmt, empty }: { rows: { label: string; value: number }[]; fmt: (n: number) => string; empty: string }) {
  if (!rows.length) return <p className="text-muted">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="viz-root m-0 grid list-none gap-3.5 p-0">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-[0.95rem]">
            <span className="min-w-0 leading-snug">{r.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">{fmt(r.value)}</span>
          </div>
          <div className="mt-1.5 h-2.5 rounded-r-[4px] bg-[var(--viz-1)]" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
        </li>
      ))}
    </ul>
  );
}
