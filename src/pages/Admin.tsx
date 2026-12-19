// /admin — jonli statistika paneli. Kirish: login va parol, yoki Telegram'dagi admin (botdagi «To'liq panel» tugmasi
// panelni Mini App ichida parolsiz ochadi). Sonlar botdagi «Statistika» ekrani bilan bitta manbadan keladi.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogOut, Moon, Presentation, RefreshCw, Sun } from 'lucide-react';
import { loginFromMiniApp, useAccount } from '../account';
import { DailyColumns, RankedBars, StatTile, type DayRow } from '../components/admin/charts';
import { LoginForm } from '../components/admin/login';
import { PaymentsTable, UsersTable, type AccountRow, type PaymentRow } from '../components/admin/tables';
import { ADMIN_TEXT, type AdminText } from '../components/admin/text';
import { LANG_LABEL, nextLang, useLang } from '../lang';
import { toggleTheme, useTheme } from '../theme';

interface Counts {
  questions: number;
  tools: number;
  documents: number;
  analyses: number;
  live: number;
  voiceMin: number;
}
interface Report {
  at: number;
  users: { telegram: number; today: number; yesterday: number; bot: number; miniapp: number; site: number; browsers: number; browsersToday: number; activeToday: number };
  activity: { today: Counts; yesterday: Counts; days14: Counts };
  money: { subscribers: number; pending: number; paid14d: number; revenue14d: number; paidTotal: number };
  lawyers: { approved: number; pending: number; requests: number };
  referrals: number;
  topTools: { id: string; title: string; n: number }[];
}
interface Stats {
  enabled: boolean;
  days: { date: string; voiceSec: number; newUsers: number; activeUsers: number; events: Record<string, number> }[];
  registered: number;
  accounts: AccountRow[];
  billing?: { recent: PaymentRow[] };
  report?: Report;
}

const PASS_KEY = 'davo_admin_s';
const PRESENT_KEY = 'davo_admin_present';
const read = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) sessionStorage.removeItem(k);
    else sessionStorage.setItem(k, v);
  } catch {
    /* noop */
  }
};

