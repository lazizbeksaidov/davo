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
    if (res.status === 429) {
      // Chegara: sababi odamga aytiladi. Kunlik va «kirmaganlar» chegarasida server o'zi qo'llanma tilida matn beradi;
      // oddiy tezlik chegarasining matni o'zbekcha — uni ekran o'z tilida yozadi
      const j = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      const limit = j.error === 'daily' || j.error === 'address' ? j.error : 'rate';
      return dispatch({ t: 'guide', question, status: 'error', limit, message: limit === 'rate' ? undefined : j.message });
    }
    if (!res.ok) throw new Error(String(res.status));
    const { guide } = (await res.json()) as { guide: Guide };
    dispatch({ t: 'guide', question, status: 'ready', data: guide });
  } catch {
    dispatch({ t: 'guide', question, status: 'error' });
  }
}
