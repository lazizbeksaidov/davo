import { BOT_USERNAME } from '../account';
import { LAW_AREAS, lawyerAreaOf, type LawyerCard } from '../domain/lawyers';
import { getLang, useLang } from '../lang';
import { t } from '../i18n';
import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Landmark, LoaderCircle, MessageCircle, Scale, Send, ShieldCheck } from 'lucide-react';
import { SERVICES } from '../domain/services';
import type { Workspace } from '../store';
import { api, track } from '../analytics';
import { copyText } from '../clipboard';
import { useRegion } from '../region';
import { initialsOf, regionFirst } from './cabinet/logic';
import { CABINET_TEXT } from './cabinet/text';
import { RegionLine } from './RegionPicker';
import { useDirectChat } from './chat/DirectChat';

export function ServiceView({ ws }: { ws: Workspace }) {
  const s = SERVICES[ws.id];
  if (!s) return null;
  return (
    <div className="grid gap-5">
      <div className="flex items-start gap-4 rounded-3xl bg-mint p-5">
        <Landmark className="mt-1 h-8 w-8 shrink-0 text-ink" />
        <div>
          <p className="text-base text-muted">{t(s.org)}</p>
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
      {/* Telefonda yozuv ikki qatorga tushadi: o'rtada, zich qatorlar bilan, belgi siqilmaydi. Matn va chetlar telefonda biroz kichik —
          eng uzun manzil (ecosys.mehnat.uz) 320px ekranda ham bo'linmasdan sig'adi; keng ekranda avvalgi o'lcham */}
      <a href={s.url} onClick={() => track('service_open', s.id + '_link')} target="_blank" rel="noreferrer" className="on-deep inline-flex items-center justify-center gap-2 rounded-2xl bg-deep px-3 py-4 text-center text-lg leading-tight font-bold wrap-anywhere transition hover:bg-deep-2 sm:px-6 sm:py-5 sm:text-xl">
        {s.url.replace(/^https:\/\//, '').replace(/\/$/, '')} — {t('saytni ochish')} <ExternalLink className="h-5 w-5 shrink-0" aria-hidden />
      </a>
      <p className="text-center text-sm text-muted">{t('Rasmiy davlat sayti yangi oynada ochiladi.')}</p>
    </div>
  );
}

export function LawyerView({ ws }: { ws: Workspace }) {
  const [copied, setCopied] = useState(false);
  // Advokatga yozish — Davo ichidagi yozishma (Telegram shaxsiy chatiga chiqilmaydi); suhbatdan AI xulosa advokatga birga boradi
  const direct = useDirectChat(useLang());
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
  // Yordamchi aytgan soha ro'yxatdagi yo'nalishga to'g'ri kelsa — faqat o'sha yo'nalish; aks holda ("boshqa") barcha advokatlar.
  // Hudud tanlangan bo'lsa shu hududdagilar oldinda (har qismda server tartibi saqlanadi), keyin qolganlari
  const region = useRegion();
  const want = lawyerAreaOf(ws.id);
  const matched = regionFirst(want ? lawyers.filter((l) => l.area === want) : lawyers, region).slice(0, 4);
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
          // To'q yashil blok ustida odatiy (to'q) fokus halqasi ko'rinmaydi — shu tugmada halqa matn rangida (oq)
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 font-semibold focus-visible:!outline-current"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? t('Nusxalandi') : t('Nusxalash')}
        </button>
      </div>
      {/* Hudud shu yerda ham tanlanadi yoki o'zgartiriladi. Kirilgan bo'lsa u hisobga yoziladi: pastdagi «so'rov qoldirish» botni ochadi, bot esa hisobdagi hududni oladi */}
      <RegionLine />
      {matched.length > 0 ? (
        <div className="grid gap-2.5">
          <p className="text-sm font-semibold tracking-wider text-leaf uppercase">{want ? t('Shu yo‘nalishdagi advokatlar') : t("Ro'yxatdagi advokatlar")}</p>
          {matched.map((l) => (
            // Kartochka Advokatlar ro'yxatidagi bilan bir xil tuzilishda: bitta advokat ikki joyda ikki xil ko'rinmaydi
            <button
              type="button"
              key={l.username}
              disabled={direct.busy !== null}
              aria-busy={direct.busy === l.username}
              onClick={() => {
                track('lawyer_request', ws.id);
                direct.start(l.username);
              }}
              className="card block w-full p-3.5 text-left disabled:opacity-70"
            >
              <span className="flex items-center gap-3">
                <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-mint text-[0.95rem] leading-none font-bold tracking-tight text-leaf">
                  {initialsOf(l.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 leading-tight font-bold break-words">{l.name}</span>
                  <span className="block text-[0.9rem] leading-snug text-muted">
                    {LAW_AREAS[l.area]?.[getLang()] ?? l.area} · {t(l.region)}
                  </span>
                </span>
                {direct.busy === l.username ? <LoaderCircle className="size-5 shrink-0 text-leaf motion-safe:animate-spin" aria-hidden /> : <MessageCircle className="size-5 shrink-0 text-leaf" aria-hidden />}
              </span>
              {/* Reyestr belgisi kartochkaning to'liq enida, bitta sokin qator (ro'yxat sahifasidagi kabi): ism yonidagi tor ustunda
                  u uch qatorga bo'linib, kartochka cho'zilib ketardi. Belgi faqat aniq `true` bo'lsa chiqadi */}
              {l.verified === true && (
                <span className="mt-2.5 flex items-start gap-1.5 border-t border-sand/70 pt-2.5 text-[0.88rem] leading-snug font-semibold text-balance text-leaf">
                  <ShieldCheck className="mt-[0.12em] size-4 shrink-0" aria-hidden /> {CABINET_TEXT[getLang()].mark}
                </span>
              )}
            </button>
          ))}
          {direct.node}
          <p className="text-sm leading-snug text-muted">{t("Advokatni tanlang — Davo ichida yozishasiz, ish xulosasi unga avtomatik boradi. Davo advokatlar uchun kafolat bermaydi.")}</p>
          <p className="text-sm leading-snug text-muted">{CABINET_TEXT[getLang()].need.verify}</p>
        </div>
      ) : (
        <a href={`https://t.me/${BOT_USERNAME}?start=need${want ? `_${want}` : ''}`} target="_blank" rel="noreferrer" className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-center text-lg leading-tight font-bold">
          <Send className="size-5 shrink-0" aria-hidden /> {t("Advokat kerak — so'rov qoldirish")}
        </a>
      )}
      {/* Belgi matn oxirida, oxirgi so'zga bog'langan (uzilmaydigan bo'shliq) va matn bilan birga oqadi: ruscha yozuv telefonda
          to'rt qator o'rniga ikki qatorga sig'adi; yozuv o'rtada, zich qatorlar bilan */}
      <a href={SERVICES.huquqiy_portal.url} target="_blank" rel="noreferrer" className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-ink px-4 py-3 text-center text-lg leading-tight font-bold">
        <span>
          {t('Bepul davlat huquqiy yordami')}
          {'\u00a0'}
          <ExternalLink className="inline-block h-5 w-5 align-[-0.18em]" aria-hidden />
        </span>
      </a>
    </div>
  );
}
