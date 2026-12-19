// Admin panelga login va parol bilan kirish oynasi. Parol faqat serverga yuboriladi, brauzerda saqlanmaydi:
// saqlanadigani — server bergan 12 soatlik sessiya (shu oyna yopilguncha).
import { useState } from 'react';
import { Eye, EyeOff, LoaderCircle, Lock } from 'lucide-react';
import type { AdminText } from './text';

export function LoginForm({ text, notice, onDone }: { text: AdminText['login']; notice?: string; onDone: (session: string) => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !login.trim() || !password) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: login.trim(), password }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok && typeof j.session === 'string') return onDone(j.session);
      // Faqat server «juftlik noto'g'ri» degandagina shunday yoziladi; ulanish yoki server xatosi parol xatosi emas
      setError(res.status === 429 ? text.many : j.error === 'not_configured' ? text.notConfigured : res.status === 401 || res.status === 400 ? text.bad : text.network);
    } catch {
      setError(text.network);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card mx-auto mt-10 grid w-full max-w-sm gap-4 p-6 md:mt-20" onSubmit={submit}>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-mint text-leaf">
          <Lock className="h-5 w-5" aria-hidden />
        </span>
        <h1 className="font-display text-2xl font-bold">{text.title}</h1>
      </div>
      {notice && !error && (
        <p className="rounded-2xl bg-gold-soft px-4 py-3 text-[0.95rem]" role="status">
          {notice}
        </p>
      )}
      <label className="grid gap-1.5">
        <span className="text-[0.95rem] font-semibold">{text.login}</span>
        <input className="field" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      </label>
      <label className="grid gap-1.5">
        <span className="text-[0.95rem] font-semibold">{text.password}</span>
        <span className="relative">
          <input className="field pr-14" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? text.hide : text.show} className="absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-muted hover:bg-sand">
            {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
          </button>
        </span>
      </label>
      {error && (
        <p className="text-coral" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy || !login.trim() || !password} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 py-3 text-lg font-bold text-white disabled:opacity-50">
        {busy && <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden />}
        {text.submit}
      </button>
      <p className="text-sm leading-snug text-muted">{text.hint}</p>
    </form>
  );
}
