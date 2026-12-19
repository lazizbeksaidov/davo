// Agent vositalari: LLM faqat shularni chaqiradi. Hisob va hujjat KOD bilan bajariladi.
import { PROBLEM_AREAS } from '../domain/lawyers.js';
import { CALCULATORS } from '../domain/calculators/index.js';
import { som } from '../domain/legal.js';
import { withIsoDates, type CalcField, type CalcValues } from '../domain/calculators/types.js';
import { DOCUMENTS } from '../domain/documents.js';
import { SERVICES } from '../domain/services.js';
import type { Lang } from '../domain/lang.js';

export type Action =
  | { type: 'open_calculator'; id: string; values: CalcValues }
  | { type: 'draft_document'; id: string; values: CalcValues }
  | { type: 'open_service'; id: string }
  | { type: 'connect_lawyer'; area: string; summary: string }
  | { type: 'show_guide'; title: string; question: string }
  | { type: 'check_document' };

export interface ToolSpec {
  name: Action['type'];
  description: string;
  parameters: Record<string, unknown>;
}

const allFields = () => {
  const props: Record<string, { type: 'string'; description: string }> = {};
  for (const c of [...Object.values(CALCULATORS), ...Object.values(DOCUMENTS)])
    for (const f of c.fields) props[f.key] ??= { type: 'string', description: f.label + (f.type === 'date' ? ' (YYYY-MM-DD)' : f.type === 'money' ? " (faqat raqam, so'mda)" : '') };
  return props;
};

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'open_calculator',
    description:
      "Ekranda kalkulyatorni ochadi va ma'lum qiymatlarni to'ldiradi. Hisobni KOD qiladi, natija senga qaytadi — o'zing hisoblama. " +
      Object.values(CALCULATORS).map((c) => `${c.id}: ${c.short} [maydonlar: ${c.fields.map((f) => f.key + (f.options ? '=' + f.options.map((o) => o.value).join('|') : '')).join(', ')}]`).join('; '),
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', enum: Object.keys(CALCULATORS) }, values: { type: 'object', properties: allFields() } },
      required: ['id'],
    },
  },
  {
    name: 'draft_document',
    description:
      "Ekranda hujjat (da'vo arizasi, talabnoma, pretenziya) qoralamasini ochadi va suhbatdan ma'lum maydonlarni to'ldiradi. Yetishmayotgan maydonlar ro'yxati senga qaytadi — ularni birma-bir so'ra. " +
      Object.values(DOCUMENTS).map((d) => `${d.id}: ${d.title} [${d.fields.map((f) => f.key).join(', ')}]`).join('; '),
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', enum: Object.keys(DOCUMENTS) }, values: { type: 'object', properties: allFields() } },
      required: ['id'],
    },
  },
  {
    name: 'open_service',
    description:
      'Ekranda rasmiy davlat xizmati kartasini ochadi (havola va qadamlar bilan). ' +
      Object.values(SERVICES).map((s) => `${s.id}: ${s.title} — ${s.when}`).join('; '),
    parameters: { type: 'object', properties: { id: { type: 'string', enum: Object.keys(SERVICES) } }, required: ['id'] },
  },
  {
    name: 'show_guide',
    description:
      "Ekranda qadam-baqadam qo'llanma ochadi: nima qilish, qayerga borish, qanday hujjatlar, muddat va qonuniy asos. Qo'llanmani alohida tizim lex.uz'dan tekshirib tuzadi (10-20 soniya) — qadamlarni o'zing yozma. " +
      "Foydalanuvchi 'nima qilay', 'qanday qilaman', 'qadamlarini ayt', 'huquqim bormi' desa yoki masala kalkulyator va hujjat shablonlariga to'g'ri kelmasa chaqir.",
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: "Qo'llanma sarlavhasi, 3-7 so'z, foydalanuvchi tilida" },
        question: { type: 'string', description: "Foydalanuvchi vaziyati va savoli to'liq, suhbatdan ma'lum barcha tafsilotlar bilan (2-4 gap), foydalanuvchi tilida" },
      },
      required: ['title', 'question'],
    },
  },
  {
    name: 'check_document',
    description:
      "Foydalanuvchi o'zidagi tayyor hujjatni (shartnoma, sud yoki MIB xati, talabnoma, buyruq, tilxat) tekshirtirmoqchi, tushuntirib berishni yoki xavfini bilmoqchi bo'lsa — hujjat yuklash oynasini ochadi. Hujjat matnini o'zing so'rama.",
    parameters: { type: 'object', properties: { kind: { type: 'string', description: 'Hujjat turi, agar aytilgan bo\'lsa (ixtiyoriy)' } } },
  },
  {
    name: 'connect_lawyer',
    description: "Murakkab yoki individual holatda advokatlar oynasini ochadi: foydalanuvchi shu sohadagi advokatga Telegram orqali O'ZI yozadi (advokat o'zi bog'lanmaydi — bunday va'da berma). summary — advokat uchun ish xulosasi (holat, talablar, hisob-kitob), 3-6 gap.",
    parameters: {
      type: 'object',
      properties: { area: { type: 'string', enum: [...PROBLEM_AREAS], description: 'Muammo sohasi' }, summary: { type: 'string' } },
      required: ['area', 'summary'],
    },
  },
];

