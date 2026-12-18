import { ArrowUpRight, Crown, Languages, LogOut, Moon, Send, Sun, UserRound } from 'lucide-react';
import { LANGS } from '../domain/lang';
import { LANG_LABEL, setLang, UI, useLang } from '../lang';
import { BOT_USERNAME, requestLogin, useAccount } from '../account';
import { toggleTheme, useTheme } from '../theme';

export function Profile({ onLogout }: { onLogout(): void }) {
  const account = useAccount();
  const dark = useTheme() === 'dark';
  const ThemeIcon = dark ? Sun : Moon;
  const lang = useLang();

  return (
    <>
      <h1 className="page-title">{UI[lang].profile}</h1>
      <div className="on-deep rounded-3xl bg-linear-to-br from-deep to-deep-2 p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-mint text-2xl font-bold text-ink">
            {account?.name.slice(0, 1).toUpperCase() || <UserRound aria-hidden />}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg leading-snug font-bold wrap-anywhere">{account?.name || 'Mehmon'}</h2>
            {account?.pro && <span className="on-gold mt-1 inline-block rounded-full bg-gold px-2 py-0.5 text-xs font-bold">PRO</span>}
          </div>
        </div>
        {!account && (
          <button type="button" onClick={() => requestLogin()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-paper px-2 font-bold text-ink">
            <Send size={19} aria-hidden /> Telegram orqali kirish
          </button>
        )}
      </div>
      <div className="card mt-4 divide-y divide-sand px-4 font-semibold">
        <div className="flex min-h-16 items-center gap-3">
          <Languages size={22} className="shrink-0 text-leaf" aria-hidden /> {UI[lang].language}
          <div role="radiogroup" aria-label={UI[lang].language} className="ml-auto flex rounded-full bg-sand p-1">
            {LANGS.map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} title={LANG_LABEL[l].name} onClick={() => setLang(l)} className={`rounded-full px-3 text-sm font-bold ${lang === l ? 'on-deep bg-deep' : ''}`}>
                {LANG_LABEL[l].short}
              </button>
            ))}
          </div>
        </div>
        <button type="button" role="switch" aria-checked={dark} onClick={toggleTheme} className="flex min-h-16 w-full items-center gap-3">
          <ThemeIcon size={22} className="text-leaf" aria-hidden /> Tungi rejim
          <span className={`ml-auto flex h-7 w-12 items-center rounded-full p-1 ${dark ? 'justify-end bg-leaf' : 'bg-sand'}`} aria-hidden>
            <span className="size-5 rounded-full bg-field shadow-sm" />
          </span>
        </button>
        <a href={`https://t.me/${BOT_USERNAME}?start=sub`} target="_blank" rel="noreferrer" className="flex min-h-16 items-center gap-3">
          <Crown size={22} className="text-leaf" aria-hidden /> Obuna <ArrowUpRight size={20} className="ml-auto text-muted" aria-hidden />
        </a>
        {account && (
          <button type="button" onClick={onLogout} className="flex min-h-16 w-full items-center gap-3 text-coral">
            <LogOut size={22} aria-hidden /> Hisobdan chiqish
          </button>
        )}
      </div>
    </>
  );
}
