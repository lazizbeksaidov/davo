import { useState } from 'react';
import { ChevronDown, Download, Printer, Send } from 'lucide-react';
import { DOCUMENTS, docDate, type DocBody } from '../domain/documents';
import type { Workspace } from '../store';
import { Field } from './Field';
import { track } from '../analytics';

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

function toHtml(d: DocBody) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<html><head><meta charset="utf-8"><style>body{font-family:'Times New Roman';font-size:14pt;line-height:1.5}.h{margin-left:55%}.c{text-align:center}p{text-indent:1.25cm;text-align:justify}</style></head><body>
<div class="h">${d.header.filter(Boolean).map(esc).join('<br>')}</div><br>
<p class="c"><b>${esc(d.title)}</b>${d.subtitle ? '<br>' + esc(d.subtitle) : ''}</p>
${d.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
<p>Yuqoridagilarga asosan, <b>SO'RAYMAN:</b></p>
${d.requests.map((r, i) => `<p>${i + 1}. ${esc(r)}</p>`).join('')}
<p><b>Ilovalar:</b></p>${d.attachments.map((a, i) => `<p>${i + 1}. ${esc(a)}</p>`).join('')}
<br><p>Sana: ${docDate()} &nbsp;&nbsp;&nbsp;&nbsp; Imzo: ____________</p></body></html>`;
}

export function DocumentView({ ws, onChange, onAsk }: { ws: Workspace; onChange(k: string, v: string | undefined): void; onAsk(t: string): void }) {
  const doc = DOCUMENTS[ws.id];
  const [open, setOpen] = useState(true);
  if (!doc) return null;
  const body = doc.render(ws.values);
  const missing = doc.fields.filter((f) => !f.optional && (ws.values[f.key] === undefined || ws.values[f.key] === ''));

  const download = () => {
    track('doc_download', ws.id);
    const blob = new Blob(['\ufeff', toHtml(body)], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${doc.title.replace(/[^\p{L}\d ]/gu, '').slice(0, 50)}.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="grid gap-5">
      <div className="rounded-3xl bg-sand/50 p-4">
        <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left text-lg font-bold">
          {missing.length ? `Yana ${missing.length} ta ma'lumot kerak` : "Barcha ma'lumotlar to'ldirildi ✓"}
          <ChevronDown className={`h-5 w-5 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {doc.fields.map((f) => (
              <Field key={f.key} f={f} value={ws.values[f.key]} filling={ws.filling === f.key} onChange={(v) => onChange(f.key, v)} />
            ))}
          </div>
        )}
      </div>

      <article className="print-area paper card mx-auto w-full max-w-[720px] px-8 py-10 md:px-12">
        <div className="ml-auto w-full max-w-[300px] text-right text-[14px] leading-6">
          {body.header.filter(Boolean).map((h) => (
            <div key={h}>
              <Txt s={h} />
            </div>
          ))}
        </div>
        <h3 className="mt-8 text-center font-bold tracking-wide">{body.title}</h3>
        {body.subtitle && <p className="text-center">{body.subtitle}</p>}
        <div className="mt-5 space-y-3 text-justify">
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

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={download} className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-ink px-5 py-4 text-lg font-bold text-white sm:flex-none">
          <Download className="h-5 w-5" /> Word (.doc) yuklab olish
        </button>
        <button type="button" onClick={() => {
            track('doc_print', ws.id);
            window.print();
          }} className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-ink px-5 py-4 text-lg font-bold sm:flex-none">
          <Printer className="h-5 w-5" /> PDF / chop etish
        </button>
        <button type="button" onClick={() => onAsk('Bu arizani qayerga topshiraman?')} className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gold px-5 py-4 text-lg font-bold text-ink sm:flex-none">
          <Send className="h-5 w-5" /> Qayerga topshiraman?
        </button>
      </div>
    </div>
  );
}
