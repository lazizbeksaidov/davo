// Advokat kabineti (faqat tasdiqlangan advokatga ochiladi): profil, uchta son va kelgan so'rovlar.
// Ro'yxat 2 daqiqada bir marta o'zi yangilanadi — faqat sahifa ko'rinib turganda va advokat ekranga tegib turganda:
// har yangilanish bazadan o'nlab hujjat o'qiydi, bepul rejadagi kunlik o'qishlar tugasa esa bot ham to'xtaydi.
// Yangi so'rovni bot baribir o'zi yuboradi, shuning uchun tez-tez yangilash shart emas.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BadgeCheck, BellRing, CheckCheck, ChevronDown, Clock, EyeOff, Inbox, Lock, RefreshCw, Send, WifiOff, type LucideIcon } from 'lucide-react';
import { requestLogin } from '../../account';
import { LAW_AREAS } from '../../domain/lawyers';
import { t } from '../../i18n';
import { useLang } from '../../lang';
import type { Cabinet as CabinetData } from '../../server/leads';
import { loadCabinet, takeLead } from './api';
import { LeadCard } from './LeadCard';
import { ago, applyTake, IDLE_MS, initialOf, LEAD_BATCH, noteText, refreshDue, reloadsAfterTake, type LeadNote } from './logic';
import { CABINET_TEXT, type CabinetText } from './text';
import { ProfileStatus, RegistryMark } from './Verification';

/** Yangilash vaqti kelgan-kelmagani shuncha vaqtda bir tekshiriladi (faqat ikki vaqtni solishtirish — tarmoq so'rovi emas) */
const CHECK_MS = 15_000;
/** Uzoq tanaffusdan keyingi birinchi harakatdan so'ng ro'yxat shuncha kutib yangilanadi: o'sha harakat «Qabul qilaman» bo'lsa, ortiqcha so'rov ketmaydi */
const WAKE_MS = 800;

