// /admin — foydalanuvchilar va so'rovlar statistikasi. Token brauzerda (sessionStorage) saqlanadi.
import { useEffect, useState } from 'react';
import { BarChart3, LogOut, RefreshCw, Users } from 'lucide-react';

interface Day {
  date: string;
  voiceSec: number;
  newUsers: number;
  activeUsers: number;
  events: Record<string, number>;
}
interface Stats {
  enabled: boolean;
  totalUsers: number;
  days: Day[];
  tools: Record<string, number>;
  billing?: { pending: number; subscribers: number; revenue14d: number; paid14d: number; recent: { id: string; name: string; username: string | null; amount: number; status: string; createdAt: number }[] };
  registered: number;
  accounts: { id: number; name: string; username: string | null; source: string; firstSeen: number; lastSeen: number; events: number; wantsPro: boolean; plan: string | null }[];
}

const LABELS: Record<string, string> = {
  visit: 'Tashriflar',
  message_text: 'Yozma savollar',
  message_voice: 'Ovozli savollar',
  signup: "Ro'yxatdan o'tish",
  login: 'Qayta kirish',
  bot_start: 'Botda /start',
  bot_text: 'Botda yozma savol',
  bot_voice: 'Botda ovozli savol',
  doc_telegram: "Telegram'ga yuborilgan hujjat",
  agent_request: 'AI javoblari',
  agent_fallback: 'Zaxira javoblar',
  tool_open: 'Ochilgan vositalar',
  doc_download: 'Yuklangan hujjatlar',
  doc_print: 'Chop etilgan',
  service_open: 'Davlat saytiga o\'tish',
  lawyer_request: 'Advokatga so\'rov',
  rate_limited: 'Cheklovga tushgan',
  stt_fail: 'Ovoz tanilmadi',
  payment: "Tasdiqlangan to'lovlar",
  live_start: 'Jonli suhbatlar',
  live_limit: 'Bepul vaqt tugadi',
  sub_interest: "Obuna so'rovlari",
};

