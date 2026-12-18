import { ArrowRight, BriefcaseBusiness, ChevronRight, FilePenLine, FileSearch, FileText, House, Lock, ShoppingBag, UsersRound, Wallet } from 'lucide-react';
import { DOCUMENTS } from '../domain/documents';
import type { Workspace } from '../store';

const labels: Record<string, { name: string; icon: typeof FileText }> = {
  aliment_davo: { name: 'Aliment undirish', icon: UsersRound },
  qarz_davo: { name: 'Qarzni undirish', icon: Wallet },
  ish_haqi_talab: { name: 'Ish haqini talab qilish', icon: BriefcaseBusiness },
  zakalat_talab: { name: 'Ijara garovini qaytarish', icon: House },
  istemolchi_pretenziya: { name: 'Sotuvchiga shikoyat', icon: ShoppingBag },
};

const templates = Object.values(DOCUMENTS);

export function Documents({ draft, onOpen }: { draft?: Workspace; onOpen(ws: Workspace): void }) {
  const template = draft?.kind === 'document' ? DOCUMENTS[draft.id] : undefined;

  return (
    <>
      <h1 className="page-title">Hujjatlar</h1>
      {draft && template && (
        <button
          type="button"
          onClick={() => onOpen({ kind: 'document', id: draft.id, values: draft.values })}
          className="on-deep mb-4 flex w-full items-center gap-2 rounded-3xl bg-linear-to-br from-deep to-deep-2 p-4 text-left"
        >
          <span className="flex-1">
            <span className="flex items-center gap-2 text-[0.85rem] font-semibold">
              <FilePenLine size={17} aria-hidden /> Qoralama
            </span>
            <span className="my-2 block font-display text-lg leading-tight font-bold text-balance">{template.title}</span>
            <span className="on-gold inline-flex min-h-11 items-center gap-2 rounded-full bg-gold px-3 text-[0.88rem] font-bold">
              Davom ettirish <ArrowRight size={18} aria-hidden />
            </span>
          </span>
          <img src={`/img/cat-${template.category}.webp`} alt="" className="w-[30%] max-w-28" />
        </button>
      )}
      <button type="button" onClick={() => onOpen({ kind: 'analysis', id: 'analysis', values: {} })} className="card mb-4 flex w-full items-center gap-3.5 p-4 text-left transition hover:border-leaf">
        <span className="on-deep grid size-14 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-deep to-deep-2">
          <FileSearch size={28} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-lg leading-tight font-bold">
            Hujjatni tekshirish
            <span className="on-gold inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[0.7rem] font-bold">
              <Lock size={11} aria-hidden /> PRO
            </span>
          </span>
          <span className="mt-0.5 block text-[0.92rem] leading-snug text-muted">Shartnoma yoki sud xatini yuklang — xavfli joylarini ko‘rsataman</span>
        </span>
        <ChevronRight className="shrink-0 text-muted" size={20} aria-hidden />
      </button>
      <h2 className="mb-2 font-display text-xl font-bold tracking-tight">Yangi hujjat</h2>
      <div className="card divide-y divide-sand px-3">
        {templates.map(({ id, title }) => {
          const Icon = labels[id]?.icon ?? FileText;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onOpen({ kind: 'document', id, values: {} })}
              className="flex min-h-[60px] w-full items-center gap-3 py-2 text-left text-[0.94rem] font-semibold transition hover:text-leaf"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-mint text-leaf">
                <Icon size={21} aria-hidden />
              </span>
              {labels[id]?.name ?? title}
              <ChevronRight className="ml-auto shrink-0 text-muted" size={19} aria-hidden />
            </button>
          );
        })}
      </div>
    </>
  );
}
