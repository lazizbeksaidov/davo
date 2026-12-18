import { t } from '../i18n';
import { ArrowRight, BriefcaseBusiness, ChevronRight, FileAudio, FilePenLine, FileSearch, FileText, House, Lock, PenLine, ShoppingBag, UsersRound, Wallet } from 'lucide-react';
import { DOCUMENTS } from '../domain/documents';
import type { Workspace } from '../store';
import { useAccount } from '../account';

const labels: Record<string, { name: string; icon: typeof FileText }> = {
  aliment_davo: { name: 'Aliment undirish', icon: UsersRound },
  qarz_davo: { name: 'Qarzni undirish', icon: Wallet },
  ish_haqi_talab: { name: 'Ish haqini talab qilish', icon: BriefcaseBusiness },
  zakalat_talab: { name: 'Ijara garovini qaytarish', icon: House },
  istemolchi_pretenziya: { name: 'Sotuvchiga shikoyat', icon: ShoppingBag },
};

const templates = Object.values(DOCUMENTS);

// Sinovdagi vositalar: hozircha faqat adminga ochiq, boshqalarga qulf bilan ko'rinadi
const LABS = [
  { id: 'draft', name: "Sudga da'vo ariza", hint: 'Har qanday vaziyat uchun AI tuzadi', icon: PenLine, tint: 'sud' },
  { id: 'steno', name: 'Stenogramma', hint: 'Audio yozuvni matnga aylantiradi', icon: FileAudio, tint: 'mehnat' },
] as const;

export function Documents({ draft, onOpen }: { draft?: Workspace; onOpen(ws: Workspace): void }) {
  const account = useAccount();
  const template = draft?.kind === 'document' ? DOCUMENTS[draft.id] : undefined;

  return (
    <>
      {draft && template && (
        <button
          type="button"
          onClick={() => onOpen({ kind: 'document', id: draft.id, values: draft.values })}
          className="on-deep mb-4 flex w-full items-center gap-2 rounded-3xl bg-linear-to-br from-deep to-deep-2 p-4 text-left"
        >
          <span className="flex-1">
            <span className="flex items-center gap-2 text-[0.85rem] font-semibold">
              <FilePenLine size={17} aria-hidden /> {t('Qoralama')}
            </span>
            <span className="my-2 block font-display text-lg leading-tight font-bold text-balance">{t(template.title)}</span>
            <span className="on-gold inline-flex min-h-11 items-center gap-2 rounded-full bg-gold px-3 text-[0.88rem] font-bold">
              {t('Davom ettirish')} <ArrowRight size={18} aria-hidden />
            </span>
          </span>
          <img src={`/img/cat-${template.category}.webp`} alt="" className="w-[30%] max-w-28" />
        </button>
      )}
      <button type="button" onClick={() => onOpen({ kind: 'analysis', id: 'analysis', values: {} })} className="card mb-4 flex w-full items-center gap-3.5 p-4 text-left transition hover:border-leaf">
        <span className="tint-uy tint-badge grid size-14 shrink-0 place-items-center rounded-2xl">
          <FileSearch size={28} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-lg leading-tight font-bold">
            {t('Hujjatni tekshirish')}
            <span className="on-gold inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[0.7rem] font-bold">
              <Lock size={11} aria-hidden /> PRO
            </span>
          </span>
          <span className="mt-0.5 block text-[0.92rem] leading-snug text-muted">{t('Shartnoma yoki sud xatini yuklang — xavfli joylarini ko‘rsataman')}</span>
        </span>
        <ChevronRight className="shrink-0 text-muted" size={20} aria-hidden />
      </button>
      <div className="mb-4 grid grid-cols-2 gap-3">
        {LABS.map(({ id, name, hint, icon: Icon, tint }) => (
          <button key={id} type="button" onClick={() => onOpen({ kind: 'lab', id, values: {} })} className={`tint-${tint} tint-glow card relative flex flex-col items-start px-3 py-3 text-left`}>
            <span className="tint-badge grid size-11 place-items-center rounded-xl">
              <Icon size={22} aria-hidden />
            </span>
            <span className="mt-2 leading-tight font-bold">{t(name)}</span>
            <span className="mt-1 text-[0.82rem] leading-snug text-muted">{t(hint)}</span>
            {!account?.admin && (
              <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-sand px-2 py-0.5 text-[0.7rem] font-bold">
                <Lock size={11} aria-hidden /> {t('Tez orada')}
              </span>
            )}
          </button>
        ))}
      </div>
      <h2 className="mb-2 font-display text-xl font-bold tracking-tight">{t('Yangi hujjat')}</h2>
      <div className="card divide-y divide-sand px-3">
        {templates.map(({ id, title, category }) => {
          const Icon = labels[id]?.icon ?? FileText;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onOpen({ kind: 'document', id, values: {} })}
              className="flex min-h-[60px] w-full items-center gap-3 py-2 text-left text-[0.94rem] font-semibold transition hover:text-leaf"
            >
              <span className={`tint-${category} tint-badge grid size-10 shrink-0 place-items-center rounded-xl`}>
                <Icon size={21} aria-hidden />
              </span>
              {t(labels[id]?.name ?? title)}
              <ChevronRight className="ml-auto shrink-0 text-muted" size={19} aria-hidden />
            </button>
          );
        })}
      </div>
    </>
  );
}
