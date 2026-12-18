// Birinchi kirish: til → Davo nima → qanday yordam beradi → siz kimsiz. Bir marta ko'rsatiladi (Profil'dan qayta ochish mumkin).
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Briefcase, Check, Languages, ListChecks, Mic, Scale, UserRound } from 'lucide-react';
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

const STEPS = 4;

export function Onboarding({ initialRole, onDone }: { initialRole?: Role; onDone(role: Role): void }) {
  const lang = useLang();
  const T = TEXT[lang];
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<Role>(initialRole ?? 'citizen');
  const last = step === STEPS - 1;
  const option = (active: boolean) =>
    `flex min-h-[4.25rem] w-full items-center gap-3.5 rounded-2xl border-2 px-4 py-3 text-left transition ${active ? 'border-leaf bg-mint/70' : 'border-sand bg-paper hover:border-leaf/50'}`;
  const tick = (active: boolean) => (
    <span className={`ml-auto grid size-7 shrink-0 place-items-center rounded-full ${active ? 'on-deep bg-deep' : 'border-2 border-sand'}`} aria-hidden>
      {active && <Check className="size-4" />}
    </span>
  );
  const badge = (Icon: typeof Mic) => (
    <span className="mx-auto grid size-24 place-items-center rounded-[1.75rem] bg-linear-to-br from-deep to-deep-2">
      <Icon className="on-deep size-11" aria-hidden />
    </span>
  );

  return (
    <div role="dialog" aria-modal aria-label={T.langTitle} className="tg-top fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-cream">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-4">
        <div className="flex gap-2" aria-hidden>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-leaf' : 'bg-sand'}`} />
          ))}
        </div>

        <div className="my-auto py-6 text-center">
          {step === 0 && (
            <>
              {badge(Languages)}
              <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{T.langTitle}</h1>
              <p className="mt-2 text-lg text-muted">{T.langSub}</p>
              <div role="radiogroup" aria-label={T.langTitle} className="mt-7 grid gap-3">
                {LANGS.map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} className={option(lang === l)}>
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sand text-sm font-bold">{LANG_LABEL[l].short}</span>
                    <span className="text-xl font-bold">{LANG_LABEL[l].name}</span>
                    {tick(lang === l)}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              {badge(Mic)}
              <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{T.whatTitle}</h1>
              <p className="mt-3 text-lg leading-relaxed text-muted">{T.whatSub}</p>
              <div className="mt-7 grid grid-cols-3 gap-2.5">
                {T.tiles.map(([n, label]) => (
                  <div key={label} className="rounded-2xl border border-sand bg-paper px-2 py-4">
                    <p className="font-display text-3xl font-bold text-leaf">{n}</p>
                    <p className="mt-1 text-sm leading-tight font-semibold">{label}</p>
                  </div>
                ))}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              {badge(ListChecks)}
              <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{T.howTitle}</h1>
              <p className="mt-3 text-lg leading-relaxed text-muted">{T.howSub}</p>
              <ul className="mt-7 grid gap-2.5 text-left">
                {T.points.map((p, i) => (
                  <li key={p} className="flex items-center gap-3 rounded-2xl border border-sand bg-paper p-4 text-lg leading-snug font-semibold">
                    <span className="on-deep grid size-9 shrink-0 place-items-center rounded-full bg-deep text-base font-bold">{i + 1}</span>
                    {p}
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === 3 && (
            <>
              {badge(UserRound)}
              <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{T.whoTitle}</h1>
              <p className="mt-2 text-lg text-muted">{T.whoSub}</p>
              <div role="radiogroup" aria-label={T.whoTitle} className="mt-7 grid gap-3">
                {ROLES.map((r) => {
                  const Icon = ROLE_ICON[r];
                  return (
                    <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)} className={option(role === r)}>
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sand">
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-lg leading-tight font-bold">{ROLE_TEXT[lang][r].title}</span>
                        <span className="block text-[0.95rem] leading-snug text-muted">{ROLE_TEXT[lang][r].hint}</span>
                      </span>
                      {tick(role === r)}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="safe-bottom">
          {last && <p className="mb-3 text-center text-sm leading-snug text-balance text-muted">{T.consent}</p>}
          <div className="flex gap-2.5">
            {step > 0 && (
              <button type="button" onClick={() => setStep(step - 1)} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-sand bg-paper px-5 text-lg font-bold">
                <ArrowLeft className="size-5" aria-hidden /> {T.back}
              </button>
            )}
            <button type="button" onClick={() => (last ? onDone(role) : setStep(step + 1))} className="on-deep inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold">
              {last ? T.start : T.next} {!last && <ArrowRight className="size-5" aria-hidden />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