const clean = (v: unknown): CalcValues =>
  Object.fromEntries(Object.entries((v as CalcValues) || {}).filter(([, x]) => x !== undefined && x !== null && String(x).trim() !== ''));

/**
 * Model sanani istalgan ko'rinishda yuboradi (05.03.2026): ekrandagi sana maydoni faqat YYYY-MM-DD ni ko'rsata oladi.
 * O'qib bo'lmagan sana bo'shatiladi — shunda u "to'ldirilgan" deb sanalmaydi va qayta so'raladi.
 * `all` — hisob uchun ekrandagi oldingi qiymatlar bilan birga; yangi o'qilmagan sana eskisini ham bo'shatadi.
 * `asked` — kalkulyator uchun: o'qib bo'lmagan sana asl ko'rinishida qoladi, shunda u «yetishmayapti» bo'lib qayta so'raladi
 * (bo'shatilgan ixtiyoriy sana o'rniga kalkulyator jimgina bugungi kunni olib, noto'g'ri summa chiqarardi).
 */
function datedValues(fields: CalcField[], args: unknown, prev: CalcValues | undefined, merge: boolean): { values: CalcValues; all: CalcValues; asked: CalcValues } {
  const raw = clean(args);
  const values = clean(withIsoDates(fields, raw));
  // O'qib bo'lmagan yangi sana aniq '' bo'lib ketadi: ekran va bot qiymatlarni {...eski, ...yangi} qilib qo'shadi —
  // sana tashlab yuborilsa, eski sana qolib, hujjat eski sana bilan "tayyor" bo'lib qolardi
  for (const f of fields) if (f.type === 'date' && f.key in raw && values[f.key] === undefined) values[f.key] = '';
  const given = merge ? { ...clean(prev), ...raw } : raw;
  const all = withIsoDates(fields, given);
  const asked = { ...all };
  for (const f of fields) if (f.type === 'date' && all[f.key] === undefined && given[f.key] !== undefined) asked[f.key] = given[f.key];
  return { values, all, asked };
}

/** Hech narsa yozilmagan bo'lsa (masalan, sana o'qilmadi) «yozib qo'ydim» deyilmaydi */
const noted = (what: string) => (what ? `Yozib qo'ydim: ${what}. ` : '');
const lower = (t: string) => (t.charAt(0).toLowerCase() + t.slice(1)).replace(/\.+$/, '');

/**
 * Vositani bajaradi: UI uchun action, model uchun natija va tayyor javob (`say`) qaytaradi.
 * `say` kod bilan tuziladi — raqamlar aynan kalkulyatordan olinadi va AI'ni ikkinchi marta chaqirish shart bo'lmaydi.
 */
