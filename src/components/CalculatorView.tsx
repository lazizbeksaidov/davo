import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { AnimatePresence, animate, motion } from 'motion/react';
import { BookOpen, FileText, Info, Lock, Zap } from 'lucide-react';
import { BOT_USERNAME, useAccount } from '../account';
import { useLang } from '../lang';
import { CALCULATORS } from '../domain/calculators';
import type { CalcResult } from '../domain/calculators/types';
import { DOCUMENTS } from '../domain/documents';
import type { Workspace } from '../store';
import { Field } from './Field';

export function CalculatorView({ ws, onChange, onAsk }: { ws: Workspace; onChange(k: string, v: string | undefined): void; onAsk(text: string): void }) {
  const calc = CALCULATORS[ws.id];
  const account = useAccount();
  // Ruscha tilda manba ruscha matnga ochiladi (lex.uz'da u alohida hujjat raqamida)
  const lang = useLang();
  if (!calc) return null;
  // Ta'til kalkulyatori — pullik tarifda (server ham natija bermaydi)
  if (ws.id === 'tatil' && !account?.pro && !account?.admin)
    return (
      <div className="grid place-items-center gap-3 py-6 text-center">
        <span className="on-gold grid size-16 place-items-center rounded-2xl bg-gold">
          <Lock className="size-8" aria-hidden />
        </span>
        <p className="text-xl font-bold">{t('Bu kalkulyator Davo PRO tarifida')}</p>
        <p className="max-w-xs leading-snug text-muted">{t("Ta'til puli, bo'shaganda kompensatsiya va necha kun ta'til tegishli ekanini amaldagi Mehnat kodeksi bo'yicha hisoblaydi.")}</p>
        {/* Profildagi va hujjat tahlilidagi obuna tugmasi bilan bir xil tuzilish: belgi matn bilan bir qatorda oqadi, yozuv o'rtada,
            narx bo'linmaydi (ilgari telefonda yozuv ikki qatorga siqilib, tugmaning tepa va pastki chetiga tegib turardi) */}
        <a href={`https://t.me/${BOT_USERNAME}?start=sub`} target="_blank" rel="noreferrer" className="on-deep flex min-h-14 w-full items-center justify-center rounded-2xl bg-deep px-3 py-2 text-center text-lg leading-tight font-bold">
          <span>
            <Zap size={20} className="mr-2 inline-block align-[-0.18em]" aria-hidden />
            {t('Obunani yoqish')} · <span className="whitespace-nowrap">29 000 {t("so'm")}</span>
          </span>
        </a>
        <p className="text-sm text-muted">{t("3 ta do'stni taklif qilsangiz — 50% chegirma. Botda: /taklif")}</p>
      </div>
    );
  const r = calc.compute(ws.values);
  const result = 'missing' in r ? null : (r as CalcResult);
  const fields = calc.fields.filter((f) => !f.showIf || f.showIf(ws.values));
  const headline = result ? t(result.headline) : '';
  // Natija raqami bir qatorda tursin: shrift o'lchami matn eniga qarab karta kengligidan (cqw) olinadi.
  // Aks holda 360px ekranda "2 000 000 so'm" dayoq "so'm" keyingi qatorga tushardi, 10 xonali son esa kartadan chiqib kesilardi.
  // Taxminiy en: raqam ≈ 0,64em, qolgan belgilar (bo'shliq, kichik "so'm") ≈ 0,33em — sarlavha shriftida o'lchangan, ~7% zaxira bilan.
  // cqw'ni tushunmaydigan eski brauzer bu qiymatni tashlab yuboradi va sinfdagi o'lcham qoladi
  const digits = headline.replace(/\D/g, '').length;
  const headlineEm = Math.max(digits * 0.64 + (headline.length - digits) * 0.33, 1);
  const headlineSize = `clamp(1.25rem, ${(100 / headlineEm).toFixed(1)}cqw, var(--hl-max))`;

  return (
    // grid-cols-1 (minmax(0,1fr)): uzun yorliq yoki manba nomi ustunni oynadan kengaytirib yubormaydi (hujjat oynasidagi kabi)
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.key} f={f} value={ws.values[f.key]} filling={ws.filling === f.key} onChange={(v) => onChange(f.key, v)} />
        ))}
      </div>

      <AnimatePresence mode="wait">
        {result ? (
          <motion.div key={result.headline} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} className="glass-dark overflow-hidden rounded-3xl text-white">
            <div className="@container p-5 md:p-7">
              <p className="text-base text-white/75">{t(result.headlineLabel)}</p>
              <p className="mt-1 font-display text-[2.1rem] font-bold leading-tight tracking-tight text-shine [--hl-max:2.1rem] sm:text-5xl sm:[--hl-max:3rem] md:text-6xl md:[--hl-max:3.75rem]" style={{ fontSize: headlineSize }}>
                <CountUp text={headline} />
              </p>
              <dl className="mt-5 grid gap-2 sm:grid-cols-2">
                {result.lines.map((l) => (
                  <div key={l.label} className="min-w-0 rounded-2xl bg-white/8 px-4 py-2.5">
                    {/* 80%: tungi rejimdagi ochroq yashil fonda ham AA kontrast (65% yetmasdi) */}
                    <dt className="text-sm text-white/80">{t(l.label)}</dt>
                    <dd className="text-lg font-semibold wrap-anywhere">{t(l.value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {result.nextDocument && DOCUMENTS[result.nextDocument] && (
              // Ruscha yozuv telefonda ikki qatorga tushadi: o'rtada, zich qatorlar bilan; min-h — bir qatorli tugma balandligi avvalgidek qoladi
              <button type="button" onClick={() => onAsk(t('Ha, ariza tayyorlab bering'))} className="on-gold flex min-h-[3.75rem] w-full items-center justify-center gap-2 bg-gold px-6 py-4 text-center text-lg leading-tight font-bold transition hover:brightness-105">
                <FileText className="h-5 w-5 shrink-0" aria-hidden /> {t('Arizani tayyorlash')}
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
              // Manba nomlari uzun, telefonda 2–4 qatorga tushadi: to'liq yumaloq "tabletka"da matn burchakdan chiqib ketardi, shuning uchun burchagi yumshoq blok
              <a key={s.title} href={lang === 'ru' && s.ru ? s.ru : s.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-start gap-2 rounded-2xl bg-mint px-3.5 py-2.5 text-sm leading-snug font-medium text-ink hover:bg-mint/70">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden />
                <span className="min-w-0 wrap-anywhere">{t(s.title)}</span>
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
