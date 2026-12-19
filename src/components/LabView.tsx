// Sinovdagi vositalar (hozircha admin uchun): erkin da'vo ariza qoralamasi va audio stenogrammasi.
import { useRef, useState } from 'react';
import { Copy, Download, FileAudio, Lock, PenLine, RotateCcw, TriangleAlert } from 'lucide-react';
import { useAccount } from '../account';
import { api } from '../analytics';
import { copyText } from '../clipboard';
import { renderDocHtml, type DocBody } from '../domain/documents';
import { t } from '../i18n';
import { getLang } from '../lang';
import type { Workspace } from '../store';

type Steno = { text: string; summary: string };
const ERR: Record<string, string> = {
  short: "Juda qisqa. Vaziyatni to'liqroq yozing yoki uzunroq yozuv yuklang.",
  size: 'Fayl 4 MB dan katta. Qisqaroq yozuv tanlang.',
  long: "Yozuv 10 daqiqadan uzun. Hozircha 10 daqiqagacha bo'lgan yozuvni yuklang.",
  type: 'Bu turdagi fayl qabul qilinmaydi. MP3, M4A, OGG yoki WAV yuklang.',
  not_claim: "Bu vaziyat bo'yicha da'vo ariza tuzib bo'lmadi. Aniqroq yozing.",
  locked: 'Bu vosita hali ishlab chiqilmoqda.',
  login: 'Avval Telegram orqali kiring.',
  failed: "Bajarib bo'lmadi. Qayta urinib ko'ring.",
  copy: "Nusxalab bo'lmadi. Matnni belgilab, qo'lda nusxalang.",
};

const MAX_AUDIO_SEC = 10 * 60;

/** Yozuv uzunligi (soniya). Brauzer aniqlay olmasa — null: fayl baribir yuboriladi, hajm chegarasi serverda ham bor. */
function audioSeconds(f: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(f);
    const a = document.createElement('audio');
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 3000);
    a.src = url;
    a.load();
  });
}

/** Ariza qoralamasining oddiy matni: Telegram ichida fayl yuklab bo'lmasa, nusxalab olish uchun */
const docText = (d: DocBody) =>
  [...d.header, '', d.title, d.subtitle ?? '', '', ...d.paragraphs, '', "Yuqoridagilarga asosan, SO'RAYMAN:", ...d.requests.map((r, i) => `${i + 1}. ${r}`), ...(d.attachments.length ? ['', 'Ilovalar:', ...d.attachments.map((a, i) => `${i + 1}. ${a}`)] : [])].join('\n');

