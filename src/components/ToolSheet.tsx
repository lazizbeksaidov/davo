// Bosh sahifadagi "Hisoblash" va "Ariza yozish" oynalari: vositani qo'lda tanlash.
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, X } from 'lucide-react';
import { CALCULATORS } from '../domain/calculators';
import { DOCUMENTS } from '../domain/documents';
import type { Workspace } from '../store';
import { ICON } from './Workspace';

export type ToolList = 'calculator' | 'document';

const COPY: Record<ToolList, { title: string; hint: string }> = {
  calculator: { title: 'Nimani hisoblaymiz?', hint: "Tanlang va raqamlarni kiriting — natija darhol chiqadi." },
  document: { title: 'Qaysi arizani yozamiz?', hint: "Tanlang: maydonlarni o'zingiz to'ldirasiz yoki Davoga aytib turasiz." },
};

export function ToolSheet({ list, onClose, onOpen }: { list?: ToolList; onClose(): void; onOpen(ws: Workspace): void }) {
  const items = list === 'calculator' ? Object.values(CALCULATORS) : list === 'document' ? Object.values(DOCUMENTS) : [];
  const Icon = list ? ICON[list] : null;
  return (
    <AnimatePresence>
      {list && Icon && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-label={COPY[list].title} className="glass glass-blur max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[2rem] !bg-cream/90 p-5 text-left md:rounded-[2rem]" initial={{ y: 60 }} animate={{ y: 0 }} exit={{ y: 60 }} onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 className="font-display text-[1.7rem] font-bold leading-tight">{COPY[list].title}</h2>
              <button type="button" onClick={onClose} aria-label="Yopish" className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>
            <p className="mb-4 text-base text-muted">{COPY[list].hint}</p>
            <div className="grid gap-2">
              {items.map((it) => (
                <button key={it.id} type="button" onClick={() => onOpen({ kind: list, id: it.id, values: {} })} className="flex items-center gap-3.5 rounded-2xl border border-sand bg-paper p-3.5 text-left transition hover:border-leaf">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-mint">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="flex-1 text-lg font-semibold leading-snug">{it.title}</span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
