import { t } from '../i18n';
import { AnimatePresence, motion } from 'motion/react';
import { Calculator, FileSearch, FileText, FlaskConical, Landmark, ListChecks, Scale, X } from 'lucide-react';
import { CALCULATORS } from '../domain/calculators';
import { DOCUMENTS } from '../domain/documents';
import { SERVICES } from '../domain/services';
import type { Workspace as WS, WorkspaceKind } from '../store';
import { CalculatorView } from './CalculatorView';
import { DocumentView } from './DocumentView';
import { GuideView } from './GuideView';
import { AnalysisView } from './AnalysisView';
import { LabView } from './LabView';
import { ANALYSIS_LABELS } from '../domain/analysis';
import { getLang } from '../lang';
import { GUIDE_LABELS } from '../domain/guide';
import { LawyerView, ServiceView } from './ServiceLawyerViews';

export const ICON: Record<WorkspaceKind, typeof Calculator> = { calculator: Calculator, document: FileText, service: Landmark, lawyer: Scale, guide: ListChecks, analysis: FileSearch, lab: FlaskConical };
const KIND_LABEL: Record<WorkspaceKind, string> = { calculator: 'Kalkulyator', document: 'Hujjat', service: 'Rasmiy xizmat', lawyer: 'Advokat', guide: "Qo'llanma", analysis: 'Hujjat tahlili', lab: 'Sinovda' };

export function titleOf(ws: WS) {
  if (ws.kind === 'calculator') return t(CALCULATORS[ws.id]?.title ?? ws.id);
  if (ws.kind === 'document') return t(DOCUMENTS[ws.id]?.title ?? ws.id);
  if (ws.kind === 'service') return t(SERVICES[ws.id]?.title ?? ws.id);
  if (ws.kind === 'guide') return ws.guide?.title ?? "Qo'llanma";
  // Natija bo'lmasa (yuklash, kutish, xato) sarlavha ilovaning hozirgi tilida: til almashgandan keyin eski tilda qolib ketmaydi
  if (ws.kind === 'analysis') return ws.analysis?.data?.docType ?? ANALYSIS_LABELS[getLang()].upload;
  if (ws.kind === 'lab') return ws.id === 'draft' ? t("Sudga da'vo ariza") : t('Stenogramma');
  return t('Advokatga ulanish');
}

export function WorkspacePanel(props: {
  ws: WS;
  history: WS[];
  onChange(k: string, v: string | undefined): void;
  onAsk(t: string): void;
  onOpen(ws: WS): void;
  onClose(): void;
  /** Jonli ovozni boshlash (vositani ovoz bilan to'ldirish) */
  onVoice?(): void;
}) {
  const { ws, history } = props;
  const Icon = ICON[ws.kind];
  const kind = ws.kind === 'guide' && ws.guide ? GUIDE_LABELS[ws.guide.lang].kind : ws.kind === 'analysis' ? ANALYSIS_LABELS[ws.analysis?.status === 'ready' && ws.analysis.lang ? ws.analysis.lang : getLang()].kind : t(KIND_LABEL[ws.kind]);
  return (
    <div className="card overflow-hidden">
      {/* Telefonda sarlavha oynaning butun kengligini oladi: katta belgi katakchasi o'rniga kichik belgi tur yorlig'i yonida turadi.
          Shunda uzun so'z ("Ogohlantirishsiz") kesilmaydi va sarlavha kamroq qator egallaydi; yopish tugmasi doim tepada, yorliq bilan bir qatorda */}
      <div className="flex items-start gap-2 border-b border-sand py-3 pr-2.5 pl-4 md:items-center md:gap-3 md:px-7 md:py-4">
        <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-2xl bg-mint text-ink md:grid">
          <Icon className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wider text-leaf">
            <Icon className="size-4 shrink-0 md:hidden" aria-hidden /> {kind}
          </p>
          {/* Uch qatorgacha; so'z qatorga sig'masa bo'linadi (kesilmaydi), qatorlar teng taqsimlanadi */}
          <h2 className="mt-0.5 line-clamp-3 font-display text-lg leading-tight font-bold text-balance wrap-anywhere md:mt-0 md:text-2xl">{titleOf(ws)}</h2>
        </div>
        <button type="button" onClick={props.onClose} aria-label={t('Yopish')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-sand">
          <X className="h-6 w-6" aria-hidden />
        </button>
      </div>
      {history.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-b border-sand px-4 py-3 md:px-7">
          {history.map((h) => {
            const HI = ICON[h.kind];
            return (
              // Uzun nom tugmani ekrandan keng qilib yubormasin: qisqartiriladi
              <button key={h.kind + h.id} type="button" onClick={() => props.onOpen(h)} className="inline-flex max-w-60 shrink-0 items-center gap-1.5 rounded-full bg-sand/70 px-3 py-1.5 text-sm font-semibold hover:bg-sand">
                <HI className="h-4 w-4 shrink-0" aria-hidden /> <span className="truncate">{titleOf(h)}</span>
              </button>
            );
          })}
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div key={ws.kind + ws.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.28 }} className="p-4 md:p-7">
          {ws.kind === 'calculator' && <CalculatorView ws={ws} onChange={props.onChange} onAsk={props.onAsk} />}
          {ws.kind === 'document' && <DocumentView ws={ws} onChange={props.onChange} onAsk={props.onAsk} onVoice={props.onVoice} />}
          {ws.kind === 'service' && <ServiceView ws={ws} />}
          {ws.kind === 'lawyer' && <LawyerView ws={ws} />}
          {ws.kind === 'guide' && <GuideView ws={ws} />}
          {ws.kind === 'analysis' && <AnalysisView ws={ws} onAsk={props.onAsk} />}
          {ws.kind === 'lab' && <LabView ws={ws} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
