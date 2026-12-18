import { t } from '../i18n';
import { useState } from 'react';
import { Check, Copy, ExternalLink, Landmark, Scale } from 'lucide-react';
import { SERVICES } from '../domain/services';
import type { Workspace } from '../store';
import { track } from '../analytics';

export function ServiceView({ ws }: { ws: Workspace }) {
  const s = SERVICES[ws.id];
  if (!s) return null;
  return (
    <div className="grid gap-5">
      <div className="flex items-start gap-4 rounded-3xl bg-mint p-5">
        <Landmark className="mt-1 h-8 w-8 shrink-0 text-ink" />
        <div>
          <p className="text-base text-ink/70">{t(s.org)}</p>
          <p className="text-lg">{t(s.when)}</p>
        </div>
      </div>
      <ol className="grid gap-3">
        {s.steps.map((step, i) => (
          <li key={step} className="flex items-center gap-4 rounded-2xl bg-paper p-4 text-lg ring-1 ring-sand">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-deep font-bold text-shine">{i + 1}</span>
            {t(step)}
          </li>
        ))}
      </ol>
      <a href={s.url} onClick={() => track('service_open', s.id + '_link')} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-2xl bg-deep px-6 py-5 text-xl font-bold text-white transition hover:bg-deep-2">
        {s.url.replace(/^https:\/\//, '').replace(/\/$/, '')} — {t('saytni ochish')} <ExternalLink className="h-5 w-5" />
      </a>
      <p className="text-center text-sm text-muted">{t('Rasmiy davlat sayti yangi oynada ochiladi.')}</p>
    </div>
  );
}

export function LawyerView({ ws }: { ws: Workspace }) {
  const [copied, setCopied] = useState(false);
  const summary = ws.summary || '';
  return (
    <div className="grid gap-5">
      <div className="rounded-3xl bg-deep p-6 text-white">
        <p className="flex items-center gap-2 text-white/75">
          <Scale className="h-5 w-5" /> {t('Advokat uchun ish xulosasi')} · {ws.id}
        </p>
        <p className="mt-3 whitespace-pre-line text-lg leading-relaxed">{summary}</p>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(summary).then(() => setCopied(true))}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 font-semibold"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? t('Nusxalandi') : t('Nusxalash')}
        </button>
      </div>
      <div className="rounded-3xl border-2 border-dashed border-gold bg-gold-soft/40 p-5 text-lg">
        {t("Tasdiqlangan advokatlar ro'yxati «Advokat» bo'limida. Mosini topmasangiz, botda so'rov qoldiring — xulosani advokatga yuborishingiz mumkin.")}
      </div>
      <a href={SERVICES.huquqiy_portal.url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-ink px-6 py-4 text-lg font-bold">
        {t('Bepul davlat huquqiy yordami')} <ExternalLink className="h-5 w-5" />
      </a>
    </div>
  );
}
