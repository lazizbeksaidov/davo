// Profil: hisob, tarif, til va ko'rinish, yordam. Matnlar uch tilda.
import { useState } from 'react';
import { ChevronRight, Crown, Languages, ScrollText, LogOut, Moon, Send, Share2, Sun, UserCog, UserRound, Zap } from 'lucide-react';
import { BOT_USERNAME, requestLogin, useAccount } from '../account';
import { ROLE_TEXT } from '../components/Onboarding';
import { LANGS, type Lang } from '../domain/lang';
import { t } from '../i18n';
import { LANG_LABEL, setLang, UI, useLang } from '../lang';
import { useRole } from '../role';
import { toggleTheme, useTheme } from '../theme';

const PRICE = "29 000 so'm";
const SITE = 'https://davo-rho.vercel.app';

const TEXT: Record<Lang, { guest: string; login: string; plan: string; free: string; freeHint: string; pro: string; proHint: string; until: (date: string) => string; upgrade: string; general: string; theme: string; who: string; help: string; how: string; terms: string; bot: string; botHint: string; share: string; shareText: string; copied: string; logout: string; foot: string }> = {
  uz: {
    guest: 'Mehmon',
    login: 'Telegram orqali kirish',
    plan: 'Tarifingiz',
    free: 'Bepul',
    freeHint: 'Jonli suhbat 3 daqiqa, hujjat tahlili qisqa',
    pro: 'Davo PRO',
    proHint: "30 daqiqa jonli suhbat, to'liq hujjat tahlili, ta'til kalkulyatori",
    until: (d) => `${d} gacha faol`,
    upgrade: 'Obuna',
    general: 'Umumiy',
    theme: 'Tungi rejim',
    who: 'Men',
    help: 'Yordam',
    how: 'Davo qanday ishlaydi',
    terms: 'Foydalanish shartlari',
    bot: 'Telegram bot',
    botHint: 'Savol, obuna va yordam',
    share: 'Ulashish',
    shareText: "Davo — huquqiy muammoingizni ayting: hisoblaydi, ariza yozadi, yo'l ko'rsatadi",
    copied: 'Havola nusxalandi',
    logout: 'Hisobdan chiqish',
    foot: "Davo ma'lumot beradi. Bu yuridik maslahat emas.",
  },
  ru: {
    guest: 'Гость',
    login: 'Войти через Telegram',
    plan: 'Ваш тариф',
    free: 'Бесплатный',
    freeHint: 'Живой разговор 3 минуты, краткий анализ документов',
    pro: 'Davo PRO',
    proHint: '30 минут живого разговора, полный анализ документов, калькулятор отпускных',
    until: (d) => `активен до ${d}`,
    upgrade: 'Подписка',
    general: 'Общее',
    theme: 'Тёмная тема',
    who: 'Я',
    help: 'Помощь',
    how: 'Как работает Davo',
    terms: 'Условия использования',
    bot: 'Telegram-бот',
    botHint: 'Вопросы, подписка и помощь',
    share: 'Поделиться',
    shareText: 'Davo — расскажите о юридической проблеме: посчитает, напишет заявление, покажет путь',
    copied: 'Ссылка скопирована',
    logout: 'Выйти из аккаунта',
    foot: 'Davo даёт справочную информацию. Это не юридическая консультация.',
  },
  en: {
    guest: 'Guest',
    login: 'Sign in with Telegram',
    plan: 'Your plan',
    free: 'Free',
    freeHint: '3 minutes of live voice, short document check',
    pro: 'Davo PRO',
    proHint: '30 minutes of live voice, full document check, vacation calculator',
    until: (d) => `active until ${d}`,
    upgrade: 'Subscribe',
    general: 'General',
    theme: 'Dark mode',
    who: 'I am',
    help: 'Help',
    how: 'How Davo works',
    terms: 'Terms of use',
    bot: 'Telegram bot',
    botHint: 'Questions, subscription and help',
    share: 'Share',
    shareText: 'Davo — tell it your legal problem: it calculates, drafts the application and shows the way',
    copied: 'Link copied',
    logout: 'Sign out',
    foot: 'Davo gives information. This is not legal advice.',
  },
};

const date = (ms: number) => new Date(ms).toLocaleDateString('ru-RU');
const row = 'flex min-h-16 w-full items-center gap-3 text-left';
const badge = 'grid size-10 shrink-0 place-items-center rounded-full bg-mint text-leaf';
const heading = 'mt-6 mb-2 px-1 text-sm font-semibold tracking-wider text-muted uppercase';

