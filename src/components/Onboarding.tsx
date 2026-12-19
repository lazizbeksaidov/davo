// Birinchi kirish: til, keyin "Siz kimsiz?". Bir marta ko'rsatiladi (Profil'dan toifani o'zgartirish uchun qayta ochiladi).
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Briefcase, Check, Scale, UserRound } from 'lucide-react';
import { LANGS, type Lang } from '../domain/lang';
import { LANG_LABEL, setLang, useLang } from '../lang';

export type Role = 'citizen' | 'lawyer' | 'business';
export const ROLES: Role[] = ['citizen', 'lawyer', 'business'];
const ROLE_ICON = { citizen: UserRound, lawyer: Scale, business: Briefcase };

export const ROLE_TEXT: Record<Lang, Record<Role, { title: string; hint: string }>> = {
  uz: {
    citizen: { title: 'Fuqaro', hint: "O'z muammom bo'yicha yordam kerak" },
    lawyer: { title: 'Advokat yoki yurist', hint: 'Mijozlar bilan ishlayman' },
    business: { title: 'Tadbirkor', hint: "Biznesim bo'yicha savollarim bor" },
  },
  ru: {
    citizen: { title: 'Гражданин', hint: 'Нужна помощь по моей ситуации' },
    lawyer: { title: 'Адвокат или юрист', hint: 'Работаю с клиентами' },
    business: { title: 'Предприниматель', hint: 'Вопросы по моему бизнесу' },
  },
  en: {
    citizen: { title: 'Citizen', hint: 'I need help with my own situation' },
    lawyer: { title: 'Lawyer or advocate', hint: 'I work with clients' },
    business: { title: 'Business owner', hint: 'Questions about my business' },
  },
};

const TEXT: Record<Lang, { langTitle: string; langSub: string; whatTitle: string; whatSub: string; tiles: [string, string][]; howTitle: string; howSub: string; points: string[]; whoTitle: string; whoSub: string; next: string; back: string; start: string; consent: string }> = {
  uz: {
    langTitle: 'Tilni tanlang',
    langSub: 'Davo siz bilan shu tilda gaplashadi',
    whatTitle: 'Muammoingizni ayting',
    whatSub: "Davo — huquqiy yordamchi. O'z so'zingiz bilan ayting yoki yozing: u tushunadi va kerakli vositani ekranda o'zi ochadi.",
    tiles: [['5', 'kalkulyator'], ['5', 'ariza shabloni'], ['3', 'til']],
    howTitle: "Qadam-baqadam yo'l ko'rsatadi",
    howSub: 'Nima qilish, qayerga borish, qanday hujjat kerak — amaldagi qonun asosida.',
    points: ['Hisoblaydi: aliment, qarz foizi, davlat boji', "Ariza yozadi: suhbat davomida o'zi to'ldiradi", "Qo'llanma beradi: lex.uz manbasi bilan"],
    whoTitle: 'Siz kimsiz?',
    whoSub: 'Davo sizga mos yordam berishi uchun',
    next: 'Keyingisi',
    back: 'Orqaga',
    start: 'Boshlash',
    consent: "Bu ma'lumot uchun, yuridik maslahat emas. Savollaringiz javob tayyorlash uchun AI xizmatiga yuboriladi.",
  },
  ru: {
    langTitle: 'Выберите язык',
    langSub: 'Davo будет говорить с вами на этом языке',
    whatTitle: 'Расскажите о проблеме',
    whatSub: 'Davo — юридический помощник. Скажите или напишите своими словами: он поймёт и сам откроет нужный инструмент на экране.',
    tiles: [['5', 'калькуляторов'], ['5', 'шаблонов заявлений'], ['3', 'языка']],
    howTitle: 'Покажет путь по шагам',
    howSub: 'Что делать, куда идти, какие документы нужны — по действующему закону.',
    points: ['Считает: алименты, проценты по долгу, госпошлину', 'Пишет заявление: заполняет его в ходе разговора', 'Даёт инструкцию: с источником на lex.uz'],
    whoTitle: 'Кто вы?',
    whoSub: 'Чтобы Davo помогал именно вам',
    next: 'Далее',
    back: 'Назад',
    start: 'Начать',
    consent: 'Это справочная информация, а не юридическая консультация. Ваши вопросы отправляются в AI-сервис для подготовки ответа.',
  },
  en: {
    langTitle: 'Choose your language',
    langSub: 'Davo will talk to you in this language',
    whatTitle: 'Tell us your problem',
    whatSub: 'Davo is a legal assistant. Say it or type it in your own words: it understands and opens the right tool on screen.',
    tiles: [['5', 'calculators'], ['5', 'document templates'], ['3', 'languages']],
    howTitle: 'It shows the way step by step',
    howSub: 'What to do, where to go, which documents you need — based on the law in force.',
    points: ['Calculates: alimony, interest on debt, court fee', 'Drafts the application: fills it in as you talk', 'Gives a guide: with a lex.uz source'],
    whoTitle: 'Who are you?',
    whoSub: 'So Davo can help you the right way',
    next: 'Next',
    back: 'Back',
    start: 'Start',
    consent: 'This is information, not legal advice. Your questions are sent to an AI service to prepare the answer.',
  },
};

