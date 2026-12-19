import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ChevronDown, Download, MapPin, Mic, Printer, Send } from 'lucide-react';
import { DOCUMENTS, docDate, docFileName, renderDocHtml } from '../domain/documents';
import { withIsoDates } from '../domain/calculators/types';
import type { Lang } from '../domain/lang';
import { BOT_USERNAME, inMiniApp, requestLogin, useAccount } from '../account';
import { getLang } from '../lang';
import type { Workspace } from '../store';
import { Field } from './Field';
import { api, track } from '../analytics';

const BLANK = '________';
/** Yuklab olish boshlangach fayl manzili shuncha vaqtdan keyin bekor qilinadi (darhol emas: iOS Safari saqlashni odam tasdiqlagach boshlaydi) */
const REVOKE_AFTER_MS = 60_000;
/**
 * Yuborish natijasi (yuborildi, botni ishga tushiring, xato) tugmalar ostida chiqadi va pastki yozish paneli ortida qolib ketishi mumkin:
 * xabar paydo bo'lganda ko'rinadigan joyga suriladi. Funksiya komponentdan tashqarida — har qayta chizishda emas, xabar chiqqanda bir marta ishlaydi
 */
const reveal = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
/** Xabar yozish panelidan balandroqda to'xtashi uchun pastdan qoldiriladigan joy (scrollIntoView shuni hisobga oladi) */
const NOTE = 'scroll-mb-44 rounded-2xl px-4 py-3';

