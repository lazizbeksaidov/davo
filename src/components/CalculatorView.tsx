import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { AnimatePresence, animate, motion } from 'motion/react';
import { BookOpen, FileText, Info } from 'lucide-react';
import { CALCULATORS } from '../domain/calculators';
import type { CalcResult } from '../domain/calculators/types';
import { DOCUMENTS } from '../domain/documents';
import type { Workspace } from '../store';
import { Field } from './Field';

export function CalculatorView({ ws, onChange, onAsk }: { ws: Workspace; onChange(k: string, v: string | undefined): void; onAsk(text: string): void }) {
  const calc = CALCULATORS[ws.id];
  if (!calc) return null;
  const r = calc.compute(ws.values);
  const result = 'missing' in r ? null : (r as CalcResult);
  const fields = calc.fields.filter((f) => !f.showIf || f.showIf(ws.values));

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.key} f={f} value={ws.values[f.key]} filling={ws.filling === f.key} onChange={(v) => onChange(f.key, v)} />
        ))}
      </div>

      <AnimatePresence mode="wait">
        {result ? (
          <motion.div key={result.headline} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} className="glass-dark overflow-hidden rounded-3xl text-white">
            <div className="p-5 md:p-7">
              <p className="text-base text-white/75">{t(result.headlineLabel)}</p>
              <p className="mt-1 font-display text-[2.1rem] font-bold leading-tight tracking-tight text-shine sm:text-5xl md:text-6xl"><CountUp text={t(result.headline)} /></p>
              <dl className="mt-5 grid gap-2 sm:grid-cols-2">
                {result.lines.map((l) => (
                  <div key={l.label} className="rounded-2xl bg-white/8 px-4 py-2.5">
                    <dt className="text-sm text-white/65">{t(l.label)}</dt>
                    <dd className="text-lg font-semibold">{t(l.value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {result.nextDocument && DOCUMENTS[result.nextDocument] && (
              <button type="button" onClick={() => onAsk('Ha, ariza tayyorlab bering')} className="flex w-full items-center justify-center gap-2 bg-gold px-6 py-4 text-lg font-bold text-[#0b3d2e] transition hover:brightness-105">
                <FileText className="h-5 w-5" /> {t('Arizani tayyorlash')}
              </button>
            )}
          </motion.div>
        ) : (
          <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-3xl border-2 border-dashed border-sand p-6 text-center text-lg text-muted">
            {t("Maydonlarni to'ldiring yoki Davoga ayting — natija shu yerda chiqadi.")}
          </motion.div>
        )}
      </AnimatePresence>

      {result && (
        <div className="grid gap-3">
          {result.notes?.map((n) => (
            <p key={n} className="flex gap-2 text-base text-ink/80">
              <Info className="mt-1 h-4 w-4 shrink-0 text-leaf" /> {t(n)}
            </p>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            {result.sources.map((s) => (
              <a key={s.title} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-mint px-3 py-1.5 text-sm font-medium text-ink hover:bg-mint/70">
                <BookOpen className="h-4 w-4" /> {t(s.title)}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "1 666 667 so'm" kabi natijani 0 dan sanab chiqaradi */
function CountUp({ text }: { text: string }) {
  const target = Number(text.replace(/\D/g, ''));
  const suffix = text.replace(/[\d\s]/g, '').trim();
  const [n, setN] = useState(0);
  useEffect(() => {
    const c = animate(0, target, { duration: 0.9, ease: 'easeOut', onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [target]);
  if (!target) return <>{text}</>;
  return (
    <>
      {n.toLocaleString('ru-RU').replace(/,/g, ' ')} <span className="text-[0.55em] font-semibold tracking-normal">{suffix}</span>
    </>
  );
}