const TERMS_LINK: Record<Lang, string> = { uz: 'Foydalanish shartlari', ru: 'Условия использования', en: 'Terms of use' };

const STEPS = 2; // til, keyin toifa — tanishtiruv ekranlari olib tashlangan: foydalanuvchi tezroq ishga kirishadi

const SAMPLE = {
  uz: { example: 'Misol', currency: "so'm", amount: 'Talab summasi', steps: ['Hisob', 'Ariza', 'Sud'] },
  ru: { example: 'Пример', currency: 'сум', amount: 'Сумма требования', steps: ['Расчёт', 'Заявление', 'Суд'] },
  en: { example: 'Example', currency: 'UZS', amount: 'Claim amount', steps: ['Calculate', 'Apply', 'Court'] },
};

function VoiceMark() {
  const bars = [6, 10, 17, 9, 22, 34, 20, 12, 26, 46, 61, 36, 18, 31, 23, 10];
  const wave = bars.map((height, i) => (
    <span key={i} className="w-[3px] rounded-full bg-leaf" style={{ height, opacity: (i + 3) / 22 }} />
  ));
  return (
    <div aria-hidden className="mb-6 flex items-center justify-center gap-4">
      <div className="flex items-center gap-[3px]">{wave}</div>
      <img src="/img/logo.webp" alt="" className="size-[clamp(68px,10dvh,88px)] drop-shadow-xl" />
      <div className="flex -scale-x-100 items-center gap-[3px]">{wave}</div>
    </div>
  );
}

function Choice({ active, onSelect, code, role, lang }: {
  active: boolean;
  onSelect(): void;
  lang: Lang;
} & ({ code: Lang; role?: never } | { role: Role; code?: never })) {
  const Icon = role && ROLE_ICON[role];
  const label = role ? ROLE_TEXT[lang][role] : LANG_LABEL[code];

  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      tabIndex={active ? 0 : -1}
      onClick={onSelect}
      className={`intro-choice flex w-full items-center gap-3 rounded-[24px] border px-3.5 py-3 text-left ${active ? 'on-deep' : ''} ${role ? 'min-h-[100px]' : 'min-h-[84px]'}`}
    >
      <span aria-hidden className={`grid size-[50px] shrink-0 place-items-center ${active ? 'bg-current/10' : 'bg-mint text-leaf'} ${role ? 'rounded-full' : 'rounded-[16px] rounded-bl-[5px]'}`}>
        {Icon ? <Icon size={26} strokeWidth={1.8} /> : code && <span className="text-[17px] font-extrabold">{LANG_LABEL[code].short}</span>}
      </span>
      <span className="min-w-0 flex-1">
        {'hint' in label ? (
          <>
            {/* 360px dan tor ekranda sarlavha biroz kichrayadi: ruscha «Предприниматель» o'ngdagi doirachaga kirib ketmaydi */}
            <span className="block text-[clamp(16.5px,5.3vw,19px)] leading-tight font-extrabold tracking-tight">{label.title}</span>
            <span className={`mt-1 block text-[15px] leading-snug text-balance ${active ? 'opacity-90' : 'text-muted'}`}>{label.hint}</span>
          </>
        ) : (
          <span lang={code} className="text-[22px] leading-tight font-bold tracking-tight">{label.name}</span>
        )}
      </span>
      <span aria-hidden className={`grid size-[26px] shrink-0 place-items-center rounded-full ${active ? 'on-gold bg-gold' : 'border-2 border-muted/35'}`}>
        {active && <Check size={17} strokeWidth={3} />}
      </span>
    </button>
  );
}

