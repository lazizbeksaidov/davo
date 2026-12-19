// Hujjat tahlili oynasi: yuklash → o'qish → natija. Bepul tarifda bir qismi qulflangan (server shunday qaytaradi).
import { useRef, useState } from 'react';
import { ClipboardPaste, FileSearch, FileUp, Lock, MessageCircleQuestion, RotateCcw, ShieldAlert, TriangleAlert, Zap } from 'lucide-react';
import { BOT_USERNAME } from '../account';
import { analyze } from '../agent/analysis';
import { ANALYSIS_LABELS, lockedCount, type RiskLevel } from '../domain/analysis';
import { t } from '../i18n';
import { getLang } from '../lang';
import { useStore, type Workspace } from '../store';

const TONE: Record<RiskLevel, string> = { high: 'bg-coral/12 text-coral', medium: 'bg-gold-soft text-ink', low: 'bg-mint text-leaf' };
const h3 = 'mb-2 text-sm font-semibold tracking-wider text-leaf uppercase';
/**
 * Xato matni oynaning tepasida chiqadi, odam esa pastdagi «Tahlil qilish» tugmasini bosgan: matn ko'rinadigan joyga suriladi.
 * Funksiya komponentdan tashqarida — har qayta chizishda (matn yozilganda) emas, xato paydo bo'lganda bir marta ishlaydi
 */
const reveal = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
};

function LockedRows({ n }: { n: number }) {
  return (
    <div aria-hidden className="mt-2 grid gap-1.5">
      {Array.from({ length: Math.min(3, n) }, (_, i) => (
        <span key={i} className="h-3 rounded-full bg-sand" style={{ width: `${92 - i * 17}%` }} />
      ))}
    </div>
  );
}