export default function Admin() {
  const lang = useLang();
  const T = ADMIN_TEXT[lang];
  const theme = useTheme();
  const account = useAccount();
  const [pass, setPass] = useState(() => read(PASS_KEY) || '');
  const [tgDenied, setTgDenied] = useState(false);
  const [notice, setNotice] = useState<'expired' | 'notAdmin' | ''>('');
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);
  // Taqdimot rejimi boshida yoqiq: panel ekranga chiqarilganda ismlar ko'rinib qolmasin
  const [present, setPresent] = useState(() => read(PRESENT_KEY) !== '0');

  useEffect(() => {
    void loginFromMiniApp();
  }, []);

  const tgSession = account?.session && !tgDenied ? account.session : '';
  const authed = !!pass || !!tgSession;

  const load = useCallback(async () => {
    const headers: Record<string, string> | null = pass ? { 'X-Admin-Session': pass } : tgSession ? { 'X-Davo-Session': tgSession } : null;
    if (!headers) return;
    setLoading(true);
    try {
      const res = await fetch('/api/stats', { headers });
      if (res.status === 401) {
        if (pass) {
          write(PASS_KEY, null);
          setPass('');
          setNotice('expired');
        } else {
          setTgDenied(true);
          setNotice('notAdmin');
        }
        setStats(undefined);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setStats(await res.json());
      setLoadedAt(Date.now());
      setError('');
    } catch (e) {
      setError(String((e as Error).message || 'net'));
    } finally {
      setLoading(false);
    }
  }, [pass, tgSession]);

  useEffect(() => {
    void load();
  }, [load]);
  // Jonli ko'rinish: oyna ochiq turganda har 30 soniyada yangilanadi (eski sonlar joyida turadi, sakramaydi)
  useEffect(() => {
    if (!authed) return;
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    return () => clearInterval(id);
  }, [authed, load]);

  const nf = useMemo(() => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'ru-RU'), [lang]);
  const fmt = useCallback((n: number) => nf.format(Math.round(n)), [nf]);
  const when = useCallback((t: number) => (t ? new Date(t).toLocaleString(lang === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'), [lang]);

  const rows: DayRow[] = useMemo(
    () =>
      [...(stats?.days ?? [])].reverse().map((d) => {
        const e = d.events || {};
        return {
          date: `${d.date.slice(8, 10)}.${d.date.slice(5, 7)}`,
          active: d.activeUsers || 0,
          fresh: d.newUsers || 0,
          questions: (e.message_text || 0) + (e.message_voice || 0) + (e.bot_text || 0) + (e.bot_voice || 0),
          tools: e.tool_open || 0,
          voiceMin: Math.round((d.voiceSec || 0) / 60),
        };
      }),
    [stats],
  );

  if (!authed)
    return (
      <Shell>
        <TopBar T={T} lang={lang} theme={theme} />
        <LoginForm
          text={T.login}
          notice={notice ? T.login[notice] : undefined}
          onDone={(session) => {
            write(PASS_KEY, session);
            setNotice('');
            setPass(session);
          }}
        />
      </Shell>
    );

  const r = stats?.report;
  const money = (n: number) => `${fmt(n)} ${T.currency}`;
  const act: [string, keyof Counts][] = [
    [T.activity.questions, 'questions'],
    [T.activity.tools, 'tools'],
    [T.activity.documents, 'documents'],
    [T.activity.analyses, 'analyses'],
    [T.activity.live, 'live'],
    [T.activity.voiceMin, 'voiceMin'],
  ];

  return (
    <Shell>
      <TopBar T={T} lang={lang} theme={theme}>
        <IconButton label={T.present} pressed={present} onClick={() => setPresent((p) => (write(PRESENT_KEY, p ? '0' : '1'), !p))}>
          <Presentation className="h-5 w-5" aria-hidden />
        </IconButton>
        <IconButton label={T.refresh} onClick={() => void load()}>
          <RefreshCw className={`h-5 w-5 ${loading ? 'motion-safe:animate-spin' : ''}`} aria-hidden />
        </IconButton>
        {pass && (
          <IconButton
            label={T.logout}
            onClick={() => {
              write(PASS_KEY, null);
              setPass('');
              setStats(undefined);
            }}
          >
            <LogOut className="h-5 w-5" aria-hidden />
          </IconButton>
        )}
      </TopBar>

      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <h1 className="font-display text-3xl font-bold leading-tight md:text-4xl">{T.title}</h1>
        <p className="flex items-center gap-2 text-[0.95rem] text-muted" aria-live="polite">
          <span className="relative grid h-2.5 w-2.5 place-items-center" aria-hidden>
            <span className="absolute h-2.5 w-2.5 rounded-full bg-leaf opacity-40 motion-safe:animate-ping" />
            <span className="h-2 w-2 rounded-full bg-leaf" />
          </span>
          {T.live}
          {loadedAt > 0 && <span className="tabular-nums">· {T.updated(new Date(loadedAt).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'ru-RU'))}</span>}
        </p>
      </div>

      {present && <p className="mb-4 rounded-2xl bg-mint px-4 py-2.5 text-[0.95rem]">{T.presentHint}</p>}
      {error && (
        <p className="mb-4 rounded-2xl bg-coral/10 px-4 py-3 text-coral" role="alert">
          {T.failed(error)}
        </p>
      )}
      {stats && !stats.enabled && <p className="mb-4 rounded-2xl bg-gold-soft px-4 py-3">{T.noDb}</p>}

      {r && (
        <div className={`grid gap-4 transition-opacity ${loading ? 'opacity-80' : ''}`}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label={T.kpi.telegram} value={fmt(r.users.telegram)} note={`${T.todayPlus(fmt(r.users.today))} · ${T.sources(fmt(r.users.bot), fmt(r.users.miniapp), fmt(r.users.site))}`} />
            <StatTile label={T.kpi.browsers} value={fmt(r.users.browsers)} note={T.todayPlus(fmt(r.users.browsersToday))} spark={rows.map((d) => d.fresh)} />
            <StatTile label={T.kpi.questions} value={fmt(r.activity.days14.questions)} note={T.today(fmt(r.activity.today.questions))} spark={rows.map((d) => d.questions)} />
            <StatTile label={T.kpi.payments} value={fmt(r.money.paidTotal)} note={T.revenue(money(r.money.revenue14d))} />
          </div>

          <section className="card p-5">
            <h2 className="text-lg font-bold">{T.chart.title}</h2>
            <p className="text-[0.95rem] text-muted">{T.chart.sub}</p>
            <DailyColumns rows={rows} labels={T.chart} fmt={fmt} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card overflow-x-auto p-5">
              <h2 className="mb-2 text-lg font-bold">{T.activity.title}</h2>
              <table className="w-full text-left text-[0.95rem]">
                <thead className="text-sm text-muted">
                  <tr>
                    <th className="py-1.5 font-medium" />
                    <th className="pl-2 text-right text-xs font-medium sm:pl-3 sm:text-sm">{T.activity.today}</th>
                    <th className="pl-2 text-right text-xs font-medium sm:pl-3 sm:text-sm">{T.activity.yesterday}</th>
                    <th className="pl-2 text-right text-xs font-medium sm:pl-3 sm:text-sm">{T.activity.days14}</th>
                  </tr>
                </thead>
                <tbody>
                  {act.map(([label, k]) => (
                    <tr key={k} className="border-t border-sand/70">
                      <td className="py-2 pr-3 leading-snug">{label}</td>
                      <td className="pl-2 text-right font-semibold tabular-nums sm:pl-3">{fmt(r.activity.today[k])}</td>
                      <td className="pl-2 text-right tabular-nums text-muted sm:pl-3">{fmt(r.activity.yesterday[k])}</td>
                      <td className="pl-2 text-right font-semibold tabular-nums sm:pl-3">{fmt(r.activity.days14[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="card p-5">
              <h2 className="mb-3 text-lg font-bold">{T.tools.title}</h2>
              <RankedBars rows={r.topTools.map((t) => ({ label: t.title, value: t.n }))} fmt={fmt} empty={T.tools.empty} />
            </section>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Facts
              title={T.lawyers.title}
              rows={[
                [T.lawyers.approved, fmt(r.lawyers.approved)],
                [T.lawyers.pending, fmt(r.lawyers.pending)],
                [T.lawyers.requests, fmt(r.lawyers.requests)],
              ]}
            />
            <Facts
              title={T.money.title}
              rows={[
                [T.money.subscribers, fmt(r.money.subscribers)],
                [T.money.pending, fmt(r.money.pending)],
                [T.money.revenue, money(r.money.revenue14d)],
                [T.money.referrals, fmt(r.referrals)],
              ]}
            />
          </div>

          <UsersTable rows={stats?.accounts ?? []} total={stats?.registered ?? 0} text={T.users} present={present} when={when} fmt={fmt} />
          <PaymentsTable rows={stats?.billing?.recent ?? []} text={T.payments} present={present} when={when} fmt={fmt} />
        </div>
      )}
    </Shell>
  );
}

function Facts({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="card p-5">
      <h2 className="mb-2 text-lg font-bold">{title}</h2>
      <dl className="m-0">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-3 border-t border-sand/70 py-2 first:border-0">
            <dt className="text-[0.95rem] leading-snug">{k}</dt>
            <dd className="m-0 shrink-0 text-xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function IconButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full font-semibold transition ${pressed ? 'bg-deep text-white' : 'glass hover:bg-sand'}`}
    >
      {children}
    </button>
  );
}

function TopBar({ T, lang, theme, children }: { T: AdminText; lang: keyof typeof LANG_LABEL; theme: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="font-display text-2xl font-bold">Davo</p>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <IconButton label={T.language} onClick={nextLang}>
          <span className="text-sm">{LANG_LABEL[lang].short}</span>
        </IconButton>
        <IconButton label={T.theme} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
        </IconButton>
        {children}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="tg-top min-h-dvh">
      <div className="aurora" aria-hidden>
        <span className="a1" />
        <span className="a2" />
        <span className="a3" />
      </div>
      <div className="mx-auto max-w-6xl px-4 py-6">{children}</div>
    </div>
  );
}
