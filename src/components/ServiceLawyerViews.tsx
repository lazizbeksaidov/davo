import { BOT_USERNAME } from '../account';
import { LAW_AREAS, lawyerAreaOf, type LawyerCard } from '../domain/lawyers';
import { getLang } from '../lang';
import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Landmark, Scale, Send } from 'lucide-react';
import { SERVICES } from '../domain/services';
import type { Workspace } from '../store';
import { api, track } from '../analytics';
import { copyText } from '../clipboard';
import { CABINET_TEXT } from './cabinet/text';
import { RegistryMark } from './cabinet/Verification';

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
  // Muammo sohasiga mos tasdiqlangan advokatlar (ro'yxat bo'sh bo'lsa — so'rov qoldirish tugmasi)
  const [lawyers, setLawyers] = useState<LawyerCard[]>([]);
  useEffect(() => {
    let alive = true;
    api('/api/lawyers')
      .then((r) => (r.ok ? r.json() : { lawyers: [] }))
      .then((j: { lawyers?: LawyerCard[] }) => alive && setLawyers(j.lawyers ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  // Yordamchi aytgan soha ro'yxatdagi yo'nalishga to'g'ri kelsa — faqat o'sha yo'nalish; aks holda ("boshqa") barcha advokatlar
  const want = lawyerAreaOf(ws.id);
  const matched = (want ? lawyers.filter((l) => l.area === want) : lawyers).slice(0, 4);
  return (
    <div className="grid gap-5">
      <div className="rounded-3xl bg-deep p-6 text-white">
        <p className="flex items-center gap-2 text-white/75">
          <Scale className="h-5 w-5 shrink-0" /> {t('Advokat uchun ish xulosasi')}
          {want ? ` · ${LAW_AREAS[want][getLang()]}` : ''}
        </p>
        <p className="mt-3 whitespace-pre-line text-lg leading-relaxed">{summary}</p>
        <button
          type="button"
          onClick={() => copyText(summary).then(setCopied)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 font-semibold"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? t('Nusxalandi') : t('Nusxalash')}
        </button>
      </div>
      {matched.length > 0 ? (
        <div className="grid gap-2.5">
          <p className="text-sm font-semibold tracking-wider text-leaf uppercase">{want ? t('Shu yo‘nalishdagi advokatlar') : t("Ro'yxatdagi advokatlar")}</p>
          {matched.map((l) => (
            <a key={l.username} href={`https://t.me/${l.username}`} target="_blank" rel="noreferrer" onClick={() => track('lawyer_request', ws.id)} className="card flex items-center gap-3 p-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-mint font-bold text-leaf">{l.name.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 leading-tight font-bold break-words">{l.name}</span>
                <span className="block text-[0.9rem] text-muted">
                  {LAW_AREAS[l.area]?.[getLang()] ?? l.area} · {t(l.region)}
                </span>
                {/* Belgi faqat aniq `true` bo'lsa: ro'yxat sahifasidagi bilan bir xil yozuv */}
                {l.verified === true && <RegistryMark label={CABINET_TEXT[getLang()].mark} className="mt-1 bg-mint text-leaf" />}
              </span>
              <Send className="size-5 shrink-0 text-leaf" aria-hidden />
            </a>
          ))}
          <p className="text-sm leading-snug text-muted">{t("Xulosani nusxalab, advokatga Telegram orqali yuboring. Davo advokatlar uchun kafolat bermaydi.")}</p>
          <p className="text-sm leading-snug text-muted">{CABINET_TEXT[getLang()].need.verify}</p>
        </div>
      ) : (
        <a href={`https://t.me/${BOT_USERNAME}?start=need${want ? `_${want}` : ''}`} target="_blank" rel="noreferrer" className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-center text-lg leading-tight font-bold">
          <Send className="size-5 shrink-0" aria-hidden /> {t("Advokat kerak — so'rov qoldirish")}
        </a>
      )}
      <a href={SERVICES.huquqiy_portal.url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-ink px-6 py-4 text-lg font-bold">
        {t('Bepul davlat huquqiy yordami')} <ExternalLink className="h-5 w-5" />
      </a>
    </div>
  );
}
