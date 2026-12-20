// Fuqaro so'rovi: muammo qisqacha yoziladi → so'rov navbat bilan mos advokatlarga boradi, birinchi qabul qilgani yozadi.
// Ism va Telegram manzili faqat qabul qilgan advokatga ochiladi; pasport va JShShIR raqamlari brauzerdan chiqmasdan yashiriladi.
// Natija ekrani bor gapni aytadi: so'rov yuborilmagan bo'lsa (ochiq so'rov bor) — «yuborildi» demaydi va yozilgan matnni o'chirmaydi.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Hourglass, Info, LoaderCircle, MessageSquareText, Send, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { BOT_USERNAME, refreshAccount, requestLogin, useAccount } from '../../account';
import { LAW_AREAS, LAW_REGIONS } from '../../domain/lawyers';
import { t } from '../../i18n';
import { useLang } from '../../lang';
import { getRegion, setRegion as saveRegion, useRegion } from '../../region';
import { useStore } from '../../store';
import { CHAT_TEXT } from '../chat/text';
import { sendNeed } from './api';
import { clearsDraft, formRegion, keepsRegion, LEAD_BATCH, NEED_TEXT_MAX, needReady, parseDraft, type NeedDraft, type NeedOutcome } from './logic';
import { CABINET_TEXT } from './text';

// Qoralama shu oyna yopilguncha saqlanadi: kirish oynasi ochilsa yoki bo'lim almashsa ham yozilgan matn yo'qolmaydi
const DRAFT_KEY = 'davo_need_draft';
const readDraft = (): NeedDraft => {
  try {
    return parseDraft(sessionStorage.getItem(DRAFT_KEY));
  } catch {
    return {};
  }
};
const writeDraft = (d: NeedDraft) => {
  try {
    if (d.area === undefined && d.region === undefined && !d.text) sessionStorage.removeItem(DRAFT_KEY);
    else sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* saqlab bo'lmasa — qoralama faqat shu sahifada turadi */
  }
};
/** Blokning boshi ko'rinmay qolgan bo'lsa, sahifa uning boshiga suriladi (ko'rinib turgan bo'lsa sahifa qimirlamaydi) */
/** Kirgandan keyin hisob javobi shuncha kutiladi: tarmoq sekin bo'lsa so'rov «Yuborilmoqda»da osilib qolmaydi */
const ACCOUNT_WAIT_MS = 5000;
const reveal = (el: HTMLElement | null, calm: boolean) => {
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  if (top >= 0 && top < window.innerHeight * 0.4) return;
  el.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
};

type Sent = Extract<NeedOutcome, { kind: 'sent' | 'queued' | 'again' }>;