/** Foydalanuvchiga qaytarib o'qiladigan qiymat: summa — so'mda, sana — KK.OO.YYYY */
function spoken(type: string, v: unknown): string {
  const t = String(v);
  if (type === 'money' && /^\d+$/.test(t.replace(/\s/g, ''))) return som(Number(t.replace(/\s/g, '')));
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return d ? `${d[3]}.${d[2]}.${d[1]}` : t;
}

/** Hozir yozilgan (yangi yoki o'zgargan) maydonlarni qaytarib aytadi: "to'lanmagan summa — 5 500 000 so'm" */
export function readBack(fields: { key: string; label: string; type: string; options?: { value: string; label: string }[] }[], prev: CalcValues | undefined, next: CalcValues): string {
  const changed = fields.filter((f) => next[f.key] !== undefined && next[f.key] !== '' && String(next[f.key]) !== String(prev?.[f.key] ?? ''));
  const shown = (f: (typeof fields)[number]) => f.options?.find((o) => o.value === String(next[f.key]))?.label.toLowerCase() ?? spoken(f.type, next[f.key]);
  return changed.slice(0, 3).map((f) => `${lower(f.label)} — ${shown(f)}`).join('; ');
}

const GUIDE_SAY: Record<Lang, string> = {
  uz: "Qadam-baqadam qo'llanmani tayyorlayapman: lex.uz'dan tekshirib, bir necha soniyada ekranga chiqaraman.",
  ru: 'Готовлю пошаговую инструкцию: сверяю с lex.uz, через несколько секунд она появится на экране.',
  en: 'I am preparing a step-by-step guide: checking lex.uz, it will appear on screen in a few seconds.',
};

const CHECK_SAY: Record<Lang, string> = {
  uz: "Hujjat yuklash oynasini ochdim. Rasm yoki PDF tanlang — o'qib, xavfli joylarini ko'rsataman.",
  ru: 'Открыл окно загрузки документа. Выберите фото или PDF — прочитаю и покажу опасные места.',
  en: 'I opened the upload window. Choose a photo or PDF and I will read it and show the risky points.',
};

/** Pullik vosita qulflanganda aytiladigan gap */
export const PRO_ONLY: Record<Lang, string> = {
  uz: "Ta'til kalkulyatori Davo PRO tarifida ochiladi. Obunani Telegram botda yoqishingiz mumkin.",
  ru: 'Калькулятор отпускных доступен в тарифе Davo PRO. Подписку можно оформить в Telegram-боте.',
  en: 'The vacation calculator is part of Davo PRO. You can subscribe in the Telegram bot.',
};

/** Advokat o'zi bog'lanmaydi: foydalanuvchi ro'yxatdagi advokatga o'zi yozadi yoki so'rov qoldiradi */
export const LAWYER_SAY: Record<Lang, string> = {
  uz: "Advokatlar oynasini ochdim. Xulosani nusxalab, mos advokatga Telegram orqali o'zingiz yozing; mos advokat bo'lmasa, so'rov qoldiring.",
  ru: 'Открыл окно с адвокатами. Скопируйте краткое описание и сами напишите подходящему адвокату в Telegram; если подходящего нет — оставьте запрос.',
  en: 'I opened the lawyers window. Copy the summary and write to a suitable lawyer on Telegram yourself; if there is none, leave a request.',
};

/**
 * `pro: false` — pullik vosita (ta'til kalkulyatori) hisoblanmaydi: natija modelga ham, ekranga ham chiqmaydi.
 * Brauzerdagi jonli suhbat bu tekshiruvni o'zi qiladi (useAgent.canUse), shuning uchun u yerda `pro` berilmaydi.
 * Javobdagi `i18n: true` — `say` allaqachon foydalanuvchi tilida (modelni tarjima uchun qayta chaqirish shart emas).
 */
