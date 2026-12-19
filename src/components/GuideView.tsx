// Qadam-baqadam qo'llanma oynasi: qisqa javob, qadamlar, hujjatlar, qayerga borish, muddat, qonuniy asos va manbalar.
import { BookOpenText, CalendarClock, ExternalLink, FileText, Landmark, RotateCcw, Scale, Send, ShieldCheck, TriangleAlert } from 'lucide-react';
import { requestLogin, useAccount } from '../account';
import { loadGuide } from '../agent/guide';
import { t } from '../i18n';
import { GUIDE_LABELS } from '../domain/guide';
import { useStore, type Workspace } from '../store';

// Bo'lim yorlig'i. Belgi tepaga tekislanadi: uzun (ruscha) yorliq ikki qatorga tushsa ham belgi birinchi qator yonida qoladi
const LABEL = 'flex items-start gap-2 text-sm font-semibold uppercase tracking-wider';
const LABEL_ICON = 'mt-0.5 size-4 shrink-0';
// Qadam: raqam sarlavha bilan bir qatorda, izoh ostida butun kenglikda (raqam yonida tor ustun bo'lsa, 375px ekranda matn 2–3 so'zdan sinardi)
const STEP = 'py-4 first:pt-0 last:pb-0';
const STEP_NUM = 'grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold tabular-nums';

