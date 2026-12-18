import { AnimatePresence, motion } from 'motion/react';
import { Baby, Banknote, BriefcaseBusiness, ChevronRight, Gavel, House, ShoppingBag, X } from 'lucide-react';
import type { Workspace, WorkspaceKind } from '../store';
import { ICON, titleOf } from './Workspace';

export interface Category {
  id: string;
  title: string;
  desc: string;
  icon: typeof Baby;
  image: string;
  tools: { kind: WorkspaceKind; id: string }[];
  prompts: string[];
}

export const CATEGORIES: Category[] = [
  {
    id: 'oila',
    image: '/img/cat-oila.webp',
    title: 'Oila va aliment',
    desc: 'Aliment, ajrashish, meros',
    icon: Baby,
    tools: [
      { kind: 'calculator', id: 'aliment' },
      { kind: 'document', id: 'aliment_davo' },
      { kind: 'calculator', id: 'aliment_penya' },
      { kind: 'calculator', id: 'davlat_boji' },
    ],
    prompts: ['Ajrashdim, oyligim 5 million, 2 ta bolam bor', "Sobiq erim 4 oydan beri aliment to'lamayapti"],
  },
  {
    id: 'qarz',
    image: '/img/cat-qarz.webp',
    title: 'Qarz va kredit',
    desc: "Qaytarilmagan pul, foiz",
    icon: Banknote,
    tools: [
      { kind: 'calculator', id: 'qarz_foiz' },
      { kind: 'document', id: 'qarz_davo' },
      { kind: 'calculator', id: 'davlat_boji' },
      { kind: 'service', id: 'e_sud' },
    ],
    prompts: ["Qo'shnimga 10 million qarz berdim, qaytarmayapti"],
  },
  {
    id: 'mehnat',
    image: '/img/cat-mehnat.webp',
    title: 'Ish va maosh',
    desc: "Oylik, ta'til, ishdan bo'shatish",
    icon: BriefcaseBusiness,
    tools: [
      { kind: 'document', id: 'ish_haqi_talab' },
      { kind: 'calculator', id: 'tatil' },
      { kind: 'service', id: 'mehnat' },
    ],
    prompts: ["2 oydan beri oyligimni bermayapti", "Ta'til pulimni qancha bo'ladi?"],
  },
  {
    id: 'uy',
    image: '/img/cat-uy.webp',
    title: 'Uy-joy va ijara',
    desc: 'Ijara, zakalat, qo\'shnilar',
    icon: House,
    tools: [
      { kind: 'document', id: 'zakalat_talab' },
      { kind: 'calculator', id: 'qarz_foiz' },
      { kind: 'service', id: 'notarius' },
      { kind: 'service', id: 'my_gov' },
    ],
    prompts: ['Uy egasi 2 million zakalatni qaytarmayapti', 'Ijara shartnomasini qanday tuzaman?'],
  },
  {
    id: 'istemolchi',
    image: '/img/cat-istemolchi.webp',
    title: "Xarid va xizmatlar",
    desc: "Sifatsiz tovar, pulni qaytarish",
    icon: ShoppingBag,
    tools: [{ kind: 'document', id: 'istemolchi_pretenziya' }],
    prompts: ["Telefon olgandim, 2 haftada buzildi, do'kon pulini qaytarmayapti"],
  },
  {
    id: 'sud',
    image: '/img/cat-sud.webp',
    title: 'Sud va MIB',
    desc: "Chaqiruv, qaror, ijro xati",
    icon: Gavel,
    tools: [
      { kind: 'calculator', id: 'davlat_boji' },
      { kind: 'service', id: 'e_sud' },
      { kind: 'service', id: 'sud' },
      { kind: 'service', id: 'huquqiy_portal' },
    ],
    prompts: ["MIB dan xat keldi, nima qilishim kerak?", "Sudga qanday ariza beraman?"],
  },
];

export function CategoryGrid({ onPick }: { onPick(c: Category): void }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
      {CATEGORIES.map((c, i) => (
        <motion.button
          key={c.id}
          type="button"
          onClick={() => onPick(c)}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 * i }}
          whileHover={{ y: -3 }}
          className="card group relative flex flex-col overflow-hidden p-4 text-left transition-shadow hover:shadow-[0_24px_60px_-24px_rgba(11,61,46,0.45)] md:p-6"
        >
          <span aria-hidden className="absolute -right-6 -top-6 h-36 w-36 rounded-full bg-gradient-to-br from-mint/80 to-gold-soft/60 blur-2xl transition group-hover:scale-125" />
          <img src={c.image} alt="" aria-hidden loading="lazy" width={240} height={240} className="relative -mr-1 -mt-1 h-20 w-20 self-end drop-shadow-[0_14px_18px_rgba(11,61,46,0.28)] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 md:h-28 md:w-28" />
          <span className="relative mt-1 block text-lg font-bold leading-tight md:-mt-6 md:text-xl">{c.title}</span>
          <span className="relative mt-1 block text-base leading-snug text-muted">{c.desc}</span>
        </motion.button>
      ))}
    </div>
  );
}

export function CategorySheet({ cat, onClose, onOpen, onAsk }: { cat?: Category; onClose(): void; onOpen(ws: Workspace): void; onAsk(t: string): void }) {
  return (
    <AnimatePresence>
      {cat && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-label={cat.title}
            className="glass glass-blur max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-[2rem] !bg-cream/85 p-6 md:rounded-[2rem]"
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between gap-3">
              <img src={cat.image} alt="" aria-hidden className="h-16 w-16 drop-shadow-lg" />
              <h2 className="flex-1 font-display text-3xl font-bold">{cat.title}</h2>
              <button type="button" onClick={onClose} aria-label="Yopish" className="grid h-11 w-11 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>
            <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-leaf">Davoga ayting</p>
            <div className="mb-6 grid gap-2">
              {cat.prompts.map((p) => (
                <button key={p} type="button" onClick={() => onAsk(p)} className="rounded-2xl bg-deep px-5 py-4 text-left text-lg font-semibold text-white hover:bg-deep-2">
                  “{p}”
                </button>
              ))}
            </div>
            <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-leaf">Yoki o'zingiz oching</p>
            <div className="grid gap-2">
              {cat.tools.map((t) => {
                const ws: Workspace = { ...t, values: {} };
                const I = ICON[t.kind];
                return (
                  <button key={t.kind + t.id} type="button" onClick={() => onOpen(ws)} className="glass flex items-center gap-4 rounded-2xl p-4 text-left transition hover:ring-2 hover:ring-leaf">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-mint">
                      <I className="h-5 w-5" />
                    </span>
                    <span className="flex-1 text-lg font-semibold">{titleOf(ws)}</span>
                    <ChevronRight className="h-5 w-5 text-muted" />
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
