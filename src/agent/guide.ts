// Qo'llanmani serverdan olib, ekrandagi oynaga joylaydi (agent ochganda va "Qayta urinish" bosilganda).
import type { Dispatch } from 'react';
import { api } from '../analytics';
import type { Guide } from '../domain/guide';
import type { Lang } from '../domain/lang';
import type { Act } from '../store';

export async function loadGuide(dispatch: Dispatch<Act>, question: string, lang: Lang) {
  dispatch({ t: 'guide', question, status: 'loading' });
  try {
    const res = await api('/api/guide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, lang }) });
    if (!res.ok) throw new Error(String(res.status));
    const { guide } = (await res.json()) as { guide: Guide };
    dispatch({ t: 'guide', question, status: 'ready', data: guide });
  } catch {
    dispatch({ t: 'guide', question, status: 'error' });
  }
}
