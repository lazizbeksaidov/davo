import { t } from '../i18n';
import { useRef, useState } from 'react';
import { ArrowDown, ChevronDown, Download, MapPin, Mic, Printer, Send } from 'lucide-react';
import { DOCUMENTS, docDate, docFileName, renderDocHtml } from '../domain/documents';
import { BOT_USERNAME, requestLogin, useAccount } from '../account';
import type { Workspace } from '../store';
import { Field } from './Field';
import { api, track } from '../analytics';

const BLANK = '________';

/** "____" bo'shliqlarni ajratib ko'rsatish */
function Txt({ s }: { s: string }) {
  const parts = s.split(BLANK);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <span className="blank">{BLANK}</span>}
        </span>
      ))}
    </>
  );
}

export function DocumentView({ ws, onChange, onAsk, onVoice }: { ws: Workspace; onChange(k: string, v: string | undefined): void; onAsk(t: string): void; onVoice?(): void }) {
  const doc = DOCUMENTS[ws.id];
  const [open, setOpen] = useState(true);
  const fillRef = useRef<HTMLDivElement>(null);
  const account = useAccount();
  const [tgState, setTgState] = useState<'idle' | 'sending' | 'sent' | 'need_start' | 'error'>('idle');
  if (!doc) return null;
  const body = doc.render(ws.values);
  const missing = doc.fields.filter((f) => !f.optional && (ws.values[f.key] === undefined || ws.values[f.key] === ''));

  const download = () => {
    track('doc_download', ws.id);
    const blob = new Blob(['\ufeff', renderDocHtml(body)], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = docFileName(doc);
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const sendToTelegram = async () => {
    if (!account) return requestLogin(t("Arizani Telegram'ingizga yuborish uchun bir marta kiring."));
    setTgState('sending');
    try {
      const res = await api('/api/send-doc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: account.session, id: ws.id, values: ws.values }) });
      if (res.status === 401) return requestLogin(t('Sessiya eskirgan. Qaytadan kiring.')), setTgState('idle');
      setTgState(res.ok ? 'sent' : res.status === 409 ? 'need_start' : 'error');
    } catch {
      setTgState('error');
    }
  };

  return (
    <div className="grid gap-5">
      {/* Avval qog'oz ko'rinishi; to'ldirish — pastda */}
      <div className="flex items-center gap-3 rounded-2xl bg-sand/50 px-4 py-3 print:hidden">
        <p className="flex-1 text-base leading-snug font-semibold">{missing.length ? t(`Yana ${missing.length} ta ma'lumot kerak`) : t("Barcha ma'lumotlar to'ldirildi")}</p>
        {missing.length > 0 && (
          <button type="button" onClick={() => fillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="on-deep inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-deep px-4 text-[0.95rem] font-bold">
            {t("To'ldirish")} <ArrowDown className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      <article className="print-area paper mx-auto w-full max-w-[720px] rounded-2xl px-5 py-8 shadow-[0_16px_44px_-24px_rgba(0,0,0,0.5)] sm:px-8 md:px-12 md:py-10">
        <div className="ml-auto w-full max-w-[300px] text-right text-[14px] leading-6">
          {body.header.filter(Boolean).map((h, i) => (
            <div key={i}>
              <Txt s={h} />
            </div>
          ))}
        </div>
        {missing.length > 0 && <p className="mt-4 text-center text-[13px] font-bold uppercase tracking-[0.3em] text-[#b23c27] print:hidden">{t("Qoralama — to'ldirilmagan")}</p>}
        <h3 className="mt-8 text-center font-bold tracking-wide">{body.title}</h3>
        {body.subtitle && <p className="text-center">{body.subtitle}</p>}
        <div className="mt-5 space-y-3 text-left sm:text-justify">
          {body.paragraphs.map((p) => (
            <p key={p} className="indent-8">
              <Txt s={p} />
            </p>
          ))}
          <p className="indent-8">
            Yuqoridagilarga asosan, <b>SO'RAYMAN:</b>
          </p>
          {body.requests.map((r, i) => (
            <p key={r} className="indent-8">
              {i + 1}. <Txt s={r} />
            </p>
          ))}
          <p className="pt-2 font-bold">Ilovalar:</p>
          <ol className="list-decimal pl-8">
            {body.attachments.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ol>
          <p className="flex justify-between pt-6">
            <span>Sana: {docDate()}</span>
            <span>Imzo: ____________</span>
          </p>
        </div>
      </article>

      {body.assumes?.length ? (
        <div className="rounded-3xl border-2 border-gold bg-gold-soft/50 p-4 text-base">
          <p className="font-bold">{t("Arizada sizning nomingizdan shular yozilgan. To'g'riligini tekshiring:")}</p>
          <ul className="mt-1.5 list-disc pl-5">
            {body.assumes.map((a) => (
              <li key={a}>{t(a)}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-muted">{t("Biror gap sizga to'g'ri kelmasa, uni Word faylda tuzating yoki advokatga murojaat qiling.")}</p>
        </div>
      ) : null}

      <div ref={fillRef} className="scroll-mt-4 rounded-3xl bg-sand/50 p-4 print:hidden">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-11 flex-1 items-center justify-between gap-2 text-left text-lg font-bold">
            {missing.length ? t("Ma'lumotlarni to'ldiring") : t("Ma'lumotlar to'ldirildi")}
            <ChevronDown className={`h-5 w-5 shrink-0 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        </div>
        {onVoice && (
          <button type="button" onClick={onVoice} className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-leaf/40 bg-paper px-4 text-[1.02rem] font-bold transition hover:border-leaf">
            <Mic className="h-5 w-5 text-leaf" aria-hidden /> {t("Ovoz bilan to'ldirish")}
          </button>
        )}
        {open && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {doc.fields.map((f) => (
              <Field key={f.key} f={f} value={ws.values[f.key]} filling={ws.filling === f.key} onChange={(v) => onChange(f.key, v)} />
            ))}
          </div>
        )}
      </div>

      {/* Amallar: asosiy tugma butun kenglikda, qolganlari ikki ustunda — tor ekranda ham siqilmaydi */}
      <div className="grid gap-2.5 print:hidden">
        <button type="button" onClick={download} className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold">
          <Download className="h-5 w-5 shrink-0" aria-hidden /> {t('Word yuklab olish')}
        </button>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              track('doc_print', ws.id);
              window.print();
            }}
            className="glass inline-flex min-h-[4.25rem] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center text-[0.95rem] leading-tight font-bold"
          >
            <Printer className="h-5 w-5 shrink-0" aria-hidden /> {t('PDF / chop etish')}
          </button>
          <button type="button" onClick={sendToTelegram} disabled={tgState === 'sending'} className="glass inline-flex min-h-[4.25rem] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-center text-[0.95rem] leading-tight font-bold disabled:opacity-60">
            <Send className="h-5 w-5 shrink-0 text-[#229ED9]" aria-hidden /> {tgState === 'sending' ? t('Yuborilmoqda…') : tgState === 'sent' ? t('Yuborildi ✓') : t("Telegram'ga yuborish")}
          </button>
        </div>
        <button type="button" onClick={() => onAsk(t('Bu arizani qayerga topshiraman?'))} className="glass inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 font-bold">
          <MapPin className="h-5 w-5 shrink-0" aria-hidden /> {t('Qayerga topshiraman?')}
        </button>
      </div>
      {tgState === 'need_start' && (
        <p className="rounded-2xl bg-gold-soft px-4 py-3 text-lg">
          {t('Bot sizga yoza olishi uchun avval uni ishga tushiring:')}{' '}
          <a className="font-bold underline" href={`https://t.me/${BOT_USERNAME}?start=doc`} target="_blank" rel="noreferrer">
            @{BOT_USERNAME} → Start
          </a>
          {t(', keyin tugmani qayta bosing.')}
        </p>
      )}
      {tgState === 'error' && <p className="rounded-2xl bg-coral/10 px-4 py-3 text-coral">{t("Yuborib bo'lmadi. Hozircha Word faylni yuklab oling.")}</p>}
    </div>
  );
}
