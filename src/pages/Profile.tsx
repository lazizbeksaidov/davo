// Profil: hisob, tarif, til va ko'rinish, hudud, yordam. Matnlar uch tilda.
import { useState } from 'react';
import { CalendarCheck, Check, ChevronRight, Crown, Languages, MapPin, ScrollText, LogOut, Moon, Send, Share2, Sun, UserCog, UserRound, Zap } from 'lucide-react';
import { BOT_USERNAME, requestLogin, useAccount } from '../account';
import { initialOf } from '../components/cabinet/logic';
import { ROLE_TEXT } from '../components/Onboarding';
import { RegionPicker } from '../components/RegionPicker';
import { LANGS, type Lang } from '../domain/lang';
import { t } from '../i18n';
import { LANG_LABEL, setLang, UI, useLang } from '../lang';
import { useRegion } from '../region';
import { useRole } from '../role';
import { toggleTheme, useTheme } from '../theme';

/** Obuna narxi. Serverdagi SUB_PRICE bilan bir xil bo'lishi shart — tests/miniapp.test.ts solishtiradi */
export const PRICE = "29 000 so'm";
const SITE = 'https://davoai.uz';

// Tarif kartasidagi sonlar (2 va 15 daqiqa) serverdagi QUOTA dan: tests/miniapp.test.ts uch tilda solishtiradi.
// freeList/proList — kartadagi qisqa qatorlar; proHint — bepul tarifdagi odamga PRO nima berishini aytadigan bitta gap;
// region/regionNone — «Hududim» qatori (hudud tanlash oynasini ochadi)
export const PROFILE_TEXT: Record<Lang, { guest: string; login: string; plan: string; current: string; free: string; freeList: string[]; pro: string; proHint: string; proList: string[]; until: (date: string) => string; upgrade: string; general: string; theme: string; who: string; region: string; regionNone: string; help: string; how: string; terms: string; bot: string; botHint: string; share: string; shareText: string; copied: string; logout: string; foot: string }> = {
  uz: {
    guest: 'Mehmon',
    login: 'Telegram orqali kirish',
    plan: 'Tarifingiz',
    current: 'Joriy tarifingiz',
    free: 'Bepul',
    freeList: ['2 daqiqa jonli suhbat', 'Qisqa hujjat tahlili'],
    pro: 'Davo PRO',
    proHint: "15 daqiqa jonli suhbat, to'liq hujjat tahlili, ta'til kalkulyatori",
    proList: ['15 daqiqa jonli suhbat', "To'liq hujjat tahlili", "Ta'til kalkulyatori"],
    until: (d) => `${d} gacha faol`,
    upgrade: 'Obuna',
    general: 'Umumiy',
    theme: 'Tungi rejim',
    who: 'Men',
    region: 'Hududim',
    regionNone: 'Tanlanmagan',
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
    current: 'Ваш текущий тариф',
    free: 'Бесплатный',
    freeList: ['2 минуты живого разговора', 'Краткий анализ документов'],
    pro: 'Davo PRO',
    proHint: '15 минут живого разговора, полный анализ документов, калькулятор отпускных',
    proList: ['15 минут живого разговора', 'Полный анализ документов', 'Калькулятор отпускных'],
    until: (d) => `Активен до ${d}`,
    upgrade: 'Подписка',
    general: 'Общее',
    theme: 'Тёмная тема',
    who: 'Я',
    region: 'Мой регион',
    regionNone: 'Не выбран',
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
    current: 'Your current plan',
    free: 'Free',
    freeList: ['2 minutes of live voice', 'Short document check'],
    pro: 'Davo PRO',
    proHint: '15 minutes of live voice, full document check, vacation calculator',
    proList: ['15 minutes of live voice', 'Full document check', 'Vacation calculator'],
    until: (d) => `Active until ${d}`,
    upgrade: 'Subscribe',
    general: 'General',
    theme: 'Dark mode',
    who: 'I am',
    region: 'My region',
    regionNone: 'Not chosen',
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

// Inglizchada «05.01.2027» 1-may deb o'qilishi mumkin: oy nomi bilan yoziladi («5 January 2027»)
const date = (ms: number, lang: Lang) => new Date(ms).toLocaleDateString(lang === 'en' ? 'en-GB' : 'ru-RU', lang === 'en' ? { day: 'numeric', month: 'long', year: 'numeric' } : undefined);
// py: ikki qatorli yozuv (ruscha izoh tor ekranda bo'linadi) ajratuvchi chiziqqa tegib qolmaydi; bir qatorli qator balandligi o'zgarmaydi
const row = 'flex min-h-16 w-full items-center gap-3 py-2 text-left';
const badge = 'grid size-10 shrink-0 place-items-center rounded-full bg-mint text-leaf';
const heading = 'mt-6 mb-2 px-1 text-sm font-semibold tracking-wider text-muted uppercase';

export function Profile({ onLogout, onIntro }: { onLogout(): void; onIntro(): void }) {
  const account = useAccount();
  const dark = useTheme() === 'dark';
  const lang = useLang();
  const role = useRole();
  const region = useRegion();
  const T = PROFILE_TEXT[lang];
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);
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
          {/* Bosh harf butun belgi bo'yicha olinadi: emoji bilan boshlangan ism yarmidan kesilib, buzuq belgi chiqmaydi */}
          <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-mint text-2xl font-bold text-ink">
            {initialOf(account?.name ?? '') || <UserRound />}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg leading-snug font-bold wrap-anywhere">{account?.name || T.guest}</h2>
            {/* PRO belgisi toifa yonida: ism qatorining o'ng chetida turganda ikki so'zli oddiy ism ham ikki qatorga bo'linardi */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.95rem]">
              <span className="opacity-80">{role ? ROLE_TEXT[lang][role].title : ''}</span>
              {pro && <span className="on-gold rounded-full bg-gold px-2 py-1 text-[0.8rem] leading-none font-bold">PRO</span>}
            </p>
          </div>
        </div>
        {!account && (
          // To'q fon ustida odatiy (to'q) fokus halqasi ko'rinmaydi — shu tugmada oltin halqa
          <button type="button" onClick={() => requestLogin()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-paper px-2 font-bold text-ink focus-visible:!outline-gold">
            <Send size={19} aria-hidden /> {T.login}
          </button>
        )}
      </div>

      <h2 className={heading}>{T.plan}</h2>
      {/* Tarif nomi, ichidagi narsalar va obuna tugmasi ustma-ust, har biri to'liq enida:
          yonma-yon turganda matn tor ustunga siqilib, uch qatorga bo'linardi */}
      <div className="card p-4">
        <div className="flex items-center gap-3">
          <span className={pro ? 'on-gold grid size-10 shrink-0 place-items-center rounded-full bg-gold' : badge}>
            <Crown size={20} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-lg leading-tight font-bold">{pro ? T.pro : T.free}</p>
            <p className="mt-0.5 text-sm leading-snug text-muted">{T.current}</p>
          </div>
        </div>
        {pro && !!account?.proUntil && (
          <p className="mt-3.5 flex items-center gap-2.5 rounded-2xl bg-mint px-3.5 py-2.5 text-[0.95rem] leading-snug font-semibold">
            <CalendarCheck size={19} className="shrink-0 text-leaf" aria-hidden /> {T.until(date(account.proUntil, lang))}
          </p>
        )}
        <ul role="list" className="mt-3.5 grid grid-cols-1 gap-2 text-[0.95rem] leading-snug">
          {(pro ? T.proList : T.freeList).map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <Check size={18} strokeWidth={2.6} className="mt-[0.12em] shrink-0 text-leaf" aria-hidden /> {line}
            </li>
          ))}
        </ul>
        {!pro && (
          <>
            {/* Tugma nima berishini aytadigan bitta gap: sonlar PRO egasi ko'radigan ro'yxatdagi bilan bir xil */}
            <p className="mt-4 rounded-2xl bg-gold/15 px-3.5 py-3 text-[0.92rem] leading-snug text-pretty">
              <span className="on-gold mr-2 inline-block rounded-full bg-gold px-2 py-0.5 align-[0.08em] text-[0.78rem] leading-tight font-bold tracking-wide">PRO</span>
              {T.proHint}
            </p>
            <a href={`https://t.me/${BOT_USERNAME}?start=sub`} target="_blank" rel="noreferrer" className="on-deep mt-3 flex min-h-13 w-full items-center justify-center rounded-2xl bg-deep px-3 py-2 text-center text-[1.05rem] leading-tight font-bold">
              {/* Belgi matn bilan bir qatorda oqadi, narx esa bo'linmaydi: tor ekranda «29 000 so'm» butunligicha ikkinchi qatorga o'tadi */}
              <span>
                <Zap size={19} className="mr-2 inline-block align-[-0.18em]" aria-hidden />
                {T.upgrade} — <span className="whitespace-nowrap">{t(PRICE)}</span>
              </span>
            </a>
          </>
        )}
      </div>

      <h2 className={heading}>{T.general}</h2>
      <div className="card divide-y divide-sand px-4 font-semibold">
        {/* Inglizcha «Language» yozuvi bilan uch tugma qatorga sig'may, kartochka chetiga chiqib ketardi: tugmalar ixchamroq (baribir 44px),
            yozuv bilan almashtirgich orasi torayishi mumkin, undan ham tor ekranda almashtirgich keyingi qatorga tushadi */}
        <div className={`${row} flex-wrap`}>
          <span className={badge}>
            <Languages size={20} aria-hidden />
          </span>
          <span className="-mr-2">{UI[lang].language}</span>
          <div role="radiogroup" aria-label={UI[lang].language} className="ml-auto flex shrink-0 rounded-full bg-sand p-1">
            {LANGS.map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} title={LANG_LABEL[l].name} onClick={() => setLang(l)} className={`rounded-full px-2 text-sm font-bold ${lang === l ? 'on-deep bg-deep' : ''}`}>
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
        {/* Hudud kirishda so'ralmaydi (advokat kerak bo'lganda so'raladi): bu yerda ko'rinadi va o'zgartiriladi.
            Nomi yorliq ostida (bot qatoridagi kabi): «Ташкентская область» tor ekranda yorliq yonida sig'may, so'z o'rtasidan bo'linardi */}
        <button type="button" aria-haspopup="dialog" onClick={() => setPicking(true)} className={row}>
          <span className={badge}>
            <MapPin size={20} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block leading-tight">{T.region}</span>
            <span className="block text-sm font-normal text-muted">{region ? t(region) : T.regionNone}</span>
          </span>
          <ChevronRight size={20} className="ml-auto shrink-0 text-muted" aria-hidden />
        </button>
      </div>
      <RegionPicker open={picking} onClose={() => setPicking(false)} />

      <h2 className={heading}>{T.help}</h2>
      <div className="card divide-y divide-sand px-4 font-semibold">
        {/* Yangi oynada ochiladi (Onboarding'dagi kabi): qaytganda ilova va yozilgan qoralama joyida qoladi */}
        <a href="/shartlar" target="_blank" rel="noreferrer" className={row}>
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

      <p className="mt-5 mb-2 text-center text-sm text-balance text-muted">{T.foot}</p>
    </>
  );
}