// Radioguruhda bitta Tab bekati bor. Strelkalar ham tugmadagi tanlovni ishga tushiradi.
function navigate(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key === 'Tab') {
    const controls = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([tabindex="-1"])');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (event.target === first || event.target === event.currentTarget)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
    return;
  }

  const radio = (event.target as HTMLElement).closest('button[role=radio]');
  if (!radio) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]'));
  const index = buttons.findIndex((b) => b === radio);
  let next: number;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown': next = (index + 1) % buttons.length; break;
    case 'ArrowLeft':
    case 'ArrowUp': next = (index + buttons.length - 1) % buttons.length; break;
    case 'Home': next = 0; break;
    case 'End': next = buttons.length - 1; break;
    default: return;
  }
  event.preventDefault();
  buttons[next].focus();
  buttons[next].click();
}

export function Onboarding({ initialRole, onDone }: { initialRole?: Role; onDone(role: Role): void }) {
  const lang = useLang();
  const T = TEXT[lang];
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<Role>(initialRole ?? 'citizen');
  const last = step === STEPS - 1;
  const title = [T.langTitle, T.whoTitle][step];
  const subtitle = [T.langSub, T.whoSub][step];
  const dialog = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    dialog.current?.focus({ preventScroll: true });
  }, [step]);

  return (
    <div
      ref={dialog}
      lang={lang}
      role="dialog"
      aria-modal
      aria-labelledby="intro-title"
      tabIndex={-1}
      onKeyDown={navigate}
      className="tg-top intro-screen fixed inset-0 z-[60] flex flex-col overflow-hidden bg-cream text-ink focus-visible:outline-none"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[468px] flex-1 flex-col">
        <div aria-hidden className="flex shrink-0 gap-2 px-4 pt-[clamp(14px,3dvh,28px)] pb-2.5">
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-[5px] flex-1 rounded-full ${i <= step ? 'bg-leaf' : 'bg-sand'}`} />
          ))}
        </div>

        <motion.section
          key={step}
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0 : 0.24, ease: 'easeOut' }}
          className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-4 text-center [container-type:size]"
        >
          <div className="intro-content my-auto shrink-0 py-3">
            {step === 0 && <VoiceMark />}
            <h1 id="intro-title" className={`font-display leading-[1.1] font-bold tracking-tight text-balance text-[clamp(36px,10vw,42px)]`}>
              {title}
            </h1>
            <p className="mx-auto mt-2.5 max-w-[390px] text-[17px] leading-[1.45] text-balance text-muted">{subtitle}</p>

            {step === 0 && (
              <div role="radiogroup" aria-label={T.langTitle} className="mt-7 grid gap-3">
                {LANGS.map((l) => (
                  <Choice key={l} lang={lang} code={l} active={lang === l} onSelect={() => setLang(l)} />
                ))}
              </div>
            )}

            {last && (
              <>
                <div role="radiogroup" aria-label={T.whoTitle} className="mt-6 grid gap-3">
                  {ROLES.map((r) => (
                    <Choice key={r} lang={lang} role={r} active={role === r} onSelect={() => setRole(r)} />
                  ))}
                </div>
                <p className="mt-5 text-[14px] leading-[1.5] text-balance text-muted">
                  {T.consent}{' '}
                  {/* py va manfiy chet: havolaning bosiladigan joyi 44px dan baland, matn qatorlari esa joyidan siljimaydi */}
                  <a href="/shartlar" target="_blank" rel="noreferrer" className="-my-3 inline-block py-3 font-semibold text-leaf underline underline-offset-2">
                    {TERMS_LINK[lang]}
                  </a>
                </p>
              </>
            )}
          </div>
        </motion.section>

        <div className="safe-bottom flex shrink-0 gap-2.5 px-4 pt-2.5">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className="inline-flex min-h-[60px] items-center justify-center gap-1.5 rounded-[20px] border border-sand bg-paper px-3.5 text-[17px] font-bold hover:border-leaf">
              <ArrowLeft size={19} aria-hidden /> {T.back}
            </button>
          )}
          <button
            type="button"
            onClick={() => (last ? onDone(role) : setStep(step + 1))}
            className="on-deep inline-flex min-h-[60px] flex-1 items-center justify-center gap-2.5 rounded-[20px] bg-deep px-3 text-[19px] font-bold shadow-lg shadow-deep/15 hover:bg-deep-2"
          >
            {last ? T.start : T.next} {!last && <ArrowRight size={22} aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  );
}