export function Profile({ onLogout, onIntro }: { onLogout(): void; onIntro(): void }) {
  const account = useAccount();
  const dark = useTheme() === 'dark';
  const lang = useLang();
  const role = useRole();
  const T = TEXT[lang];
  const [copied, setCopied] = useState(false);
  const ThemeIcon = dark ? Sun : Moon;
  const pro = !!account?.pro;

  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Davo', text: T.shareText, url: SITE });
      await navigator.clipboard.writeText(SITE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* foydalanuvchi bekor qildi */
    }
  };

  return (
    <>
      <div className="on-deep rounded-3xl bg-linear-to-br from-deep to-deep-2 p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-full bg-mint text-2xl font-bold text-ink">
            {account?.name.slice(0, 1).toUpperCase() || <UserRound aria-hidden />}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg leading-snug font-bold wrap-anywhere">{account?.name || T.guest}</h2>
            <p className="text-[0.95rem] opacity-80">{role ? ROLE_TEXT[lang][role].title : ''}</p>
          </div>
          {pro && <span className="on-gold ml-auto rounded-full bg-gold px-2.5 py-1 text-xs font-bold">PRO</span>}
        </div>
        {!account && (
          <button type="button" onClick={() => requestLogin()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-paper px-2 font-bold text-ink">
            <Send size={19} aria-hidden /> {T.login}
          </button>
        )}
      </div>

      <h2 className={heading}>{T.plan}</h2>
      <div className="card flex items-center gap-3 p-4">
        <span className={badge}>
          <Crown size={20} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-tight font-bold">{pro ? T.pro : T.free}</p>
          <p className="text-[0.95rem] leading-snug text-muted">{pro ? `${T.proHint}${account?.proUntil ? ` · ${T.until(date(account.proUntil))}` : ''}` : T.freeHint}</p>
        </div>
        {!pro && (
          <a href={`https://t.me/${BOT_USERNAME}?start=sub`} target="_blank" rel="noreferrer" className="on-deep inline-flex min-h-11 shrink-0 flex-col items-center justify-center rounded-2xl bg-deep px-3.5 text-center leading-tight font-bold">
            <span className="inline-flex items-center gap-1">
              <Zap size={16} aria-hidden /> {T.upgrade}
            </span>
            <span className="text-xs font-semibold opacity-80">{t(PRICE)}</span>
          </a>
        )}
      </div>

      <h2 className={heading}>{T.general}</h2>
      <div className="card divide-y divide-sand px-4 font-semibold">
        <div className={row}>
          <span className={badge}>
            <Languages size={20} aria-hidden />
          </span>
          {UI[lang].language}
          <div role="radiogroup" aria-label={UI[lang].language} className="ml-auto flex rounded-full bg-sand p-1">
            {LANGS.map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} title={LANG_LABEL[l].name} onClick={() => setLang(l)} className={`rounded-full px-3 text-sm font-bold ${lang === l ? 'on-deep bg-deep' : ''}`}>
                {LANG_LABEL[l].short}
              </button>
            ))}
          </div>
        </div>
        <button type="button" role="switch" aria-checked={dark} onClick={toggleTheme} className={row}>
          <span className={badge}>
            <ThemeIcon size={20} aria-hidden />
          </span>
          {T.theme}
          <span className={`ml-auto flex h-7 w-12 items-center rounded-full p-1 ${dark ? 'justify-end bg-leaf' : 'bg-sand'}`} aria-hidden>
            <span className="size-5 rounded-full bg-field shadow-sm" />
          </span>
        </button>
        <button type="button" onClick={onIntro} className={row}>
          <span className={badge}>
            <UserCog size={20} aria-hidden />
          </span>
          {T.who}
          <span className="ml-auto text-right leading-tight text-muted">{role ? ROLE_TEXT[lang][role].title : "—"}</span>
          <ChevronRight size={20} className="shrink-0 text-muted" aria-hidden />
        </button>
      </div>

      <h2 className={heading}>{T.help}</h2>
      <div className="card divide-y divide-sand px-4 font-semibold">
        <a href="/shartlar" className={row}>
          <span className={badge}>
            <ScrollText size={20} aria-hidden />
          </span>
          {T.terms}
          <ChevronRight size={20} className="ml-auto shrink-0 text-muted" aria-hidden />
        </a>
        <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer" className={row}>
          <span className={badge}>
            <Send size={20} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block leading-tight">{T.bot}</span>
            <span className="block text-sm font-normal text-muted">{T.botHint}</span>
          </span>
          <ChevronRight size={20} className="ml-auto shrink-0 text-muted" aria-hidden />
        </a>
        <button type="button" onClick={share} className={row}>
          <span className={badge}>
            <Share2 size={20} aria-hidden />
          </span>
          {copied ? T.copied : T.share}
          <ChevronRight size={20} className="ml-auto shrink-0 text-muted" aria-hidden />
        </button>
      </div>

      {account && (
        <div className="card mt-4 px-4 font-semibold">
          <button type="button" onClick={onLogout} className={`${row} text-coral`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-coral/10">
              <LogOut size={20} aria-hidden />
            </span>
            {T.logout}
          </button>
        </div>
      )}

      <p className="mt-5 mb-2 text-center text-sm text-muted">{T.foot}</p>
    </>
  );
}