export function executeTool(name: string, args: Record<string, unknown>, opts: { openId?: string; prev?: CalcValues; lang?: Lang; pro?: boolean } = {}): { action?: Action; result: unknown; say?: string; i18n?: boolean } {
  switch (name) {
    case 'open_calculator': {
      const id = String(args.id);
      const calc = CALCULATORS[id];
      if (!calc) return { result: { error: "Bunday kalkulyator yo'q" } };
      if (id === 'tatil' && opts.pro === false)
        return { action: { type: 'open_calculator', id, values: {} }, result: { qulf: 'Bu kalkulyator faqat Davo PRO tarifida ochiladi. Hisoblama, natija yoki formula aytma.' }, say: PRO_ONLY[opts.lang ?? 'uz'], i18n: true };
      // Model faqat yangi maydonni yuborishi mumkin: hisob ekrandagi oldingi qiymatlar bilan birga qilinadi
      const { values, asked } = datedValues(calc.fields, args.values, opts.prev, opts.openId === id);
      const r = calc.compute(asked);
      if ('missing' in r) {
        const labels = r.missing.map((k) => calc.fields.find((f) => f.key === k)?.label ?? k);
        return { action: { type: 'open_calculator', id, values }, result: { missing: labels }, say: opts.openId === id ? `${noted(readBack(calc.fields, opts.prev, values))}Endi ayting: ${lower(labels[0])}.` : `"${calc.title}" vositasini ekranda ochdim. Hisoblash uchun ayting: ${lower(labels[0])}.` };
      }
      return {
        action: { type: 'open_calculator', id, values },
        result: { natija: r.headline, izoh: r.speech, eslatmalar: r.notes, keyingi_hujjat: r.nextDocument },
        say: `${r.speech}${r.nextDocument ? ' Ariza tayyorlab beraymi?' : ''}`,
      };
    }
    case 'draft_document': {
      const id = String(args.id);
      const doc = DOCUMENTS[id];
      if (!doc) return { result: { error: "Bunday hujjat yo'q" } };
      const { values, all } = datedValues(doc.fields, args.values, opts.prev, opts.openId === id);
      const missing = doc.fields.filter((f) => !f.optional && all[f.key] === undefined).map((f) => f.label);
      return {
        action: { type: 'draft_document', id, values },
        result: { ochildi: doc.title, yetishmayapti: missing },
        say: !missing.length
          ? `Ariza tayyor. Ekranda tekshirib ko'ring: yuklab olishingiz yoki Telegram'ga yuborishingiz mumkin.`
          : opts.openId === id
            ? `${noted(readBack(doc.fields, opts.prev, values))}Endi ayting: ${lower(missing[0])}.`
            : `"${doc.title}" qoralamasini ekranda ochdim. Avval ayting: ${lower(missing[0])}.`,
      };
    }
    case 'open_service': {
      const s = SERVICES[String(args.id)];
      if (!s) return { result: { error: "Bunday xizmat yo'q" } };
      // Tayyor javob yo'q: bu yerda foydalanuvchiga tushuntirish kerak, uni AI o'zi yozadi
      return { action: { type: 'open_service', id: s.id }, result: { ochildi: s.title, qadamlar: s.steps } };
    }
    case 'show_guide': {
      const question = String(args.question || '').trim();
      if (question.length < 8) return { result: { error: 'Savol juda qisqa' } };
      const title = String(args.title || '').trim().slice(0, 90) || "Qo'llanma";
      return { action: { type: 'show_guide', title, question: question.slice(0, 1500) }, result: { ochildi: "Qo'llanma tayyorlanmoqda, bir necha soniyada ekranda chiqadi" }, say: GUIDE_SAY[opts.lang ?? 'uz'], i18n: true };
    }
    case 'check_document':
      return { action: { type: 'check_document' }, result: { ochildi: 'Hujjat yuklash oynasi' }, say: CHECK_SAY[opts.lang ?? 'uz'], i18n: true };
    case 'connect_lawyer':
      return {
        action: { type: 'connect_lawyer', area: String(args.area || 'boshqa'), summary: String(args.summary || '') },
        result: { ochildi: "Advokatlar oynasi. Advokat o'zi bog'lanmaydi: foydalanuvchi ro'yxatdagi advokatga Telegram orqali o'zi yozadi yoki so'rov qoldiradi." },
        say: LAWYER_SAY[opts.lang ?? 'uz'],
        i18n: true,
      };
    default:
      return { result: { error: 'unknown tool' } };
  }
}
