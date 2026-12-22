// "Hujjatlar" bo'limi. Tartib: avval ishlaydigan narsalar (hujjatni tekshirish, tayyor ariza shablonlari),
// hali ochilmagan vositalar esa eng pastda, sokin ko'rinishda — eng yaxshi joyni qulflangan kartochkalar egallamaydi.
import { t } from '../i18n';
import { ArrowRight, ArrowUpRight, BriefcaseBusiness, ChevronRight, FileAudio, FilePenLine, FileSearch, FileText, House, Lock, PenLine, ShoppingBag, UsersRound, Wallet } from 'lucide-react';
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
  /** Sinovdagi vositalar faqat adminga ochiq: boshqalarga «Tez orada» bo'limida qulf bilan ko'rinadi */
  const locked = !account?.admin;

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

      {/* Tarif belgisi sarlavha ustida, tavsif esa kartochkaning to'liq enida: belgi sarlavha yonida turganda sarlavha ikki qatorga bo'linardi.
          Ruscha sarlavha uzunroq — shuning uchun o'ng tomonda strelka sarlavha qatorida emas, belgi qatorida */}
      <button type="button" onClick={() => onOpen({ kind: 'analysis', id: 'analysis', values: {} })} className="card block w-full p-4 text-left hover:border-leaf">
        <span className="flex items-center gap-3">
          <span className="tint-uy tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
            <FileSearch size={26} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              {/* Qisqa tekshiruv obunasiz ham ochiq: qulf qo'yilsa, odam uni yopiq deb o'ylab bosmasdi. Obunachi va adminga — to'liq tahlil (PRO) */}
              {account?.pro || account?.admin ? (
                <span className="on-gold inline-flex items-center rounded-full bg-gold px-2 py-1 text-[0.8rem] leading-none font-bold tracking-wide">PRO</span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-mint px-2 py-1 text-[0.8rem] leading-none font-bold text-leaf">{t('Bepul')}</span>
              )}
              <ArrowUpRight size={20} className="shrink-0 text-muted" aria-hidden />
            </span>
            <span className="mt-1 block text-lg leading-tight font-bold">{t('Hujjatni tekshirish')}</span>
          </span>
        </span>
        <span className="mt-3 block text-[0.92rem] leading-snug text-muted">{t('Shartnoma yoki sud xatini yuklang — xavfli joylarini ko‘rsataman')}</span>
      </button>

      <h2 className="mt-6 mb-2 font-display text-xl font-bold tracking-tight">{t('Yangi hujjat')}</h2>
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

      {/* Hali ochilmagan vositalar: rangsiz belgi, qulf va uzuq chiziqli ramka — tayyor shablonlardan aniq ajralib turadi.
          Bosilsa avvalgidek ochiladi: ichida vosita qachon chiqishi yozilgan. Adminga ular ishlaydi — oddiy ro'yxat bo'lib ko'rinadi */}
      <h2 className="mt-6 mb-2 px-1 text-sm font-semibold tracking-wider text-muted uppercase">{locked ? t('Tez orada') : t('Sinovda')}</h2>
      <div className={locked ? 'divide-y divide-sand rounded-3xl border border-dashed border-muted/40 bg-paper/40 px-3' : 'card divide-y divide-sand px-3'}>
        {LABS.map(({ id, name, hint, icon: Icon, tint }) => (
          <button key={id} type="button" onClick={() => onOpen({ kind: 'lab', id, values: {} })} className={`flex min-h-[64px] w-full items-center gap-3 py-2.5 text-left ${locked ? 'text-muted' : 'transition hover:text-leaf'}`}>
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${locked ? 'bg-sand' : `tint-${tint} tint-badge`}`}>
              <Icon size={21} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.94rem] leading-tight font-semibold">{t(name)}</span>
              <span className="mt-0.5 block text-[0.85rem] leading-snug text-muted">{t(hint)}</span>
            </span>
            {/* Qulf faqat rasm: ekran o'quvchi tugma nomida avvalgidek «Tez orada» so'zini eshitadi */}
            {locked && <span className="sr-only">{t('Tez orada')}</span>}
            {locked ? <Lock className="shrink-0" size={18} aria-hidden /> : <ChevronRight className="shrink-0 text-muted" size={19} aria-hidden />}
          </button>
        ))}
      </div>
    </>
  );
}