export function AnalysisView({ ws, onAsk }: { ws: Workspace; onAsk(t: string): void }) {
  const [, dispatch] = useStore();
  const a = ws.analysis;
  const status = a?.status ?? 'idle';
  // Tayyor natija o'z mazmuni tilida qoladi; yuklash, kutish va xato ekranlari esa ilovaning hozirgi tilida (til almashgandan keyin ham)
  const lang = status === 'ready' && a?.lang ? a.lang : getLang();
  const L = ANALYSIS_LABELS[lang];
  const input = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');

  if (status === 'loading')
    return (
      <div aria-live="polite" aria-busy>
        <p className="text-xl font-bold">{L.loading}…</p>
        <p className="mt-1 text-muted">{a?.name ? `${a.name} · ` : ''}{L.loadingHint}</p>
        <div className="mt-5 grid gap-3">
          {[84, 62, 90, 71].map((w, i) => (
            <div key={i} className="animate-pulse rounded-2xl bg-sand/60 p-4" style={{ animationDelay: `${i * 150}ms` }}>
              <span className="block h-4 rounded-full bg-sand" style={{ width: `${w}%` }} />
              <span className="mt-2 block h-3 rounded-full bg-sand" style={{ width: `${w - 25}%` }} />
            </div>
          ))}
        </div>
      </div>
    );

  if (status === 'ready' && a?.data) {
    const d = a.data;
    const locked = lockedCount(d);
    return (
      // grid-cols-1 (minmax(0,1fr)): uzun so'z yoki keng qator ustunni oynadan kengaytirib yubormaydi (aks holda har blokning o'ng cheti kesilardi)
      <div className="grid grid-cols-1 gap-5 text-left">
        <div>
          {/* Hujjat turi uzun bo'lsa ikki qatorga tushadi: burchagi yumshoq (to'liq yumaloq emas), belgi siqilmaydi */}
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-2xl bg-mint px-3 py-1 text-sm leading-snug font-bold text-leaf wrap-anywhere">
            <FileSearch className="size-4 shrink-0" aria-hidden /> {d.docType}
          </span>
          <p className="mt-3 text-lg leading-relaxed wrap-anywhere">{d.summary}</p>
        </div>

        {d.facts.length > 0 && (
          <section>
            <h3 className={h3}>{L.facts}</h3>
            <dl className="divide-y divide-sand rounded-2xl border border-sand bg-field px-4">
              {d.facts.map((f) => (
                // Telefonda yorliq qiymat ustida (kalkulyator natijasidagi kabi): yonma-yon turganda uzun yorliq («Ответственность») qiymat ustiga chiqib ketardi
                <div key={f.label} className="py-2.5 sm:flex sm:gap-3">
                  <dt className="text-sm text-muted wrap-anywhere sm:w-2/5 sm:shrink-0 sm:text-base">{f.label}</dt>
                  <dd className="min-w-0 font-semibold wrap-anywhere sm:flex-1">{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section>
          <h3 className={`${h3} flex items-center gap-2`}>
            <ShieldAlert className="size-4" aria-hidden /> {L.risks}
          </h3>
          {d.risks.length === 0 && <p className="text-muted">{L.noRisks}</p>}
          <ul className="grid grid-cols-1 gap-2.5">
            {d.risks.map((r) => (
              <li key={r.title} className="rounded-2xl border border-sand bg-field p-4">
                {/* Daraja belgisi alohida qatorda, sarlavha uning ostida to'liq enida: bir qatorda turganda sarlavha 2–3 so'zdan sinardi,
                    uzun so'zli sarlavha esa butun natijani oynadan keng qilib yuborardi */}
                <div className="flex items-center justify-between gap-2.5">
                  <span className={`rounded-full px-2.5 py-0.5 text-[0.8rem] font-bold ${TONE[r.level]}`}>{L.level[r.level]}</span>
                  {!r.detail && d.locked && <Lock className="size-5 shrink-0 text-muted" aria-label="PRO" />}
                </div>
                <p className="mt-2 leading-snug font-bold wrap-anywhere">{r.title}</p>
                {r.detail ? <p className="mt-2 leading-relaxed text-muted wrap-anywhere">{r.detail}</p> : d.locked ? <LockedRows n={2} /> : null}
              </li>
            ))}
          </ul>
        </section>

        {d.missing.length > 0 && (
          <section>
            <h3 className={h3}>{L.missing}</h3>
            <ul className="grid gap-1.5 pl-1">
              {d.missing.map((x) => (
                <li key={x} className="flex gap-2 leading-snug wrap-anywhere">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </section>
        )}

        {d.advice.length > 0 && (
          <section>
            <h3 className={h3}>{L.advice}</h3>
            <ol className="grid gap-2">
              {d.advice.map((x, i) => (
                <li key={x} className="flex gap-3 rounded-2xl border border-sand bg-field p-3.5 leading-snug wrap-anywhere">
                  <span className="on-deep grid size-7 shrink-0 place-items-center rounded-full bg-deep text-sm font-bold">{i + 1}</span>
                  {x}
                </li>
              ))}
            </ol>
          </section>
        )}

        {locked > 0 && (
          <section className="on-gold rounded-3xl bg-gold p-5">
            <p className="flex items-center gap-2 text-xl leading-tight font-bold">
              <Lock className="size-5 shrink-0" aria-hidden /> {L.lockedTitle}
            </p>
            <p className="mt-1.5 leading-snug">{L.lockedHint(locked)}</p>
            {/* Profildagi obuna tugmasi bilan bir xil tuzilish: belgi matn bilan bir qatorda oqadi, yozuv o'rtada, narx bo'linmaydi —
                tor ekranda «29 000 so'm» butunligicha ikkinchi qatorga o'tadi (ilgari qatorlar chapga yopishib, tugma chetlariga tegib turardi) */}
            <a href={`https://t.me/${BOT_USERNAME}?start=sub`} target="_blank" rel="noreferrer" className="on-deep mt-4 flex min-h-13 w-full items-center justify-center rounded-2xl bg-deep px-3 py-2 text-center text-[1.05rem] leading-tight font-bold">
              <span>
                <Zap size={19} className="mr-2 inline-block align-[-0.18em]" aria-hidden />
                {L.unlock} · <span className="whitespace-nowrap">{t("29 000 so'm")}</span>
              </span>
            </a>
          </section>
        )}

        <div className="grid gap-2.5">
          <button type="button" onClick={() => onAsk(L.ask)} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-center leading-tight font-bold">
            <MessageCircleQuestion className="size-5 shrink-0" aria-hidden /> {L.ask}
          </button>
          <button type="button" onClick={() => dispatch({ t: 'analysis', patch: { status: 'idle', data: undefined, name: undefined, lang: undefined } })} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 text-center leading-tight font-bold">
            <RotateCcw className="size-5 shrink-0" aria-hidden /> {L.another}
          </button>
        </div>
        <p className="text-sm leading-snug text-muted">{L.notice}</p>
      </div>
    );
  }

  // Yuklash holati (boshlang'ich yoki xato)
  return (
    <div className="grid gap-4">
      {status === 'error' && a?.error && (
        <p ref={reveal} role="alert" className="flex items-start gap-2 rounded-2xl bg-coral/10 px-4 py-3 font-semibold text-coral">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> {L.errors[a.error] ?? L.errors.failed}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void analyze(dispatch, f, getLang());
        }}
      />
      <button type="button" onClick={() => input.current?.click()} className="grid place-items-center gap-2 rounded-3xl border-2 border-dashed border-leaf/50 bg-mint/40 px-5 py-9 text-center transition hover:border-leaf">
        <span className="on-deep grid size-16 place-items-center rounded-2xl bg-deep">
          <FileUp className="size-8" aria-hidden />
        </span>
        <span className="text-xl font-bold">{L.choose}</span>
        <span className="max-w-xs leading-snug text-muted">{L.uploadHint}</span>
      </button>

      {pasting ? (
        <div className="grid gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={L.pastePlaceholder} aria-label={L.pastePlaceholder} className="field w-full rounded-2xl p-4 text-base" />
          <button type="button" disabled={text.trim().length < 80} onClick={() => void analyze(dispatch, text, getLang())} className="on-deep inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold disabled:opacity-40">
            <FileSearch className="size-5 shrink-0" aria-hidden /> {L.send}
          </button>
          {/* Tugma nega bosilmayotgani aytiladi (tugma ostida: chiqqanda ham, yo'qolganda ham tugma joyidan siljimaydi) */}
          {text.trim().length > 0 && text.trim().length < 80 && (
            <p role="status" className="text-sm leading-snug text-muted">
              {L.errors.short}
            </p>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => setPasting(true)} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 font-bold">
          <ClipboardPaste className="size-5" aria-hidden /> {L.paste}
        </button>
      )}
      <p className="text-sm leading-snug text-muted">{L.privacy}</p>
    </div>
  );
}
