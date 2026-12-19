// Hujjatni tahlilga yuborish: rasm kichraytiriladi, natija ekrandagi oynaga va suhbat kontekstiga tushadi.
import type { Dispatch } from 'react';
import { getAccount } from '../account';
import { api } from '../analytics';
import { ANALYSIS_LABELS, type Analysis } from '../domain/analysis';
import type { Lang } from '../domain/lang';
import type { Act } from '../store';

const MAX_BYTES = 4 * 1024 * 1024;
// Server PDF uchun torroq chegara qo'yadi (model har sahifa uchun haq oladi): katta faylni yuklab o'tirmasdan aniq sabab aytiladi
const PDF_MAX_BYTES = 1.5 * 1024 * 1024;
const MAX_SIDE = 2000; // matn o'qilishi uchun yetarli, fayl esa kichik

/** Telefon kamerasidagi rasm 5–10 MB bo'ladi: yuborishdan oldin kichraytiramiz (JPEG) */
async function shrinkImage(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_200_000 && file.type === 'image/jpeg') return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file; // brauzer kichraytira olmasa — asl fayl
  }
}

export async function analyze(dispatch: Dispatch<Act>, input: File | string, lang: Lang) {
  const name = typeof input === 'string' ? undefined : input.name;
  const fail = (error: string) => dispatch({ t: 'analysis', patch: { status: 'error', error } });
  let body: Blob | string;
  let type: string;
  if (typeof input === 'string') {
    if (input.trim().length < 80) return fail('short');
    body = input;
    type = 'text/plain';
  } else if (input.type === 'application/pdf') {
    body = input;
    type = 'application/pdf';
  } else if (input.type.startsWith('image/')) {
    body = await shrinkImage(input);
    type = 'image/jpeg';
  } else return fail('type');
  if (type === 'application/pdf' && typeof body !== 'string' && body.size > PDF_MAX_BYTES) return fail('pdf_size');
  if (typeof body !== 'string' && body.size > MAX_BYTES) return fail('size');

  dispatch({ t: 'analysis', patch: { status: 'loading', name, lang, error: undefined } });
  try {
    const session = getAccount()?.session;
    const res = await api(`/api/analyze?lang=${lang}`, { method: 'POST', headers: { 'Content-Type': type, ...(session ? { 'X-Davo-Session': session } : {}) }, body });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string; reason?: string };
      // 413: PDF chegarasi aniq sababi bilan (1,5 MB yoki 20 sahifa); 429: kunlik yoki «kirmaganlar» chegarasi — o'z matni bilan
      const code = res.status === 429 ? (j.error === 'daily' || j.error === 'address' ? j.error : 'rate') : (j.reason ?? j.error);
      return fail(code && code in ANALYSIS_LABELS[lang].errors ? code : 'failed');
    }
    const out = (await res.json()) as { analysis: Analysis; pro: boolean };
    // Suhbatga qisqa xulosa (keyingi savollarda Davo hujjat nima haqida ekanini biladi) natija bilan bitta amalda ketadi:
    // odam kutib turmay bosh sahifaga qaytgan bo'lsa, store uni yozmaydi — bosh sahifa savolsiz suhbatga aylanmaydi
    dispatch({ t: 'analysis', patch: { status: 'ready', data: out.analysis, pro: out.pro }, said: ANALYSIS_LABELS[lang].said(`${out.analysis.docType}. ${out.analysis.summary}`) });
  } catch {
    fail('failed');
  }
}