export function NeedForm({ filter, open, onOpen }: { /** Sahifadagi yo'nalish filtri: forma shu yo'nalish bilan ochiladi */ filter?: string; open: boolean; onOpen(open: boolean): void }) {
  const lang = useLang();
  const T = CABINET_TEXT[lang];
  const session = useAccount()?.session ?? null;
  // Davo bilan joriy suhbat: so'rov bilan birga ketadi, server undan advokat uchun qisqa AI xulosasi tayyorlaydi
  const [{ messages }] = useStore();
  const calm = !!useReducedMotion();
  const [saved] = useState(readDraft);
  // undefined — foydalanuvchi yo'nalishga tegmagan: sahifadagi filtr bo'yicha; null — ataylab tanlanmagan
  const [pick, setPick] = useState<string | null | undefined>(saved.area);
  // Hudud ham shunday: undefined — odam tegmagan, formada saqlangan hududi turadi (u o'zgarsa forma ham ergashadi); null — ataylab «Farqi yo'q»
  const home = useRegion();
  const [regionPick, setRegionPick] = useState<string | null | undefined>(saved.region);
  const [text, setText] = useState(saved.text ?? '');
  const [phase, setPhase] = useState<'idle' | 'login' | 'sending' | 'done'>('idle');
  const [result, setResult] = useState<Sent | null>(null);
  const [problem, setProblem] = useState<'empty' | 'busy' | 'failed' | null>(null);
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cta = useRef<HTMLButtonElement>(null);
  const okButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  /** Natija ekranidan formaga qaytilmoqda: forma chizilgach fokus uning sarlavhasiga o'tadi */
  const returning = useRef(false);
  /** Kirish kutilmoqda: undefined — yo'q; aks holda yaroqsiz chiqqan sessiya (umuman kirilmagan bo'lsa null) */
  const waiting = useRef<string | null | undefined>(undefined);

  const area = pick === undefined ? (filter ?? null) : pick;
  const region = formRegion(regionPick, home);
  // Hudud kaliti doim boradi (null — «Farqi yo'q»): aks holda server hisobdagi hududni qo'yib yuborardi
  const draft: NeedDraft = { area, region, text };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => writeDraft({ area: pick, region: regionPick, text }), [pick, regionPick, text]);

  const askLogin = (stale: string | null) => {
    waiting.current = stale;
    setPhase('login');
    requestLogin(T.need.loginReason);
  };

  const send = async (s: string) => {
    if (sending.current) return;
    sending.current = true;
    setPhase('sending');
    setProblem(null);
    // Hudud yuborish paytida o'qiladi, chizish paytidagi qoralamadan emas: kirgandan keyin hisobdagi hudud (botda tanlangan) shu orada kelgan bo'lishi mumkin
    const sent: NeedDraft = { ...draft, region: formRegion(regionPick, getRegion()), turns: messages };
    const out = await sendNeed(s, sent, lang);
    sending.current = false;
    if (!alive.current) return;
    if (out.kind === 'auth') return askLogin(s); // sessiya eskirgan: qayta kirilgach so'rov o'zi ketadi
    if (out.kind === 'busy' || out.kind === 'error') {
      setProblem(out.kind === 'busy' ? 'busy' : 'failed');
      return setPhase('idle');
    }
    setResult(out);
    setPhase('done');
    // Ochiq so'rov bor — yangisi yuborilmadi: yozilgan matn o'chirilmaydi, foydalanuvchi unga qaytishi mumkin
    if (!clearsDraft(out)) return;
    // Hududi saqlanmagan odam so'rovda hudud tanlagan bo'lsa — endi bu uning hududi (ro'yxat ham shunga qarab tartiblanadi).
    // Saqlangan hududni bitta so'rov uchun tanlangan boshqa hudud almashtirmaydi
    if (keepsRegion(sent.region, getRegion())) saveRegion(sent.region);
    setPick(undefined);
    setRegionPick(undefined);
    setText('');
  };
  const sendLatest = useRef(send);
  sendLatest.current = send;

  // Kirish tugagach (yangi sessiya paydo bo'lgach) so'rov o'zi yuboriladi: tugmani ikkinchi marta bosish shart emas.
  // Kirish hisobni saqlab, `me` ni faqat boshlab qo'yadi — hisobdagi hudud hali qurilmaga kelmagan bo'lishi mumkin. U kelmasdan yuborilsa,
  // «Farqi yo'q» (null) ketib so'rov hisobdagi hududni chetlab o'tardi, bir martalik boshqa hudud esa saqlangan hudud o'rniga yozilib qolardi
  useEffect(() => {
    if (waiting.current === undefined || !session || session === waiting.current) return;
    waiting.current = undefined;
    // Kutish paytida tugma yana bosilsa ikkinchi so'rov ketmasin
    sending.current = true;
    setPhase('sending');
    void Promise.race([refreshAccount(), new Promise((done) => setTimeout(done, ACCOUNT_WAIT_MS))]).then(() => {
      sending.current = false;
      if (alive.current) void sendLatest.current(session);
    });
  }, [session]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    if (!needReady(draft)) {
      setProblem('empty');
      field.current?.focus();
      return;
    }
    if (!session) return askLogin(null);
    void send(session);
  };

  // Ochilganda forma ko'rinadigan joyga keladi; yopilganda fokus uni ochgan tugmaga qaytadi (klaviatura va ekran o'quvchi uchun)
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    if (open) {
      reveal(root.current, calm);
      heading.current?.focus({ preventScroll: true });
    } else cta.current?.focus({ preventScroll: true });
  }, [open, calm]);
  useEffect(() => {
    if (phase === 'done') {
      // Uzun forma o'rniga qisqa natija chiqadi: sahifa pastda qolib ketmasin — natija ko'rinadigan joyga keladi
      reveal(root.current, calm);
      okButton.current?.focus({ preventScroll: true });
    } else if (phase === 'idle' && returning.current) {
      returning.current = false;
      reveal(root.current, calm);
      heading.current?.focus({ preventScroll: true });
    }
  }, [phase, calm]);

  const close = () => {
    waiting.current = undefined;
    setPhase('idle');
    setResult(null);
    setProblem(null);
    onOpen(false);
  };
  /** «Ochiq so'rov bor» ekranidan formaga qaytish: yozilgan matn joyida turibdi */
  const backToForm = () => {
    returning.current = true;
    setPhase('idle');
    setResult(null);
  };
  const edit = () => problem && setProblem(null);

  const isSending = phase === 'sending';
  const done = phase === 'done' ? result : null;
  const doneTitle = done ? (done.kind === 'sent' ? T.need.sentTitle : done.kind === 'queued' ? T.need.queuedTitle : T.need.againTitle) : '';
  const doneText = done ? (done.kind === 'sent' ? T.need.sent(done.sent) : done.kind === 'queued' ? T.need.queued : T.need.again) : '';
  const label = 'mb-1.5 flex items-baseline justify-between gap-2 text-base font-semibold';
  const hint = 'text-sm font-normal text-muted';
  // Birinchi chizishda sahifaning o'z kirish animatsiyasi ishlaydi; keyin har almashganda (tugma → forma → natija) blok yumshoq paydo bo'ladi
  const stage = !open ? 'hero' : done ? 'done' : 'form';
  const firstStage = useRef(stage);
  const moved = useRef(false);
  if (stage !== firstStage.current) moved.current = true;
  const enter = moved.current && !calm ? ({ initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.24, ease: 'easeOut' } } as const) : {};

  return (
    <section ref={root} className="scroll-mt-[calc(var(--tg-safe-area-inset-top,0px)+var(--tg-content-safe-area-inset-top,0px)+0.75rem)]">
      {/* Natija ekran o'quvchiga ham aytiladi: bu element doim sahifada turadi, matni o'zgarganda o'qiladi */}
      <p className="sr-only" role="status" aria-live="polite">
        {doneText}
      </p>

      {!open ? (
        <motion.div key="hero" {...enter} className="on-deep relative isolate overflow-hidden rounded-3xl bg-linear-to-br from-deep to-deep-2 p-5">
          <span aria-hidden className="absolute -top-12 -right-10 -z-10 size-40 rounded-full bg-current/5" />
          <span aria-hidden className="absolute -right-16 -bottom-20 -z-10 size-48 rounded-full bg-current/5" />
          <div className="flex items-center gap-3">
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-current/10">
              <MessageSquareText className="size-6" />
            </span>
            <h2 className="min-w-0 font-display text-[1.35rem] leading-tight font-bold tracking-tight text-balance">{T.need.heroTitle}</h2>
          </div>
          <p className="mt-3 text-[0.95rem] leading-snug opacity-90">{T.need.heroSub(LEAD_BATCH)}</p>
          <button ref={cta} type="button" onClick={() => onOpen(true)} className="on-gold mt-4 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-gold px-4 text-lg leading-tight font-bold focus-visible:!outline-gold">
            {T.need.open} <ArrowRight className="size-5 shrink-0" aria-hidden />
          </button>
        </motion.div>
      ) : done ? (
        <motion.div key="done" {...enter} className="card grid place-items-center gap-2 px-5 py-7 text-center">
          {/* Uch xil natija uch xil ko'rinadi: yuborildi — yashil belgi; hali hech kimga yetmadi — qum soati; yangisi yuborilmadi — sariq «i» */}
          <span aria-hidden className={`grid size-16 place-items-center rounded-full ${done.kind === 'sent' ? 'bg-mint text-leaf' : done.kind === 'again' ? 'bg-gold-soft' : 'tint-qarz tint-badge'}`}>
            {done.kind === 'sent' ? <Check className="size-8" strokeWidth={2.6} /> : done.kind === 'again' ? <Info className="size-8" /> : <Hourglass className="size-8" />}
          </span>
          <h2 className="font-display text-2xl leading-tight font-bold tracking-tight text-balance">{doneTitle}</h2>
          <p className="max-w-xs leading-snug">{doneText}</p>
          <p className="max-w-xs text-[0.9rem] leading-snug text-muted">{T.need.where(BOT_USERNAME)}</p>
          <p className="max-w-xs text-[0.9rem] leading-snug font-semibold text-leaf">{CHAT_TEXT[lang].follow}</p>
          {/* So'rovni qabul qiladigan advokatning guvohnomasini hech kim tekshirmagan: bu kelishuvdan oldin, shu yerda aytiladi */}
          <p className="mt-1 flex max-w-xs items-start gap-2 rounded-2xl bg-gold-soft px-3.5 py-3 text-left text-[0.9rem] leading-snug">
            <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> {T.need.verify}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {done.kind === 'again' && (
              <button type="button" onClick={backToForm} className="on-deep inline-flex min-h-12 items-center justify-center rounded-full bg-deep px-6 text-center leading-tight font-bold">
                {T.need.backToText}
              </button>
            )}
            <button ref={okButton} type="button" onClick={close} className="glass inline-flex min-h-12 items-center justify-center rounded-full px-7 font-bold">
              {T.need.done}
            </button>
          </div>
        </motion.div>
      ) : (
        <motion.form key="form" {...enter} onSubmit={submit} noValidate aria-labelledby="need-title" className="card grid grid-cols-1 gap-4 p-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 id="need-title" ref={heading} tabIndex={-1} className="min-w-0 flex-1 font-display text-[1.4rem] leading-tight font-bold tracking-tight">
                {T.need.title}
              </h2>
              <button type="button" onClick={close} disabled={isSending} aria-label={T.need.close} title={T.need.close} className="-my-1 -mr-1.5 grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand disabled:opacity-40">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <p className="mt-1.5 text-[0.9rem] leading-snug text-muted">{T.need.heroSub(LEAD_BATCH)}</p>
          </div>

          <div role="group" aria-labelledby="need-area">
            <p id="need-area" className={label}>
              {T.need.area} <span className={hint}>{T.need.optional}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(LAW_AREAS).map(([key, name]) => {
                const on = area === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setPick(on ? null : key);
                      edit();
                    }}
                    className={`inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-left text-[0.92rem] leading-tight font-bold transition-colors ${on ? 'on-deep border-deep bg-deep' : 'border-sand bg-field hover:border-leaf'}`}
                  >
                    {on && <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />} {name[lang]}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[0.85rem] leading-snug text-muted">{T.need.areaHint}</p>
          </div>

          <div>
            <label className="block">
              <span className={label}>
                {T.need.region} <span className={hint}>{T.need.optional}</span>
              </span>
              {/* Bo'sh qiymat — «Farqi yo'q» (null): ataylab tanlangan, keyin forma qayta ochilganda saqlangan hudud uning o'rniga qo'yilmaydi */}
              <select className="field" value={region ?? ''} aria-describedby={region ? 'need-region-hint' : undefined} onChange={(e) => setRegionPick(e.target.value || null)}>
                <option value="">{T.need.regionAny}</option>
                {LAW_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {t(r)}
                  </option>
                ))}
              </select>
            </label>
            {region && (
              <p id="need-region-hint" className="mt-2 text-[0.85rem] leading-snug text-muted">
                {T.need.regionHint}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="need-text" className={label}>
              {T.need.text}
            </label>
            <textarea
              id="need-text"
              ref={field}
              className="field min-h-32 resize-y leading-snug"
              rows={4}
              maxLength={NEED_TEXT_MAX}
              value={text}
              placeholder={T.need.placeholder}
              aria-describedby="need-count need-privacy"
              aria-invalid={problem === 'empty' || undefined}
              onChange={(e) => {
                setText(e.target.value);
                edit();
              }}
            />
            <p id="need-count" className={`mt-1 text-right text-sm tabular-nums ${text.length >= NEED_TEXT_MAX - 50 ? 'font-bold text-coral' : 'text-muted'}`}>
              {text.length} / {NEED_TEXT_MAX}
            </p>
          </div>

          <p id="need-privacy" className="flex items-start gap-2.5 rounded-2xl bg-mint px-3.5 py-3 text-[0.9rem] leading-snug">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-leaf" aria-hidden /> {T.need.privacy}
          </p>

          {problem && (
            <p role="alert" className="rounded-2xl bg-coral/10 px-3.5 py-3 leading-snug text-coral">
              {T.need[problem]}
            </p>
          )}
          {phase === 'login' && !problem && (
            <p role="status" className="rounded-2xl bg-gold-soft px-3.5 py-3 leading-snug">
              {T.need.loginNote}
            </p>
          )}

          <button type="submit" disabled={isSending} aria-busy={isSending || undefined} className="on-deep flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-4 text-lg leading-tight font-bold transition-opacity disabled:opacity-60">
            {isSending ? <LoaderCircle className="size-5 shrink-0 motion-safe:animate-spin" aria-hidden /> : <Send className="size-5 shrink-0" aria-hidden />}
            {isSending ? T.need.sending : problem === 'busy' || problem === 'failed' ? T.need.retry : T.need.submit}
          </button>

          <a href={`https://t.me/${BOT_USERNAME}?start=need${area ? `_${area}` : ''}`} target="_blank" rel="noreferrer" className="mx-auto inline-flex min-h-11 items-center text-center text-[0.9rem] leading-snug font-semibold text-leaf underline underline-offset-2">
            {T.need.viaBot}
          </a>
        </motion.form>
      )}
    </section>
  );
}