const fmt = (t: number) => (t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const sum = (days: Day[], k: string) => days.reduce((a, d) => a + (d.events[k] || 0), 0);

export default function Admin() {
  const [token, setToken] = useState(() => sessionStorage.getItem('davo_admin') || '');
  const [input, setInput] = useState('');
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async (t = token) => {
    if (!t) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/stats', { headers: { 'X-Admin-Token': t } });
      if (res.status === 401) {
        sessionStorage.removeItem('davo_admin');
        setToken('');
        throw new Error("Kod noto'g'ri");
      }
      if (!res.ok) throw new Error('Xatolik: ' + res.status);
      setStats(await res.json());
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!token)
    return (
      <Shell>
        <form
          className="card mx-auto mt-16 grid max-w-sm gap-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            sessionStorage.setItem('davo_admin', input);
            setToken(input);
          }}
        >
          <h1 className="font-display text-2xl font-bold">Admin kirish</h1>
          <input className="field" type="password" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Admin kodi" autoFocus />
          <button className="rounded-2xl bg-deep px-5 py-3 font-bold text-white">Kirish</button>
          {error && <p className="text-coral">{error}</p>}
        </form>
      </Shell>
    );

  const days = stats?.days ?? [];
  const today = days[0];
  const max = Math.max(1, ...days.map((d) => d.activeUsers));
  const kpis = [
    { label: "Ro'yxatdan o'tgan (Telegram)", value: stats?.registered ?? 0 },
    { label: 'Jami tashrif buyuruvchilar', value: stats?.totalUsers ?? 0 },
    { label: 'Bugun faol', value: today?.activeUsers ?? 0 },
    { label: "Savollar (14 kun)", value: sum(days, 'message_text') + sum(days, 'message_voice') },
    { label: 'Hujjatlar (14 kun)', value: sum(days, 'doc_download') + sum(days, 'doc_print') },
    { label: 'Jonli suhbat, daqiqa (14 kun)', value: Math.round(days.reduce((a, d) => a + (d.voiceSec || 0), 0) / 60) },
    { label: "Tushum, so'm (14 kun)", value: stats?.billing?.revenue14d ?? 0 },
    { label: 'Faol obunachilar', value: stats?.billing?.subscribers ?? 0 },
    { label: "Kutayotgan to'lovlar", value: stats?.billing?.pending ?? 0 },
    { label: "Obuna so'rovlari (14 kun)", value: sum(days, 'sub_interest') },
  ];

  return (
    <Shell>
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 font-display text-3xl font-bold">
          <BarChart3 className="h-7 w-7" /> Statistika
        </h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => load()} className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 font-semibold">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Yangilash
          </button>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem('davo_admin');
              setToken('');
            }}
            className="glass grid h-10 w-10 place-items-center rounded-full"
            aria-label="Chiqish"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
      {error && <p className="mb-4 rounded-2xl bg-coral/10 px-4 py-3 text-coral">{error}</p>}
      {stats && !stats.enabled && <p className="mb-4 rounded-2xl bg-gold-soft px-4 py-3">Ma'lumotlar bazasi ulanmagan (FIREBASE_SERVICE_ACCOUNT yo'q).</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {kpis.map((k) => (
          <div key={k.label} className="card p-5">
            <p className="text-sm text-muted">{k.label}</p>
            <p className="mt-1 font-display text-4xl font-bold tabular-nums">{k.value.toLocaleString('ru-RU')}</p>
          </div>
        ))}
      </div>

      <div className="card mt-5 overflow-x-auto p-5">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
          <Users className="h-5 w-5" /> Ro'yxatdan o'tgan foydalanuvchilar ({stats?.registered ?? 0})
        </h2>
        <table className="w-full min-w-[560px] text-left text-base">
          <thead className="text-sm text-muted">
            <tr>
              <th className="py-1.5 font-medium">Ism</th>
              <th className="font-medium">Telegram</th>
              <th className="font-medium">Qayerdan</th>
              <th className="font-medium">Ro'yxatdan o'tgan</th>
              <th className="font-medium">Oxirgi faollik</th>
              <th className="text-right font-medium">Harakatlar</th>
            </tr>
          </thead>
          <tbody>
            {(stats?.accounts ?? []).map((a) => (
              <tr key={a.id} className="border-t border-sand/70">
                <td className="py-2 font-semibold">
                  {a.name || '—'}
                  {a.plan === 'pro' && <span className="ml-2 rounded-full bg-gold px-2 py-0.5 text-xs text-[#0b3d2e]">PRO</span>}
                  {a.wantsPro && a.plan !== 'pro' && <span className="ml-2 rounded-full bg-mint px-2 py-0.5 text-xs">obuna so'radi</span>}
                </td>
                <td>
                  {a.username ? (
                    <a className="text-leaf underline" href={`https://t.me/${a.username}`} target="_blank" rel="noreferrer">
                      @{a.username}
                    </a>
                  ) : (
                    <span className="text-muted">ID {a.id}</span>
                  )}
                </td>
                <td>{a.source === 'bot' ? 'Bot' : a.source === 'miniapp' ? 'Mini App' : 'Sayt'}</td>
                <td className="tabular-nums">{fmt(a.firstSeen)}</td>
                <td className="tabular-nums">{fmt(a.lastSeen)}</td>
                <td className="text-right tabular-nums">{a.events}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!stats?.accounts?.length && <p className="py-3 text-muted">Hali hech kim ro'yxatdan o'tmagan.</p>}
      </div>

      <div className="card mt-5 overflow-x-auto p-5">
        <h2 className="mb-3 text-lg font-bold">To'lovlar ({stats?.billing?.recent.length ?? 0})</h2>
        <table className="w-full min-w-[520px] text-left text-base">
          <thead className="text-sm text-muted">
            <tr>
              <th className="py-1.5 font-medium">Chek №</th>
              <th className="font-medium">Kim</th>
              <th className="font-medium">Summa</th>
              <th className="font-medium">Holat</th>
              <th className="font-medium">Vaqt</th>
            </tr>
          </thead>
          <tbody>
            {(stats?.billing?.recent ?? []).map((p) => (
              <tr key={p.id} className="border-t border-sand/70">
                <td className="py-2 font-mono text-sm">{p.id}</td>
                <td>
                  {p.name}
                  {p.username && <span className="text-muted"> @{p.username}</span>}
                </td>
                <td className="tabular-nums">{p.amount.toLocaleString('ru-RU')}</td>
                <td>{p.status === 'approved' ? '✅ Tasdiqlangan' : p.status === 'rejected' ? '❌ Rad etilgan' : '⏳ Kutmoqda'}</td>
                <td className="tabular-nums">{fmt(p.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!stats?.billing?.recent.length && <p className="py-3 text-muted">Hali to'lov yo'q. Cheklar Telegram botda tasdiqlanadi (/admin).</p>}
      </div>

      <div className="card mt-5 p-5">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
          <Users className="h-5 w-5" /> Kunlik faol foydalanuvchilar
        </h2>
        <div className="flex h-40 items-end gap-1.5">
          {[...days].reverse().map((d) => (
            <div key={d.date} className="group flex flex-1 flex-col items-center gap-1">
              <span className="text-xs font-semibold tabular-nums opacity-0 group-hover:opacity-100">{d.activeUsers}</span>
              <div className="w-full rounded-t-lg bg-gradient-to-t from-deep to-leaf" style={{ height: `${(d.activeUsers / max) * 100}%`, minHeight: d.activeUsers ? 4 : 1 }} />
              <span className="text-[10px] text-muted">{d.date.slice(5)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div className="card overflow-x-auto p-5">
          <h2 className="mb-3 text-lg font-bold">Hodisalar (14 kun)</h2>
          <table className="w-full text-left">
            <tbody>
              {Object.entries(LABELS).map(([k, label]) => (
                <tr key={k} className="border-b border-sand/70 last:border-0">
                  <td className="py-2">{label}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{sum(days, k)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card p-5">
          <h2 className="mb-3 text-lg font-bold">Eng ko'p ochilgan vositalar</h2>
          {Object.entries(stats?.tools ?? {})
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-sand/70 py-2 last:border-0">
                <span>{k}</span>
                <span className="font-semibold tabular-nums">{v}</span>
              </div>
            ))}
          {!Object.keys(stats?.tools ?? {}).length && <p className="text-muted">Hali ma'lumot yo'q.</p>}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <div className="aurora" aria-hidden>
        <span className="a1" />
        <span className="a2" />
        <span className="a3" />
      </div>
      <div className="mx-auto max-w-5xl px-4 py-6">{children}</div>
    </div>
  );
}
