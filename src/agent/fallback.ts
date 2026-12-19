// Zaxira "miya": LLM ishlamay qolsa ham asosiy holatlar ishlasin (demo hech qachon o'lmasin).
// O'zbekcha raqam va kalit so'zlarni tushunadi, kerakli vositani ochadi.
import type { Action } from './tools.js';
import { executeTool } from './tools.js';

const UNITS: Record<string, number> = {
  bir: 1, ikki: 2, ikkita: 2, uch: 3, uchta: 3, tort: 4, "to'rt": 4, "to'rtta": 4, besh: 5, beshta: 5, olti: 6, yetti: 7, sakkiz: 8, "to'qqiz": 9, on: 10, "o'n": 10,
  yigirma: 20, ottiz: 30, "o'ttiz": 30, qirq: 40, ellik: 50, oltmish: 60, yetmish: 70, sakson: 80, "to'qson": 90, yuz: 100,
};
const SCALE: Record<string, number> = { ming: 1e3, million: 1e6, mln: 1e6, millon: 1e6, milliard: 1e9, mlrd: 1e9 };

/** "5 million", "besh yarim million", "2,5 mln", "500 ming" → son */
export function parseMoney(t: string): number | undefined {
  const s = t.toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*(ming|million|millon|mln|milliard|mlrd)/);
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * SCALE[m[2]]);
  const words = s.split(/[^a-z'0-9]+/);
  for (let i = 0; i < words.length; i++) {
    if (SCALE[words[i]] && i > 0) {
      let n = 0;
      let j = i - 1;
      let half = 0;
      if (words[j] === 'yarim') { half = 0.5; j--; }
      while (j >= 0 && UNITS[words[j]] !== undefined) { n += UNITS[words[j]]; j--; }
      if (n || half) return Math.round((n + half) * SCALE[words[i]]);
    }
  }
  const plain = s.match(/\b\d{1,3}(?:[ .]\d{3})+\b|\b\d{5,}\b/);
  return plain ? Number(plain[0].replace(/\D/g, '')) : undefined;
}

export function parseChildren(t: string): number | undefined {
  const s = t.toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
  const m = s.match(/(\d+)\s*(?:ta)?\s*(?:bola|farzand|o'g'il|qiz)/);
  if (m) return Number(m[1]);
  for (const [w, n] of Object.entries(UNITS)) if (n <= 9 && new RegExp(`\\b${w}\\s*(?:ta)?\\s*(?:bola|farzand)`).test(s)) return n;
  if (/\b(bitta|yolg'iz)\s*(bola|farzand)/.test(s)) return 1;
  return undefined;
}

export interface FallbackWorkspace {
  kind: string;
  id: string;
  values?: Record<string, unknown>;
}

const NEXT_DOC: Record<string, string> = { aliment: 'aliment_davo', qarz_foiz: 'qarz_davo' };
export const SUBMIT_TO: Record<string, string> = { aliment_davo: 'e_sud', qarz_davo: 'e_sud', ish_haqi_talab: 'mehnat', istemolchi_pretenziya: 'huquqiy_portal', zakalat_talab: 'e_sud' };

export function fallbackAgent(text: string, last = text, ws?: FallbackWorkspace): { reply: string; actions: Action[] } {
  const l = last.toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
  if (ws && (/qayer|topshir|yubor/.test(l) || (ws.kind === 'document' && /куда|подать|подавать|where|submit/.test(l)))) {
    const svc = SUBMIT_TO[ws.id] ?? 'e_sud';
    const r = executeTool('open_service', { id: svc });
    return { reply: "Tayyor arizani shu rasmiy sayt orqali topshirasiz. Qadamlarni ekranga chiqardim.", actions: [r.action!] };
  }
  if (ws?.kind === 'calculator' && NEXT_DOC[ws.id] && /\bha\b|ariza|tayyorla|yozib|xo'p|mayli|заявлени|подготов|application|prepare/.test(l)) {
    const r = executeTool('draft_document', { id: NEXT_DOC[ws.id], values: ws.values });
    const missing = (r.result as { yetishmayapti?: string[] }).yetishmayapti ?? [];
    return { reply: `Ariza qoralamasini ochdim. ${missing.length ? `Endi ${missing[0].toLowerCase()} kerak — ekranda to'ldiring yoki ayting.` : "Hammasi to'ldirildi."}`, actions: [r.action!] };
  }
  const s = text.toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
  const money = parseMoney(s);
  const run = (name: string, args: Record<string, unknown>) => executeTool(name, args);

  if (/aliment|ajrash|ajral|bolam|farzand/.test(s)) {
    const children = parseChildren(s);
    const r = run('open_calculator', { id: 'aliment', values: { income: money, children } });
    const res = r.result as { natija?: string; izoh?: string; missing?: string[] };
    const reply = res.izoh ? `${res.izoh} Da'vo arizasini tayyorlab beraymi?` : `Aliment kalkulyatorini ochdim. ${res.missing?.[0] ?? ''} qancha?`;
    return { reply, actions: [r.action!] };
  }
  if (/zakalat|zalog|garov pul|depozit/.test(s)) {
    const r = run('draft_document', { id: 'zakalat_talab', values: { deposit: money } });
    return { reply: "Uy egasiga zakalatni qaytarish talabnomasini ochdim. Uy egasining ism-familiyasi nima?", actions: [r.action!] };
  }
  if (/qarz|qaytarmay|tilxat/.test(s)) {
    const r = run('open_calculator', { id: 'qarz_foiz', values: { debt: money } });
    return { reply: "Qarz bo'yicha foiz kalkulyatorini ochdim. Qarzni qaysi sanada qaytarishi kerak edi?", actions: [r.action!] };
  }
  if (/ish ?haqi|oylik(im)?ni? (ber|to'la)|maosh|ishdan bo'shat/.test(s)) {
    const r = run('draft_document', { id: 'ish_haqi_talab', values: { debt: money } });
    return { reply: "Ish beruvchiga talabnoma qoralamasini ochdim. Qaysi tashkilotda ishlagansiz?", actions: [r.action!] };
  }
  if (/ta'til|otpusk/.test(s)) {
    const r = run('open_calculator', { id: 'tatil', values: {} });
    return { reply: "Ta'til kalkulyatorini ochdim. O'rtacha oylik ish haqingiz qancha?", actions: [r.action!] };
  }
  if (/boj|poshlina/.test(s)) {
    const r = run('open_calculator', { id: 'davlat_boji', values: { amount: money, claim: money ? 'mulkiy' : undefined } });
    return { reply: "Davlat boji kalkulyatorini ochdim. Qanday da'vo bermoqchisiz?", actions: [r.action!] };
  }
  if (/sifatsiz|buzil|do'kon|qaytarib ber/.test(s)) {
    const r = run('draft_document', { id: 'istemolchi_pretenziya', values: { price: money } });
    return { reply: "Sotuvchiga pretenziya qoralamasini ochdim. Nima sotib olgansiz?", actions: [r.action!] };
  }
  return {
    reply: "Muammoingizni bir-ikki gap bilan aytib bering: masalan, aliment, qarz, ish haqi, ijara yoki sotib olgan narsangiz bo'yicha.",
    actions: [],
  };
}