export function GuideView({ ws }: { ws: Workspace }) {
  const [, dispatch] = useStore();
  const account = useAccount();
  const g = ws.guide;
  if (!g) return null;
  const L = GUIDE_LABELS[g.lang];

  if (g.status === 'loading')
    return (
      <div aria-live="polite" aria-busy>
        <p className="text-xl leading-snug font-bold">{L.loading}…</p>
        <p className="mt-1 leading-snug text-muted">{L.loadingHint}</p>
        {/* Kutish chizmasi tayyor qadamlar bilan bir xil shaklda: javob kelganda sahifa sakramaydi */}
        <ol className="mt-5 divide-y divide-sand" aria-hidden>
          {[78, 92, 64, 85].map((w, i) => (
            <li key={i} className={`${STEP} animate-pulse`} style={{ animationDelay: `${i * 160}ms` }}>
              <span className="flex items-center gap-2.5">
                <span className={`${STEP_NUM} bg-mint`}>{i + 1}</span>
                <span className="h-4 rounded-full bg-sand" style={{ width: `${w - 30}%` }} />
              </span>
              <span className="mt-3 grid gap-2">
                <span className="h-3 rounded-full bg-sand" style={{ width: `${w}%` }} />
                <span className="h-3 rounded-full bg-sand" style={{ width: `${w - 22}%` }} />
              </span>
            </li>
          ))}
        </ol>
      </div>
    );

  if (g.status === 'error' || !g.data) {
    // Chegara tugagan bo'lsa, umumiy «tayyorlab bo'lmadi» o'rniga sababi aytiladi. Kunlik chegarada bugun qayta urinish foydasiz —
    // tugma ko'rsatilmaydi; «kirmaganlar» chegarasida Telegram orqali kirish yordam beradi
    const why = g.message || (g.limit === 'rate' ? t("Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring.") : L.failed);
    return (
      <div className="grid gap-4">
        <p role="alert" className="flex items-start gap-2 text-lg leading-snug font-semibold text-coral">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> {why}
        </p>
        {g.limit === 'address' && !account && (
          <button type="button" onClick={() => requestLogin()} className="on-deep inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 font-bold">
            <Send className="size-5 shrink-0" aria-hidden /> {t('Telegram orqali kirish')}
          </button>
        )}
        {g.limit !== 'daily' && (
          <button type="button" onClick={() => loadGuide(dispatch, g.question, g.lang)} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 font-bold ${g.limit === 'address' && !account ? 'glass' : 'on-deep bg-deep'}`}>
            <RotateCcw className="size-5 shrink-0" aria-hidden /> {L.retry}
          </button>
        )}
      </div>
    );
  }

  const d = g.data;
  const official = d.sources.length > 0;
  // Qonun matniga havolalar: qidiruv manbalarida allaqachon bor manzil takrorlanmaydi
  const acts = (d.acts ?? []).filter((x) => !d.sources.some((s) => s.url === x.url));
  return (
    // grid-cols-1 (minmax(0,1fr)): uzun so'z yoki havola ustunni oynadan kengaytirib yubormaydi
    <div className="grid grid-cols-1 gap-6 text-left">
      <p className="leading-relaxed wrap-anywhere md:text-lg">{d.summary}</p>

      <section>
        <h3 className={`${LABEL} mb-3 text-leaf`}>{L.steps}</h3>
        <ol className="divide-y divide-sand">
          {d.steps.map((s, i) => (
            <li key={i} className={STEP}>
              <div className="flex items-start gap-2.5">
                <span className={`${STEP_NUM} on-deep bg-deep`}>{i + 1}</span>
                <p className="min-w-0 flex-1 pt-0.5 text-[1.06rem] leading-snug font-bold wrap-anywhere">{s.title}</p>
              </div>
              {s.detail && <p className="mt-2 text-[0.94rem] leading-[1.55] text-ink/85 wrap-anywhere">{s.detail}</p>}
            </li>
          ))}
        </ol>
      </section>

      {d.documents.length > 0 && (
        <section>
          <h3 className={`${LABEL} mb-2.5 text-leaf`}>
            <FileText className={LABEL_ICON} aria-hidden /> {L.documents}
          </h3>
          <Bullets items={d.documents} />
        </section>
      )}

      {(d.where || d.deadline) && (
        <section className="grid gap-2.5 sm:grid-cols-2">
          {d.where && (
            <div className="min-w-0 rounded-2xl bg-mint/60 p-4">
              <p className={`${LABEL} text-leaf`}>
                <Landmark className={LABEL_ICON} aria-hidden /> {L.where}
              </p>
              <p className="mt-1.5 leading-snug font-semibold wrap-anywhere">{d.where}</p>
            </div>
          )}
          {d.deadline && (
            <div className="min-w-0 rounded-2xl bg-gold-soft p-4">
              <p className={LABEL}>
                <CalendarClock className={LABEL_ICON} aria-hidden /> {L.deadline}
              </p>
              <p className="mt-1.5 leading-snug font-semibold wrap-anywhere">{d.deadline}</p>
            </div>
          )}
        </section>
      )}

      {d.basis.length > 0 && (
        <section>
          <h3 className={`${LABEL} mb-2.5 text-leaf`}>
            <Scale className={LABEL_ICON} aria-hidden /> {L.basis}
          </h3>
          <Bullets items={d.basis} className="text-[0.97rem]" />
        </section>
      )}

      {d.conclusion && (
        <p className="on-deep rounded-2xl bg-deep p-4 text-lg leading-snug font-semibold wrap-anywhere">
          {L.conclusion}: {d.conclusion}
        </p>
      )}

      <section className="rounded-2xl border border-sand p-4">
        {official && (
          <>
            <p className="flex items-start gap-2 leading-snug font-semibold text-leaf">
              <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden /> {L.checked}
            </p>
            <SourceLinks items={d.sources} />
          </>
        )}
        {acts.length > 0 && (
          <>
            <p className={`flex items-start gap-2 leading-snug font-semibold ${official ? 'mt-3 border-t border-sand pt-3' : ''}`}>
              <BookOpenText className="mt-0.5 size-5 shrink-0 text-leaf" aria-hidden /> {L.acts}
            </p>
            <SourceLinks items={acts} />
          </>
        )}
        <p className={`${official || acts.length ? 'mt-2 border-t border-sand pt-3 ' : ''}text-sm leading-snug text-muted`}>{L.notice}</p>
      </section>
    </div>
  );
}

function Bullets({ items, className = '' }: { items: string[]; className?: string }) {
  return (
    <ul className={`grid gap-2 ${className}`}>
      {items.map((x) => (
        <li key={x} className="flex gap-2.5 leading-snug wrap-anywhere">
          <span className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden />
          <span className="min-w-0">{x}</span>
        </li>
      ))}
    </ul>
  );
}

function SourceLinks({ items }: { items: { title: string; url: string }[] }) {
  return (
    <ul className="mt-1 grid">
      {items.map((s) => (
        <li key={s.url} className="min-w-0">
          {/* Butun qator bosiladi (kamida 44px): faqat matnning o'zi emas. Nom bir necha qatorga tushsa, belgi birinchi qator yonida qoladi */}
          <a href={s.url} target="_blank" rel="noreferrer" className="group flex min-h-11 items-center py-1.5 font-semibold">
            <span className="flex min-w-0 items-start gap-2">
              {/* mx-0.5: belgi yuqoridagi yorliq belgisi (size-5) bilan bir ustunda, matnlar bir chiziqda boshlanadi */}
              <ExternalLink className="mx-0.5 mt-[0.2em] size-4 shrink-0 text-leaf" aria-hidden />
              <span className="min-w-0 leading-snug underline decoration-leaf/40 underline-offset-4 wrap-anywhere group-hover:decoration-leaf">{s.title}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
