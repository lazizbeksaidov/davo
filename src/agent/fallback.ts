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
// Sudga onlayn topshiriladigan hujjatlar — faqat da'vo arizalari (FPK 189-modda: arizada sud nomi bo'lishi shart)
export const SUBMIT_TO: Record<string, string> = { aliment_davo: 'e_sud', qarz_davo: 'e_sud' };
// Talabnoma va pretenziya sudga emas, egasiga beriladi; ish haqi bo'yicha qo'shimcha ravishda mehnat inspeksiyasiga shikoyat qilish mumkin
export const HANDED_TO: Record<string, string | null> = { zakalat_talab: null, istemolchi_pretenziya: null, ish_haqi_talab: 'mehnat' };
export const HANDED_REPLY =
  "Bu xat sudga emas, uy egasiga (sotuvchiga, ish beruvchiga) beriladi: imzo qo'ydirib qo'lma-qo'l bering yoki buyurtma xat bilan yuboring. 10 kunda javob bo'lmasa — sudga da'vo arizasi bilan murojaat qilasiz.";

type Reply = { reply: string; actions: Action[] };
const norm = (t: string) => t.toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
const run = (name: string, args: Record<string, unknown>) => executeTool(name, args);

/**
 * Mavzular tekshirish tartibida. `key` — mavzu ochadigan vosita (NEXT_DOC kaliti bilan solishtiriladi); `go` — shu matndagi son va bolalar
 * soni bilan vositani ochadi.
 */
const TOPICS: { key: string; re: RegExp; go: (s: string) => Reply }[] = [
  {
    key: 'aliment',
    re: /aliment|ajrash|ajral|bolam|farzand/,
    go: (s) => {
      const r = run('open_calculator', { id: 'aliment', values: { income: parseMoney(s), children: parseChildren(s) } });
      const res = r.result as { natija?: string; izoh?: string; missing?: string[] };
      const reply = res.izoh ? `${res.izoh} Da'vo arizasini tayyorlab beraymi?` : `Aliment kalkulyatorini ochdim. ${res.missing?.[0] ?? ''} qancha?`;
      return { reply, actions: [r.action!] };
    },
  },
  {
    key: 'zakalat_talab',
    re: /zakalat|zalog|garov pul|depozit/,
    go: (s) => ({ reply: "Uy egasiga zakalatni qaytarish talabnomasini ochdim. Uy egasining ism-familiyasi nima?", actions: [run('draft_document', { id: 'zakalat_talab', values: { deposit: parseMoney(s) } }).action!] }),
  },
  {
    key: 'qarz_foiz',
    re: /qarz|qaytarmay|tilxat/,
    go: (s) => ({ reply: "Qarz bo'yicha foiz kalkulyatorini ochdim. Qarzni qaysi sanada qaytarishi kerak edi?", actions: [run('open_calculator', { id: 'qarz_foiz', values: { debt: parseMoney(s) } }).action!] }),
  },
  {
    key: 'ish_haqi_talab',
    re: /ish ?haqi|oylik(im)?ni? (ber|to'la)|maosh|ishdan bo'shat/,
    go: (s) => ({ reply: "Ish beruvchiga talabnoma qoralamasini ochdim. Qaysi tashkilotda ishlagansiz?", actions: [run('draft_document', { id: 'ish_haqi_talab', values: { debt: parseMoney(s) } }).action!] }),
  },
  {
    key: 'tatil',
    re: /ta'til|otpusk/,
    go: () => ({ reply: "Ta'til kalkulyatorini ochdim. O'rtacha oylik ish haqingiz qancha?", actions: [run('open_calculator', { id: 'tatil', values: {} }).action!] }),
  },
  {
    key: 'davlat_boji',
    re: /boj|poshlina/,
    go: (s) => {
      const money = parseMoney(s);
      return { reply: "Davlat boji kalkulyatorini ochdim. Qanday da'vo bermoqchisiz?", actions: [run('open_calculator', { id: 'davlat_boji', values: { amount: money, claim: money ? 'mulkiy' : undefined } }).action!] };
    },
  },
  {
    key: 'istemolchi_pretenziya',
    re: /sifatsiz|buzil|do'kon|qaytarib ber/,
    go: (s) => ({ reply: "Sotuvchiga pretenziya qoralamasini ochdim. Nima sotib olgansiz?", actions: [run('draft_document', { id: 'istemolchi_pretenziya', values: { price: parseMoney(s) } }).action!] }),
  },
];
const topicOf = (s: string) => TOPICS.find((t) => t.re.test(s));

/**
 * `text` — kunning barcha savollari birga, `last` — oxirgi xabar. Har savol avval o'z so'zlari bo'yicha yo'naltiriladi: kun boshidagi
 * «aliment» keyingi «qarz» yoki «davlat boji» savolini aliment kalkulyatoriga burib yubormasin. Oxirgi xabarda mavzu bo'lmasa
 * («5 million, 2 ta bola») — butun suhbat bo'yicha.
 */
export function fallbackAgent(text: string, last = text, ws?: FallbackWorkspace): Reply {
  const l = norm(last);
  if (ws && (/qayer|topshir|yubor/.test(l) || (ws.kind === 'document' && /куда|подать|подавать|where|submit/.test(l)))) {
    if (ws.id in HANDED_TO) {
      const svc = HANDED_TO[ws.id];
      const r = svc ? executeTool('open_service', { id: svc }) : null;
      return { reply: HANDED_REPLY, actions: r?.action ? [r.action] : [] };
    }
    const svc = SUBMIT_TO[ws.id] ?? 'e_sud';
    const r = executeTool('open_service', { id: svc });
    return { reply: "Tayyor arizani shu rasmiy sayt orqali topshirasiz. Qadamlarni ekranga chiqardim.", actions: [r.action!] };
  }
  const own = topicOf(l);
  // «Ha, yozib bering» — ochiq kalkulyatordan keyingi ariza. Xabarda boshqa mavzu bo'lsa (maosh, qarz, boj...) — u yangi savol
  if (ws?.kind === 'calculator' && NEXT_DOC[ws.id] && (!own || own.key === ws.id) && /\bha\b|ariza|tayyorla|yozib|xo'p|mayli|заявлени|подготов|application|prepare/.test(l)) {
    const r = executeTool('draft_document', { id: NEXT_DOC[ws.id], values: ws.values });
    const missing = (r.result as { yetishmayapti?: string[] }).yetishmayapti ?? [];
    return { reply: `Ariza qoralamasini ochdim. ${missing.length ? `Endi ${missing[0].toLowerCase()} kerak — ekranda to'ldiring yoki ayting.` : "Hammasi to'ldirildi."}`, actions: [r.action!] };
  }
  const s = norm(text);
  const all = topicOf(s);
  // Suhbat shu mavzuda davom etyapti: oldingi xabarlardagi son va bolalar soni ham olinadi (avvalgidek). Yangi mavzu — faqat o'z so'zlari
  if (own) return own.go(all === own ? s : l);
  if (all) return all.go(s);
  return {
    reply: "Muammoingizni bir-ikki gap bilan aytib bering: masalan, aliment, qarz, ish haqi, ijara yoki sotib olgan narsangiz bo'yicha.",
    actions: [],
  };
}
