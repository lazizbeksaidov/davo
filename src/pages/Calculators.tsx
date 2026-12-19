import { t } from '../i18n';
import { AlarmClock, ArrowRight, ArrowUpRight, Lock } from 'lucide-react';
import { useAccount } from '../account';
import { CALCULATORS } from '../domain/calculators';
import type { Workspace } from '../store';

const tiles: Record<string, { label: string; hint: string; order: number }> = {
  qarz_foiz: { label: 'Qarz foizi', hint: 'Kechiktirilgan qarz', order: 1 },
  davlat_boji: { label: 'Davlat boji', hint: 'Sudga ariza berish', order: 2 },
  aliment_penya: { label: 'Aliment qarzi penyasi', hint: 'Kechikkan har kun uchun 0,1%', order: 3 },
  tatil: { label: 'Ta’til', hint: 'Puli, kompensatsiya, kunlar', order: 4 },
};

const { aliment, ...others } = CALCULATORS;
const tools = Object.values(others).sort((a, b) => (tiles[a.id]?.order ?? Infinity) - (tiles[b.id]?.order ?? Infinity));

export function Calculators({ onOpen }: { onOpen(ws: Workspace): void }) {
  const open = (id: string) => onOpen({ kind: 'calculator', id, values: {} });
  const account = useAccount();

  return (
    <>
      <button
        type="button"
        onClick={() => open(aliment.id)}
        className="relative isolate flex w-full flex-col items-start overflow-hidden rounded-3xl border border-gold/25 bg-linear-to-br from-paper to-gold/25 p-4 text-left hover:border-gold"
      >
        <span className="font-display text-[1.28rem] font-bold tracking-tight">{t('Aliment miqdori')}</span>
        <span className="mt-1 w-3/5 text-[0.92rem] leading-snug text-balance">{t('Farzandlar uchun oylik to‘lov')}</span>
        <span className="on-deep mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-deep px-4 text-[0.9rem] font-bold">
          {t('Hisoblash')} <ArrowRight size={18} aria-hidden />
        </span>
        <img src="/img/cat-oila.webp" alt="" className="absolute right-0 bottom-1 -z-10 w-[43%] max-w-36" />
      </button>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {tools.map(({ id, title, category }) => (
          // Tor plitkada eng uzun so'z (ruscha «задолженности») matn joyiga sig'ishi uchun: chet bo'shlig'i biroz kichik (px-2.5),
          // nom esa 383px dan tor ekranda ozgina kichrayadi (16px dan past tushmaydi) — so'z chetdagi bo'shliqqa chiqib qolmaydi
          <button key={id} type="button" onClick={() => open(id)} className={`tint-${category} tint-glow card relative flex flex-col items-start px-2.5 py-2.5 text-left hover:border-(--tint)`}>
            {id === 'tatil' && !account?.pro && !account?.admin ? (
              <span className="on-gold absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-gold px-1.5 py-1 text-[0.78rem] leading-none font-bold">
                <Lock size={12} aria-hidden /> PRO
              </span>
            ) : (
              <ArrowUpRight aria-hidden size={20} className="absolute top-3 right-3 text-muted" />
            )}
            <span className="relative">
              <img src={`/img/cat-${category}.webp`} alt="" className="size-16 object-contain" />
              {/* Aliment rasmi ustida soat: bu — kechikkan aliment uchun hisob */}
              {id === 'aliment_penya' && (
                <span className="on-gold absolute -right-2 -bottom-1 grid size-7 place-items-center rounded-full bg-gold shadow-sm">
                  <AlarmClock size={17} strokeWidth={2.2} aria-hidden />
                </span>
              )}
            </span>
            <span className="mt-2 text-[clamp(0.9rem,4.7vw,1rem)] font-bold tracking-tight">{t(tiles[id]?.label ?? title)}</span>
            <span className="mt-1 text-[0.82rem] leading-snug text-muted">{tiles[id]?.hint && t(tiles[id].hint)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