/** Telegram ichidagi holat matnlari: u yerda asosiy tugma faylni chatga yuboradi */
const TG_TEXT: Record<Lang, { again: string; sent: string; failed: string; many: string }> = {
  uz: {
    again: 'Qayta yuborish',
    sent: `Hujjat Telegram'dagi @${BOT_USERNAME} chatiga fayl bo'lib yuborildi.`,
    failed: "Yuborib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.",
    many: "Hozir so'rovlar juda ko'p. Bir necha daqiqadan keyin qayta urinib ko'ring.",
  },
  ru: {
    again: 'Отправить ещё раз',
    sent: `Документ отправлен файлом в чат с @${BOT_USERNAME} в Telegram.`,
    failed: 'Не удалось отправить. Проверьте интернет и попробуйте ещё раз.',
    many: 'Сейчас слишком много запросов. Повторите через несколько минут.',
  },
  en: {
    again: 'Send again',
    sent: `The document was sent as a file to your Telegram chat with @${BOT_USERNAME}.`,
    failed: 'Could not send. Check your connection and try again.',
    many: 'Too many requests right now. Try again in a few minutes.',
  },
};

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
  const [tgState, setTgState] = useState<'idle' | 'sending' | 'sent' | 'need_start' | 'many' | 'error'>('idle');
  // Telegram ichida yuklab olish ham, chop etish ham ishlamaydi (bosilsa hech narsa bo'lmaydi): u yerda fayl chatga yuboriladi
  const inTelegram = inMiniApp();
  // U yerda yuborish — yagona asosiy tugma: yuborilgandan keyin maydon o'zgarsa «Yuborildi» yozuvi olib tashlanadi, aks holda yangi matnni yuboradigan tugma qolmaydi
  useEffect(() => {
    if (inTelegram) setTgState((s) => (s === 'sent' ? 'idle' : s));
  }, [inTelegram, ws.values]);
  if (!doc) return null;
  const T = TG_TEXT[getLang()];
  // Model sanani "05.03.2026" deb yozgan bo'lishi mumkin: hujjat, shakl va yuboriladigan fayl bir xil sanani ko'rsatsin
  const values = withIsoDates(doc.fields, ws.values);
  const body = doc.render(values);
  const missing = doc.fields.filter((f) => !f.optional && (values[f.key] === undefined || values[f.key] === ''));

  const download = () => {
    track('doc_download', ws.id);
    const url = URL.createObjectURL(new Blob(['\ufeff', renderDocHtml(body)], { type: 'application/msword' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = docFileName(doc);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  };

  const sendToTelegram = async () => {
    if (!account) return requestLogin(t("Arizani Telegram'ingizga yuborish uchun bir marta kiring."));
    setTgState('sending');
    try {
      const res = await api('/api/send-doc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: account.session, id: ws.id, values }) });
      if (res.status === 401) return requestLogin(t('Sessiya eskirgan. Qaytadan kiring.')), setTgState('idle');
      setTgState(res.ok ? 'sent' : res.status === 409 ? 'need_start' : res.status === 429 ? 'many' : 'error');
    } catch {
      setTgState('error');
    }
  };
  const failed = tgState === 'error' || tgState === 'many';
  // Kompyuterdagi Telegram (Desktop, macOS) va Telegram Web'da yuklab olish ishlaydi; telefonda esa — yuborish ishlamasa zaxira yo'l
  // (aks holda yuborish xato bersa faylni olishning boshqa yo'li qolmasdi)
  const platform = (window as unknown as { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp?.platform ?? '';
  const tgDownload = inTelegram && (failed || ['tdesktop', 'macos', 'weba', 'webk', 'web'].includes(platform));
  const sendLabel = tgState === 'sending' ? t('Yuborilmoqda…') : tgState === 'sent' ? t('Yuborildi ✓') : inTelegram && failed ? T.again : t("Telegram'ga yuborish");

  return (
    // grid-cols-1 (minmax(0,1fr)): keng qator yoki uzun yorliq ustunni oynadan kengaytirib yubormaydi (320px ekranda hujjatning o'ng cheti kesilardi)
    <div className="grid grid-cols-1 gap-5">
      {/* Avval qog'oz ko'rinishi; to'ldirish — pastda.
          Tor ekranda yozuv bir qatorda, tugma uning ostida: yonma-yon turganda yozuv uch qatorga siqilardi; keng ekranda avvalgidek bir qator */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-sand/50 px-4 py-3 print:hidden">
        <p className="min-w-[10rem] flex-1 text-base leading-snug font-semibold text-balance">{missing.length ? t(`Yana ${missing.length} ta ma'lumot kerak`) : t("Barcha ma'lumotlar to'ldirildi")}</p>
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
        {missing.length > 0 && <p className="mt-4 text-center text-[14px] font-bold uppercase tracking-[0.3em] text-[#b23c27] print:hidden">{t("Qoralama — to'ldirilmagan")}</p>}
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
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {doc.fields.map((f) => (
              <Field key={f.key} f={f} value={values[f.key]} filling={ws.filling === f.key} onChange={(v) => onChange(f.key, v)} />
            ))}
          </div>
        )}
      </div>

      {/* Amallar: asosiy tugma butun kenglikda, qolganlari ikki ustunda — tor ekranda ham siqilmaydi */}
      <div className="grid gap-2.5 print:hidden">
        {inTelegram ? (
          // Telegram ichida asosiy tugma — chatga yuborish; yuklab olish va chop etish tugmalari yo'q (u yerda ular hech narsa qilmaydi)
          <>
            <button type="button" onClick={sendToTelegram} disabled={tgState === 'sending'} className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 py-2 text-center text-lg leading-tight font-bold disabled:opacity-60">
              <Send className="h-5 w-5 shrink-0" aria-hidden /> {sendLabel}
            </button>
            {tgDownload && (
              <button type="button" onClick={download} className="glass inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl px-5 text-lg font-bold">
                <Download className="h-5 w-5 shrink-0" aria-hidden /> {t('Word yuklab olish')}
              </button>
            )}
          </>
        ) : (
          <>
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
                <Send className="h-5 w-5 shrink-0 text-[#229ED9]" aria-hidden /> {sendLabel}
              </button>
            </div>
          </>
        )}
        <button type="button" onClick={() => onAsk(t('Bu arizani qayerga topshiraman?'))} className="glass inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 font-bold">
          <MapPin className="h-5 w-5 shrink-0" aria-hidden /> {t('Qayerga topshiraman?')}
        </button>
      </div>
      {/* Telegram ichida fayl chatga tushadi, ilova esa chatni yopib turadi: qayerdan topishi aytiladi */}
      {inTelegram && tgState === 'sent' && (
        <p role="status" ref={reveal} className={`${NOTE} bg-mint text-lg`}>
          {T.sent}
        </p>
      )}
      {tgState === 'need_start' && (
        <p role="status" ref={reveal} className={`${NOTE} bg-gold-soft text-lg`}>
          {t('Bot sizga yoza olishi uchun avval uni ishga tushiring:')}{' '}
          {/* py va manfiy chet: havolaning bosiladigan joyi 44px dan baland, matn qatori esa joyidan siljimaydi */}
          <a className="-my-1.5 inline-block py-1.5 font-bold underline" href={`https://t.me/${BOT_USERNAME}?start=doc`} target="_blank" rel="noreferrer">
            @{BOT_USERNAME} → Start
          </a>
          {t(', keyin tugmani qayta bosing.')}
        </p>
      )}
      {/* Telegram ichida «yuklab oling» deb bo'lmaydi (u yerda yuklanmaydi): sababi aytiladi, asosiy tugma esa qayta yuboradi */}
      {failed && (
        <p role="alert" ref={reveal} className={`${NOTE} bg-coral/10 text-coral`}>
          {inTelegram ? (tgState === 'many' ? T.many : T.failed) : t("Yuborib bo'lmadi. Hozircha Word faylni yuklab oling.")}
        </p>
      )}
    </div>
  );
}
