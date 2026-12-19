// Admin panel jadvallari: ro'yxatdan o'tganlar va to'lovlar. Taqdimot rejimida ism va loginlar yashiriladi —
// panel ekranda ko'rsatilganda foydalanuvchilarning shaxsiy ma'lumoti chiqib qolmasin.
import type { AdminText } from './text';

export interface AccountRow {
  id: number;
  name: string;
  username: string | null;
  source: string;
  firstSeen: number;
  lastSeen: number;
  events: number;
  wantsPro: boolean;
  plan: string | null;
}
export interface PaymentRow {
  id: string;
  name: string;
  username: string | null;
  amount: number;
  status: string;
  createdAt: number;
}

const hidden = (s: string) => (s ? `${[...s][0]}•••` : '—');
// Ustunlar orasida joy: telefonda yonma-yon kataklar («@login» va «Bot», holat va vaqt) bir-biriga yopishib qolardi
const TABLE = 'w-full text-left text-[0.95rem] [&_td:not(:last-child)]:pr-4 [&_th:not(:last-child)]:pr-4';

export function UsersTable({ rows, total, text, present, when, fmt }: { rows: AccountRow[]; total: number; text: AdminText['users']; present: boolean; when: (t: number) => string; fmt: (n: number) => string }) {
  return (
    <section className="card overflow-x-auto p-5">
      <h2 className="mb-3 text-lg font-bold">
        {text.title} <span className="font-medium text-muted">· {fmt(total)}</span>
      </h2>
      {rows.length ? (
        <table className={`${TABLE} min-w-[600px]`}>
          <thead className="text-sm text-muted">
            <tr>
              <th className="py-1.5 font-medium">{text.name}</th>
              <th className="font-medium">{text.telegram}</th>
              <th className="font-medium">{text.source}</th>
              <th className="font-medium">{text.first}</th>
              <th className="font-medium">{text.last}</th>
              <th className="text-right font-medium">{text.actions}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className="border-t border-sand/70">
                <td className="py-2 font-semibold">
                  {present ? hidden(a.name) : a.name || '—'}
                  {a.plan === 'pro' && <span className="on-gold ml-2 rounded-full bg-gold px-2 py-0.5 text-xs whitespace-nowrap">PRO</span>}
                  {a.wantsPro && a.plan !== 'pro' && <span className="ml-2 rounded-full bg-mint px-2 py-0.5 text-xs whitespace-nowrap">{text.wantsPro}</span>}
                </td>
                <td>
                  {present ? (
                    <span className="text-muted">•••</span>
                  ) : a.username ? (
                    <a className="text-leaf underline" href={`https://t.me/${a.username}`} target="_blank" rel="noreferrer">
                      @{a.username}
                    </a>
                  ) : (
                    <span className="text-muted">ID {a.id}</span>
                  )}
                </td>
                <td>{a.source === 'bot' ? text.bot : a.source === 'miniapp' ? 'Mini App' : text.site}</td>
                <td className="tabular-nums">{when(a.firstSeen)}</td>
                <td className="tabular-nums">{when(a.lastSeen)}</td>
                <td className="text-right tabular-nums">{fmt(a.events)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="py-2 text-muted">{text.none}</p>
      )}
    </section>
  );
}

export function PaymentsTable({ rows, text, present, when, fmt }: { rows: PaymentRow[]; text: AdminText['payments']; present: boolean; when: (t: number) => string; fmt: (n: number) => string }) {
  const status = (s: string) => (s === 'approved' ? `✓ ${text.approved}` : s === 'rejected' ? `✕ ${text.rejected}` : `… ${text.pending}`);
  return (
    <section className="card overflow-x-auto p-5">
      <h2 className="mb-3 text-lg font-bold">
        {text.title} <span className="font-medium text-muted">· {fmt(rows.length)}</span>
      </h2>
      {rows.length ? (
        <table className={`${TABLE} min-w-[520px]`}>
          <thead className="text-sm text-muted">
            <tr>
              <th className="py-1.5 font-medium">{text.id}</th>
              <th className="font-medium">{text.who}</th>
              <th className="text-right font-medium">{text.amount}</th>
              <th className="pl-4 font-medium">{text.status}</th>
              <th className="font-medium">{text.time}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-t border-sand/70">
                <td className="py-2 font-mono text-sm">{present ? `…${p.id.slice(-4)}` : p.id}</td>
                <td>
                  {present ? hidden(p.name) : p.name}
                  {!present && p.username && <span className="text-muted"> @{p.username}</span>}
                </td>
                <td className="text-right tabular-nums">{fmt(p.amount)}</td>
                <td className="pl-4">{status(p.status)}</td>
                <td className="tabular-nums">{when(p.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="py-2 text-muted">{text.none}</p>
      )}
    </section>
  );
}
