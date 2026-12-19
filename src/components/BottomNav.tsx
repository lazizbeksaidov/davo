import { Calculator, Files, House, Scale, UserRound } from 'lucide-react';
import { motion } from 'motion/react';
import { UI, useLang } from '../lang';

const tabs = [
  { id: 'home', label: 'home', icon: House },
  { id: 'calculators', label: 'calc', icon: Calculator },
  { id: 'documents', label: 'docs', icon: Files },
  { id: 'lawyers', label: 'lawyers', icon: Scale },
  { id: 'profile', label: 'profile', icon: UserRound },
] as const;

export type Tab = (typeof tabs)[number]['id'];

export function BottomNav({ active, onSelect }: { active: Tab; onSelect(tab: Tab): void }) {
  const T = UI[useLang()];
  return (
    // Nomsiz: sahifadagi yagona navigatsiya — ekran o'quvchi uni o'z tilida «navigatsiya» deb o'qiydi (o'zbekcha nom rus va ingliz tilida ham o'zbekcha o'qilardi)
    <nav className="sticky bottom-0 z-30 mx-auto w-full max-w-md safe-bottom px-3 pt-2">
      <div className="glass glass-blur grid grid-cols-5 rounded-[2rem] p-1.5">
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? 'page' : undefined}
            onClick={() => onSelect(id)}
            className={`relative flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-[22px] text-[clamp(10.5px,2.95vw,13.5px)] font-bold tracking-tight transition-colors ${active === id ? 'on-deep' : 'text-ink hover:bg-mint/60'}`}
          >
            {/* Yumaloq emas, burchagi yumshoq to'rtburchak: uzun yozuv («Документы», «Documents») 360px ekranda ham to'q fon ichida qoladi */}
            {active === id && <motion.span layoutId="nav-pill" aria-hidden transition={{ type: 'spring', stiffness: 420, damping: 34 }} className="absolute inset-0 rounded-[22px] bg-linear-to-b from-deep-2 to-deep shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_8px_18px_-10px_var(--shadow)]" />}
            <Icon size={23} aria-hidden className="relative" />
            <span className="relative">{T[label]}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