function save(name: string, type: string, parts: BlobPart[]) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(parts, { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function LabView({ ws }: { ws: Workspace }) {
  const account = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [text, setText] = useState('');
  const [doc, setDoc] = useState<DocBody>();
  const [steno, setSteno] = useState<Steno>();
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const draft = ws.id === 'draft';

  if (!account?.admin)
    return (
      <div className="grid place-items-center gap-2 py-8 text-center">
        <span className="grid size-16 place-items-center rounded-2xl bg-sand">
          <Lock className="size-8" aria-hidden />
        </span>
        <p className="text-xl font-bold">{t('Ishlab chiqilmoqda')}</p>
        <p className="max-w-xs leading-snug text-muted">{t('Bu vosita sinovdan o‘tyapti va tez orada Davo PRO tarifida ochiladi.')}</p>
      </div>
    );

  const call = async (init: RequestInit, tool: string) => {
    setBusy(true);
    setError(undefined);
    try {
      const res = await api(`/api/lab?tool=${tool}&lang=${getLang()}`, { method: 'POST', ...init });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return void setError(res.status === 429 ? 'failed' : (j.error as string) || 'failed');
      if (tool === 'draft') setDoc(j.doc as DocBody);
      else setSteno(j as Steno);
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setDoc(undefined);
    setSteno(undefined);
    setError(undefined);
    setCopied(false);
  };
  const copy = (value: string) =>
    copyText(value).then((ok) => {
      setCopied(ok);
      setError(ok ? undefined : 'copy');
    });
  const alert = error && (
    <p role="alert" className="flex items-start gap-2 rounded-2xl bg-coral/10 px-4 py-3 font-semibold text-coral">
      <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> {t(ERR[error] ?? ERR.failed)}
    </p>
  );
  const again = (
    <button type="button" onClick={reset} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 font-bold">
      <RotateCcw className="size-5" aria-hidden /> {t('Boshqasi')}
    </button>
  );

  if (busy)
    return (
      <div aria-live="polite" aria-busy>
        <p className="text-xl font-bold">{draft ? t('Ariza tuzilyapti') : t('Yozuv matnga aylantirilyapti')}…</p>
        <p className="mt-1 text-muted">{draft ? t('20–40 soniya.') : t('Bir daqiqagacha vaqt oladi.')}</p>
        <div className="mt-5 grid gap-3">
          {[88, 70, 93, 61].map((w, i) => (
            <span key={i} className="block h-4 animate-pulse rounded-full bg-sand" style={{ width: `${w}%`, animationDelay: `${i * 150}ms` }} />
          ))}
        </div>
      </div>
    );

  if (doc)
    return (
      <div className="grid gap-4">
        <article className="paper mx-auto w-full max-w-[720px] rounded-2xl px-5 py-8 shadow-[0_16px_44px_-24px_rgba(0,0,0,0.5)] sm:px-8">
          <div className="ml-auto w-full max-w-[320px] text-right text-[14px] leading-6">
            {doc.header.map((h) => (
              <div key={h}>{h}</div>
            ))}
          </div>
          <h3 className="mt-8 text-center font-bold tracking-wide">{doc.title}</h3>
          {doc.subtitle && <p className="text-center">{doc.subtitle}</p>}
          <div className="mt-5 space-y-3 text-left sm:text-justify">
            {doc.paragraphs.map((p) => (
              <p key={p} className="indent-8">
                {p}
              </p>
            ))}
            <p className="indent-8">
              Yuqoridagilarga asosan, <b>SO'RAYMAN:</b>
            </p>
            {doc.requests.map((r, i) => (
              <p key={r} className="indent-8">
                {i + 1}. {r}
              </p>
            ))}
            {doc.attachments.length > 0 && <p className="pt-2 font-bold">Ilovalar:</p>}
            <ol className="list-decimal pl-8">
              {doc.attachments.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ol>
          </div>
        </article>
        {doc.assumes?.length ? (
          <div className="rounded-3xl border-2 border-gold bg-gold-soft/50 p-4">
            <p className="font-bold">{t('Tekshiring: bular siz aniq aytmagan taxminlar')}</p>
            <ul className="mt-1.5 list-disc pl-5">
              {doc.assumes.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <button type="button" onClick={() => save("Davo-da'vo-ariza.doc", 'application/msword', ['\ufeff', renderDocHtml(doc)])} className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold">
          <Download className="size-5" aria-hidden /> {t('Word yuklab olish')}
        </button>
        {/* Telegram ichida fayl yuklanmasligi mumkin: matnni nusxalab olish ham bor */}
        {alert}
        <button type="button" onClick={() => copy(docText(doc))} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-4 font-bold">
          <Copy className="size-5" aria-hidden /> {copied ? t('Nusxalandi') : t('Nusxalash')}
        </button>
        {again}
        <p className="text-sm leading-snug text-muted">{t("Bu sun'iy intellekt tuzgan qoralama. Sudga topshirishdan oldin advokat tekshirishi shart.")}</p>
      </div>
    );

  if (steno)
    return (
      <div className="grid gap-4 text-left">
        {steno.summary && <p className="rounded-2xl bg-mint/60 p-4 leading-relaxed">{steno.summary}</p>}
        <pre className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-sand bg-field p-4 font-sans text-base leading-relaxed whitespace-pre-wrap">{steno.text}</pre>
        {alert}
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => copy(steno.text)} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-3 font-bold">
            <Copy className="size-5" aria-hidden /> {copied ? t('Nusxalandi') : t('Nusxalash')}
          </button>
          <button type="button" onClick={() => save('Davo-stenogramma.txt', 'text/plain;charset=utf-8', [steno.text])} className="glass inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-3 font-bold">
            <Download className="size-5" aria-hidden /> {t('Yuklab olish')}
          </button>
        </div>
        {again}
        <p className="text-sm leading-snug text-muted">{t("Stenogramma xato bo'lishi mumkin. Rasmiy hujjat sifatida ishlatishdan oldin yozuv bilan solishtiring.")}</p>
      </div>
    );

  return draft ? (
    <div className="grid gap-3">
      {alert}
      <p className="leading-snug text-muted">{t("Vaziyatni o'z so'zingiz bilan yozing: kim, kimga, nima bo'ldi, qancha summa, nimani talab qilasiz. Aytilmagan ma'lumot o'rni bo'sh qoldiriladi.")}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} aria-label={t('Vaziyat')} placeholder={t("Masalan: qo'shnimga 2025-yil mart oyida 15 million so'm qarz berdim, tilxat bor, qaytarmayapti…")} className="field w-full rounded-2xl p-4 text-base" />
      <button type="button" disabled={text.trim().length < 40} onClick={() => call({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ situation: text }) }, 'draft')} className="on-deep inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold disabled:opacity-40">
        <PenLine className="size-5" aria-hidden /> {t("Da'vo ariza tuzish")}
      </button>
    </div>
  ) : (
    <div className="grid gap-3">
      {alert}
      <input
        ref={file}
        type="file"
        accept="audio/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 4 * 1024 * 1024) return setError('size');
          // Uzun yozuv bir so'rov vaqtiga sig'maydi: yuborishdan oldin uzunligi tekshiriladi. Tekshiruv paytida ham "band" holati —
          // ikkinchi marta bosib, ikki marta yuborib bo'lmaydi
          setBusy(true);
          setError(undefined);
          void audioSeconds(f).then((sec) => {
            if (sec === null || sec <= MAX_AUDIO_SEC) return call({ headers: { 'Content-Type': f.type || 'audio/mpeg' }, body: f }, 'steno');
            setBusy(false);
            setError('long');
          });
        }}
      />
      <button type="button" onClick={() => file.current?.click()} className="grid place-items-center gap-2 rounded-3xl border-2 border-dashed border-leaf/50 bg-mint/40 px-5 py-9 text-center transition hover:border-leaf">
        <span className="on-deep grid size-16 place-items-center rounded-2xl bg-deep">
          <FileAudio className="size-8" aria-hidden />
        </span>
        <span className="text-xl font-bold">{t('Audio yozuvni tanlash')}</span>
        <span className="max-w-xs leading-snug text-muted">{t("Sud majlisi, uchrashuv yoki suhbat yozuvi. MP3, M4A, OGG yoki WAV, 4 MB va 10 daqiqagacha.")}</span>
      </button>
      <p className="text-sm leading-snug text-muted">{t("Yozuv matnga aylantirish uchun AI xizmatiga yuboriladi va Davo serverida saqlanmaydi. Suhbatdoshlar roziligisiz yozib olish qonunga zid bo'lishi mumkin.")}</p>
    </div>
  );
}
