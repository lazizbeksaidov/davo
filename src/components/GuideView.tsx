// Qadam-baqadam qo'llanma oynasi: qisqa javob, qadamlar, hujjatlar, qayerga borish, muddat, qonuniy asos va manbalar.
import { BookOpenText, CalendarClock, ExternalLink, FileText, Landmark, RotateCcw, Scale, ShieldCheck, TriangleAlert } from 'lucide-react';
import { loadGuide } from '../agent/guide';
import { GUIDE_LABELS } from '../domain/guide';
import { useStore, type Workspace } from '../store';

export function GuideView({ ws }: { ws: Workspace }) {
  const [, dispatch] = useStore();
  const g = ws.guide;
  if (!g) return null;
  const L = GUIDE_LABELS[g.lang];

  if (g.status === 'loading')
    return (
      <div aria-live="polite" aria-busy>
        <p className="text-xl font-bold">{L.loading}…</p>
        <p className="mt-1 text-muted">{L.loadingHint}</p>
        <ol className="mt-5 grid gap-3">
          {[78, 92, 64, 85].map((w, i) => (
            <li key={i} className="flex animate-pulse items-start gap-3 rounded-2xl bg-sand/60 p-4" style={{ animationDelay: `${i * 160}ms` }}>
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-mint font-bold">{i + 1}</span>
              <span className="mt-1 grid flex-1 gap-2">
                <span className="h-4 rounded-full bg-sand" style={{ width: `${w}%` }} />
                <span className="h-3 rounded-full bg-sand" style={{ width: `${w - 22}%` }} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    );

  if (g.status === 'error' || !g.data)
    return (
      <div className="grid gap-4">
        <p className="flex items-center gap-2 text-lg font-semibold text-coral">
          <TriangleAlert className="size-5 shrink-0" aria-hidden /> {L.failed}
        </p>
        <button type="button" onClick={() => loadGuide(dispatch, g.question, g.lang)} className="on-deep inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 font-bold">
          <RotateCcw className="size-5" aria-hidden /> {L.retry}
        </button>
      </div>
    );

  const d = g.data;
  const official = d.sources.length > 0;
  // Qonun matniga havolalar: qidiruv manbalarida allaqachon bor manzil takrorlanmaydi
  const acts = (d.acts ?? []).filter((x) => !d.sources.some((s) => s.url === x.url));
  return (
    <div className="grid gap-5 text-left">
      <p className="text-lg leading-relaxed">{d.summary}</p>

      <section>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-leaf">{L.steps}</h3>
        <ol className="grid gap-2.5">
          {d.steps.map((s, i) => (
            <li key={i} className="flex gap-3 rounded-2xl border border-sand bg-field p-4">
              <span className="on-deep grid size-9 shrink-0 place-items-center rounded-full bg-deep font-bold">{i + 1}</span>
              <div className="min-w-0">
                <p className="text-lg leading-snug font-bold">{s.title}</p>
                {s.detail && <p className="mt-1 leading-relaxed text-muted">{s.detail}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {d.documents.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-leaf">
            <FileText className="size-4" aria-hidden /> {L.documents}
          </h3>
          <ul className="grid gap-1.5 pl-1">
            {d.documents.map((x) => (
              <li key={x} className="flex gap-2 leading-snug">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden /> {x}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(d.where || d.deadline) && (
        <section className="grid gap-2.5 sm:grid-cols-2">
          {d.where && (
            <div className="rounded-2xl bg-mint/60 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-leaf">
                <Landmark className="size-4" aria-hidden /> {L.where}
              </p>
              <p className="mt-1 font-semibold leading-snug">{d.where}</p>
            </div>
          )}
          {d.deadline && (
            <div className="rounded-2xl bg-gold-soft p-4">
              <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider">
                <CalendarClock className="size-4" aria-hidden /> {L.deadline}
              </p>
              <p className="mt-1 font-semibold leading-snug">{d.deadline}</p>
            </div>
          )}
        </section>
      )}

      {d.basis.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-leaf">
            <Scale className="size-4" aria-hidden /> {L.basis}
          </h3>
          <ul className="grid gap-1.5 pl-1 text-[0.97rem]">
            {d.basis.map((x) => (
              <li key={x} className="flex gap-2 leading-snug">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden /> {x}
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.conclusion && (
        <p className="on-deep rounded-2xl bg-deep p-4 text-lg leading-snug font-semibold">
          {L.conclusion}: {d.conclusion}
        </p>
      )}

      <section className="rounded-2xl border border-sand p-4">
        {official && (
          <>
            <p className="flex items-center gap-2 font-semibold text-leaf">
              <ShieldCheck className="size-5 shrink-0" aria-hidden /> {L.checked}
            </p>
            <SourceLinks items={d.sources} />
          </>
        )}
        {acts.length > 0 && (
          <>
            <p className={`flex items-center gap-2 font-semibold ${official ? 'mt-3' : ''}`}>
              <BookOpenText className="size-5 shrink-0 text-leaf" aria-hidden /> {L.acts}
            </p>
            <SourceLinks items={acts} />
          </>
        )}
        <p className={`${official || acts.length ? 'mt-2 ' : ''}text-sm leading-snug text-muted`}>{L.notice}</p>
      </section>
    </div>
  );
}

function SourceLinks({ items }: { items: { title: string; url: string }[] }) {
  return (
    <ul className="mt-2 grid gap-1">
      {items.map((s) => (
        <li key={s.url}>
          <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 max-w-full items-center gap-2 font-semibold underline decoration-sand underline-offset-4 hover:decoration-leaf">
            <ExternalLink className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 leading-snug">{s.title}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