export function Cabinet({ session, onDenied, onChat }: { session: string; onDenied(): void; /** Qabul qilingan so'rov bo'yicha Davo ichidagi yozishmani ochadi */ onChat?(id: string): void }) {
  const lang = useLang();
  const T = CABINET_TEXT[lang];
  const [cab, setCab] = useState<CabinetData | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'auth'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  /** Oxirgi yangilash o'tmadi: ekranda oldingi ma'lumot turibdi */
  const [stale, setStale] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  const [taking, setTaking] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; kind: LeadNote } | null>(null);
  const seq = useRef(0);
  const inFlight = useRef(0);
  const lastTry = useRef(0);
  /** Advokat ekranga oxirgi marta tekkan vaqt (bosish, surish, klaviatura); kabinetni ochishning o'zi ham harakat */
  const lastActive = useRef(Date.now());
  const takingNow = useRef(false);
  /** Sessiya eskirgan: qayta kirilmaguncha avtomatik so'rov yuborilmaydi */
  const paused = useRef(false);
  const alive = useRef(true);
  // onDenied har chizishda yangi funksiya bo'lib kelishi mumkin: yuklash shu sabab qayta boshlanmasin
  const denied = useRef(onDenied);
  denied.current = onDenied;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** manual — foydalanuvchi «Yangilash»ni bosdi (tugma aylanadi); avtomatik yangilanish jim o'tadi */
  const load = useCallback(
    async (manual: boolean) => {
      const mine = ++seq.current;
      inFlight.current++;
      if (manual) setRefreshing(true);
      const out = await loadCabinet(session);
      inFlight.current--;
      lastTry.current = Date.now();
      if (!alive.current || mine !== seq.current) return; // yangiroq so'rov ketgan yoki shu orada so'rov qabul qilingan
      setRefreshing(false);
      if (out.kind === 'ok') {
        setCab(out.cabinet);
        setPhase('ready');
        setStale(false);
        setLoadedAt(Date.now());
      } else if (out.kind === 'denied') denied.current();
      else if (out.kind === 'auth') {
        paused.current = true;
        setPhase('auth');
      } else {
        setStale(true);
        setPhase((p) => (p === 'ready' ? p : 'error'));
      }
    },
    [session],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Avtomatik yangilanish: sahifa ko'rinib turganda 2 daqiqada bir marta (orqa fondan qaytganda — vaqti kelgan bo'lsa darhol).
  // 10 daqiqa ekranga tegilmasa to'xtaydi va keyingi harakatda davom etadi; «Yangilash» tugmasi har doim ishlaydi.
  useEffect(() => {
    const tick = () => {
      if (paused.current || takingNow.current || inFlight.current) return;
      if (refreshDue({ now: Date.now(), lastTry: lastTry.current, lastActive: lastActive.current, visible: document.visibilityState === 'visible' })) void load(false);
    };
    let wake: ReturnType<typeof setTimeout> | undefined;
    const active = () => {
      const now = Date.now();
      const wasIdle = now - lastActive.current >= IDLE_MS;
      lastActive.current = now;
      if (!wasIdle) return;
      clearTimeout(wake);
      wake = setTimeout(tick, WAKE_MS);
    };
    const id = setInterval(tick, CHECK_MS);
    document.addEventListener('visibilitychange', tick);
    // capture: surish hodisasi yuqoriga ko'tarilmaydi; passive: tinglovchi surishni sekinlashtirmaydi
    const opts = { capture: true, passive: true } as const;
    const kinds = ['pointerdown', 'keydown', 'scroll'] as const;
    for (const kind of kinds) document.addEventListener(kind, active, opts);
    return () => {
      clearInterval(id);
      clearTimeout(wake);
      document.removeEventListener('visibilitychange', tick);
      for (const kind of kinds) document.removeEventListener(kind, active, opts);
    };
  }, [load]);

  const take = async (id: string) => {
    if (takingNow.current) return;
    takingNow.current = true;
    seq.current++; // yo'ldagi yangilanish javobi qabul qilingan so'rovni eski holatiga qaytarib qo'ymasin
    setTaking(id);
    setNote(null);
    const out = await takeLead(session, id);
    takingNow.current = false;
    if (!alive.current) return;
    setTaking(null);
    setRefreshing(false);
    if (out.kind === 'not_lawyer') return denied.current();
    if (out.kind === 'auth') {
      paused.current = true;
      return setPhase('auth');
    }
    setCab((old) => (old ? applyTake(old, id, out) : old));
    setNote({ id, kind: out.kind });
    if (reloadsAfterTake(out.kind)) void load(false); // sonlar va mijoz kontakti serverdagi holat bilan tenglashadi
  };

  if (phase === 'loading') return <CabinetSkeleton label={T.cab.loading} />;
  if (phase === 'auth')
    return (
      <Notice icon={Lock} tone="bg-gold-soft" title={T.cab.authTitle} text={T.cab.auth}>
        <button type="button" onClick={() => requestLogin(T.cab.loginReason)} className="on-deep mt-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-center leading-tight font-bold">
          <Send className="size-5 shrink-0" aria-hidden /> {T.login}
        </button>
      </Notice>
    );
  if (phase === 'error' || !cab)
    return (
      <Notice icon={WifiOff} tone="bg-coral/10 text-coral" title={T.cab.failedTitle} text={T.cab.failed}>
        <button type="button" onClick={() => void load(true)} disabled={refreshing} className="on-deep mt-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 leading-tight font-bold disabled:opacity-60">
          <RefreshCw className={`size-5 shrink-0 ${refreshing ? 'motion-safe:animate-spin' : ''}`} aria-hidden /> {T.cab.retry}
        </button>
      </Notice>
    );

  const now = Date.now();
  const locale = lang === 'en' ? 'en-GB' : 'ru-RU';
  const exact = (at: number) => new Date(at).toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const when = (at: number) => {
    const a = ago(at, now);
    return a.unit === 'now' ? T.ago.now : a.unit === 'date' ? new Date(at).toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) : T.ago[a.unit](a.n);
  };
  const p = cab.profile;
  const tiles: { key: string; icon: LucideIcon; tint: string; value: number; label: string }[] = [
    { key: 'received', icon: Inbox, tint: 'tint-mehnat', value: cab.stats.received, label: T.cab.stats.received },
    { key: 'taken', icon: CheckCheck, tint: '', value: cab.stats.taken, label: T.cab.stats.taken },
    { key: 'open', icon: Clock, tint: 'tint-qarz', value: cab.stats.open, label: T.cab.stats.open },
  ];
  const firstNew = cab.leads.find((l) => l.state === 'new')?.id;
  // Xabar o'z so'rovi ostida chiqadi; so'rov ro'yxatdan chiqib ketgan bo'lsa (o'chirilgan) — ro'yxat tepasida
  const orphan = note && !cab.leads.some((l) => l.id === note.id) ? note.kind : null;

  return (
    <div className="rise grid grid-cols-1 gap-3.5">
      {/* Ekran o'quvchi uchun: qabul qilish natijasi darhol aytiladi (ko'rinadigan matn so'rovning o'zida) */}
      <p className="sr-only" role="status" aria-live="polite">
        {note ? noteText(note.kind, T.cab) : ''}
      </p>

      <section className="on-deep rounded-3xl bg-linear-to-br from-deep to-deep-2 p-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-mint text-2xl font-bold text-ink">
            {initialOf(p.name)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-snug font-bold wrap-anywhere">{p.name}</h2>
            <p className="text-[0.92rem] leading-snug opacity-85 wrap-anywhere">
              {LAW_AREAS[p.area]?.[lang] ?? p.area}
              {p.region ? ` · ${t(p.region)}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            aria-label={T.cab.refresh}
            title={T.cab.refresh}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-current/10 transition-opacity focus-visible:!outline-current disabled:opacity-60"
          >
            <RefreshCw className={`size-5 ${refreshing ? 'motion-safe:animate-spin' : ''}`} aria-hidden />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {/* Yashirin profil «Ro'yxatda» deb ko'rsatilmaydi: fuqarolar uni ko'rmaydi va so'rov kelmaydi */}
          {p.hidden && !p.verified ? (
            <span className="inline-flex min-h-7 items-center gap-1 rounded-full bg-gold-soft px-2.5 text-[0.85rem] leading-none font-bold text-ink">
              <EyeOff className="size-3.5" aria-hidden /> {T.cab.hiddenPill}
            </span>
          ) : (
            <span className="inline-flex min-h-7 items-center gap-1 rounded-full bg-mint px-2.5 text-[0.85rem] leading-none font-bold text-ink">
              <BadgeCheck className="size-3.5 text-leaf" aria-hidden /> {T.cab.listed}
            </span>
          )}
          {p.verified && <RegistryMark label={T.mark} className="bg-mint text-ink [&>svg]:text-leaf" />}
          {p.username && <span className="min-w-0 text-[0.85rem] opacity-85 wrap-anywhere">@{p.username}</span>}
          {loadedAt > 0 && <span className="ml-auto text-[0.85rem] opacity-85 tabular-nums">{T.cab.updated(new Date(loadedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))}</span>}
        </div>
        {/* Ro'yxat kamdan-kam yangilanadi: advokat yangi so'rovni o'tkazib yubormasligini bilsin.
            Yashirin profilga so'rov kelmaydi — unga bu va'da berilmaydi (pastdagi blok nima qilishni aytadi) */}
        {!p.hidden && (
          <p className="mt-2 flex items-start gap-1.5 text-[0.85rem] leading-snug opacity-85">
            <BellRing className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {T.cab.pushNote}
          </p>
        )}
      </section>

      <ProfileStatus profile={p} T={T.cab} lang={lang} />

      <ul aria-label={T.cab.statsLabel} className="grid grid-cols-3 gap-2.5">
        {tiles.map(({ key, icon: Icon, tint, value, label }) => (
          <li key={key} className={`${tint} card min-w-0 px-3 py-3`}>
            <span aria-hidden className="tint-badge grid size-8 place-items-center rounded-xl">
              <Icon className="size-[1.05rem]" />
            </span>
            <p className="mt-2 font-display text-[1.75rem] leading-none font-bold tabular-nums">{value}</p>
            <p className="mt-1 text-[0.82rem] leading-tight text-muted">{label}</p>
          </li>
        ))}
      </ul>

      <h2 className="mt-1 px-1 font-display text-xl leading-tight font-bold tracking-tight">{T.cab.requests}</h2>
      {stale && <p className="rounded-2xl bg-gold-soft px-3.5 py-2.5 text-[0.92rem] leading-snug">{T.cab.stale}</p>}
      {orphan && <p className="rounded-2xl bg-gold-soft px-3.5 py-2.5 text-[0.92rem] leading-snug">{noteText(orphan, T.cab)}</p>}

      {cab.leads.length ? (
        <>
          <ul className="grid grid-cols-1 gap-2.5">
            {cab.leads.map((lead) => (
              <LeadCard key={lead.id} lead={lead} T={T.cab} lang={lang} when={when} exact={exact} busy={taking === lead.id} locked={taking !== null} blocked={p.hidden && !p.verified} hint={lead.id === firstNew} note={note?.id === lead.id ? note.kind : undefined} onTake={() => void take(lead.id)} onChat={onChat ? () => onChat(lead.id) : undefined} />
            ))}
          </ul>
          <details className="group card px-4">
            <summary className="flex min-h-13 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
              {T.cab.howTitle}
              <ChevronDown className="ml-auto size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="pb-4">
              <Steps T={T.cab} />
            </div>
          </details>
        </>
      ) : (
        <div className="card px-4 py-6">
          <div className="grid place-items-center gap-2 text-center">
            <span aria-hidden className="tint-mehnat tint-badge grid size-16 place-items-center rounded-2xl">
              <Inbox className="size-8" />
            </span>
            <p className="text-xl leading-tight font-bold">{T.cab.emptyTitle}</p>
            <p className="max-w-xs leading-snug text-muted">{T.cab.emptySub}</p>
          </div>
          <p className="mt-6 mb-2.5 text-sm font-semibold tracking-wider text-muted uppercase">{T.cab.howTitle}</p>
          <Steps T={T.cab} />
        </div>
      )}
    </div>
  );
}

/** So'rovlar qanday taqsimlanishi: uch qadam va maxfiylik eslatmasi */
function Steps({ T }: { T: CabinetText['cab'] }) {
  return (
    <>
      <ol className="grid grid-cols-1 gap-3">
        {T.how(LEAD_BATCH).map((step, i) => (
          <li key={step} className="flex items-start gap-3">
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-mint text-[0.9rem] font-bold text-leaf">
              {i + 1}
            </span>
            <span className="min-w-0 pt-1 text-[0.95rem] leading-snug">{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3.5 flex items-start gap-2 text-[0.88rem] leading-snug text-muted">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> {T.footnote}
      </p>
    </>
  );
}

function Notice({ icon: Icon, tone, title, text, children }: { icon: LucideIcon; tone: string; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="card grid place-items-center gap-2 px-5 py-8 text-center" role="alert">
      <span aria-hidden className={`grid size-16 place-items-center rounded-2xl ${tone}`}>
        <Icon className="size-8" />
      </span>
      <p className="text-xl leading-tight font-bold">{title}</p>
      <p className="max-w-xs leading-snug text-muted">{text}</p>
      {children}
    </div>
  );
}

/** Kabinet yuklanayotganda (va botdagi tugma bilan ochilganda kirish tugaguncha) ko'rinadigan bo'sh qolip */
export function CabinetSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="grid grid-cols-1 gap-3.5">
      <div className="h-[7.25rem] rounded-3xl bg-sand motion-safe:animate-pulse" />
      <div className="grid grid-cols-3 gap-2.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card h-[6.75rem] motion-safe:animate-pulse" />
        ))}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="card h-44 motion-safe:animate-pulse" />
      ))}
    </div>
  );
}
