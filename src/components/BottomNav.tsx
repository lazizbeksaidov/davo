import { Calculator, Files, House, UserRound } from 'lucide-react';
import { UI, useLang } from '../lang';

const tabs = [
  { id: 'home', label: 'home', icon: House },
  { id: 'calculators', label: 'calc', icon: Calculator },
  { id: 'documents', label: 'docs', icon: Files },
  { id: 'profile', label: 'profile', icon: UserRound },
] as const;

export type Tab = (typeof tabs)[number]['id'];

export function BottomNav({ active, onSelect }: { active: Tab; onSelect(tab: Tab): void }) {
  const T = UI[useLang()];
  return (
    <nav aria-label="Asosiy menyu" className="sticky bottom-0 z-30 mx-auto w-full max-w-md px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="glass glass-blur grid grid-cols-4 rounded-[2rem] p-1.5">
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? 'page' : undefined}
            onClick={() => onSelect(id)}
            className={`flex min-h-[62px] flex-col items-center justify-center gap-1 rounded-full text-[clamp(13px,3.7vw,15px)] font-bold tracking-tight transition-colors ${
              active === id ? 'on-deep bg-deep shadow-sm' : 'text-ink hover:bg-mint'
            }`}
          >
            <Icon size={23} aria-hidden />
            {T[label]}
          </button>
        ))}
      </div>
    </nav>
  );
}
