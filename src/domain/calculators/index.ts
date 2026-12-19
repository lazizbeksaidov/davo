// Barcha kalkulyatorlar: hisob faqat KOD bilan, AI faqat qiymatlarni to'ldiradi.
import { BHM, CBU_RATE, MHTEKM, SRC, group, som } from '../legal.js';
import { tatilPuli } from './tatil.js';
import { missingOf, num, parseDay, type Calculator, type CalcValues } from './types.js';

export { tatilPuli };

const ALIMENT_MIN_SHARE = 0.265; // Oila kodeksi 99-modda 2-qism: har bir bolaga MHTEKMning 26,5%idan kam emas

/**
 * Aliment hisobi (kalkulyator ham, da'vo arizasi ham shundan oladi). Oila kodeksi 99-modda 2-qism: «ҳар бир бола учун … меҳнатга ҳақ тўлаш
 * энг кам миқдорининг 26,5 фоизидан кам бўлмаслиги керак» — ulush shundan kam chiqsa (minApplied), summa ulush emas, shu eng kam miqdor
 */
export function alimentShare(income: number, childrenRaw: number) {
  const children = Math.max(1, Math.round(childrenRaw));
  const [share, shareText] = children === 1 ? [1 / 4, '1/4'] : children === 2 ? [1 / 3, '1/3'] : [1 / 2, '1/2'];
  const byShare = income * share;
  const minimum = children * MHTEKM * ALIMENT_MIN_SHARE;
  return { children, shareText, byShare, minimum, amount: Math.max(byShare, minimum), minApplied: byShare < minimum };
}

export const aliment: Calculator = {
  id: 'aliment',
  title: 'Aliment kalkulyatori',
  short: 'Bolalar uchun oylik aliment miqdori',
  category: 'oila',
  fields: [
    { key: 'income', label: "To'lovchining oylik daromadi", type: 'money', hint: 'Masalan: 5 000 000' },
    { key: 'children', label: 'Voyaga yetmagan bolalar soni', type: 'int', hint: '1, 2, 3…', min: 1 },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const { children, shareText, byShare, minimum, amount, minApplied } = alimentShare(num(v.income)!, num(v.children)!);
    const perChild = amount / children;
    const notes = [];
    if (minApplied)
      notes.push(`Daromad ulushi qonuniy eng kam miqdordan past, shuning uchun eng kam miqdor olindi: har bir bolaga ${som(MHTEKM * ALIMENT_MIN_SHARE)}.`);
    notes.push("Sud tomonlarning moddiy va oilaviy ahvolini hisobga olib ulushni kamaytirishi yoki oshirishi mumkin.");
    notes.push("Aliment da'vosi bo'yicha da'vogar davlat bojidan ozod.");
    return {
      headline: som(amount),
      headlineLabel: 'Oyiga taxminan',
      lines: [
        { label: 'Ulush', value: `${shareText} (${children} ta bola)` },
        { label: 'Daromaddan', value: som(byShare) },
        { label: 'Qonuniy eng kam miqdor', value: som(minimum) },
        { label: 'Har bir bolaga', value: som(perChild) },
      ],
      // Eng kam miqdor olinganda "daromadning 1/4 qismi" deyilmaydi: 1 000 000 ning 1/4 qismi 360 400 emas
      speech: minApplied
        ? `Har oy taxminan ${som(amount)} aliment to'lanadi. Daromadning ${shareText} qismi (${som(byShare)}) qonuniy eng kam miqdordan kam, shuning uchun har bir bolaga eng kam ish haqining 26,5 foizi — ${som(MHTEKM * ALIMENT_MIN_SHARE)} olindi.`
        : `Har oy taxminan ${som(amount)} aliment to'lanadi. Bu daromadning ${shareText} qismi.`,
      sources: [SRC.oila99, SRC.pf115],
      notes,
      nextDocument: 'aliment_davo',
    };
  },
};

export const davlatBoji: Calculator = {
  id: 'davlat_boji',
  title: 'Davlat boji kalkulyatori',
  short: "Sudga da'vo berishda to'lanadigan boj (FAQAT foydalanuvchi boj, poshlina yoki sud xarajatini so'raganda)",
  category: 'sud',
  fields: [
    {
      key: 'claim',
      label: "Da'vo turi",
      type: 'select',
      options: [
        { value: 'mulkiy', label: "Pul yoki mulk undirish (qarz va h.k.)" },
        { value: 'ajrashish', label: 'Nikohdan ajratish' },
        { value: 'ajrashish_takroriy', label: 'Takroriy nikohdan ajratish' },
        { value: 'aliment', label: 'Aliment undirish' },
        { value: 'mehnat', label: "Ish haqi va mehnat nizolari (xodim tomonidan)" },
        { value: 'istemolchi', label: "Iste'molchi huquqlari" },
      ],
    },
    { key: 'amount', label: "Da'vo summasi", type: 'money', showIf: (v) => v.claim === 'mulkiy' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const claim = String(v.claim);
    const exempt: Record<string, string> = {
      aliment: "Aliment undirish bo'yicha da'vogar davlat bojidan ozod (8-modda, 1-qism, 2-band).",
      mehnat: "Ish haqi va mehnat munosabatlaridan kelib chiqqan da'volar bo'yicha xodim ozod (8-modda, 1-band).",
      // O'RQ-600 8-modda 2-qism: «…10 … бандларида кўрсатилган шахсларнинг талабларини қаноатлантириш тўлиқ ёки қисман рад этилган тақдирда, давлат божи шу шахслардан … рад этилган миқдорига мутаносиб равишда ундирилади»
      istemolchi: "Iste'molchi da'vo berishda davlat bojidan ozod (8-modda, 1-qism, 10-band), lekin da'vo to'liq yoki qisman rad etilsa, boj rad etilgan qismiga mutanosib undiriladi (8-modda, 2-qism).",
    };
    if (exempt[claim])
      return {
        headline: "0 so'm",
        headlineLabel: "Davlat boji",
        lines: [{ label: 'Holat', value: 'Ozod' }],
        speech: `Da'vo berishda davlat boji to'lanmaydi. ${exempt[claim]}`,
        sources: [SRC.boji],
        notes: [exempt[claim]],
      };
    if (claim === 'ajrashish' || claim === 'ajrashish_takroriy') {
      const k = claim === 'ajrashish' ? 2 : 4;
      return {
        headline: som(k * BHM),
        headlineLabel: 'Davlat boji',
        lines: [{ label: 'Stavka', value: `${k} BHM (1 BHM = ${som(BHM)})` }],
        speech: `Nikohdan ajratish haqida sudga da'vo berishda davlat boji ${som(k * BHM)}, ya'ni ${k} ta bazaviy hisoblash miqdori. Sud qaroridan keyin FHDYo ajrashishni qayd etganda yana alohida boj olinadi.`,
        sources: [SRC.boji, SRC.pf115],
        notes: [
          "Agar ish doirasida mol-mulk bo'lish ham so'ralsa, mulkiy talabga alohida 4% boj hisoblanadi.",
          // O'RQ-600 ilovasi 5(b)-band: sud qarori asosida «биринчи никоҳда … БҲМнинг 1,5 дан 3 бараваригача», «такрорий никоҳда … 3 дан 4 бараваригача»; Oila kodeksi 45-modda: miqdorni sud belgilaydi
          `Sud qaroridan keyin FHDYo nikoh bekor qilinganini qayd etganda alohida boj olinadi: birinchi nikohda BHMning 1,5–3 baravari (${som(1.5 * BHM)} – ${som(3 * BHM)}), takroriy nikohda 3–4 baravari (${som(3 * BHM)} – ${som(4 * BHM)}); aniq miqdorni sud belgilaydi (Oila kodeksi 45-modda).`,
        ],
      };
    }
    const amount = num(v.amount)!;
    const duty = Math.max(amount * 0.04, BHM);
    return {
      headline: som(duty),
      headlineLabel: 'Davlat boji',
      lines: [
        { label: "Da'vo summasi", value: som(amount) },
        { label: 'Stavka', value: "4%, kamida 1 BHM" },
        { label: 'Apellyatsiya shikoyati', value: som(duty / 2) },
      ],
      speech: `${som(amount)} lik da'vo uchun davlat boji ${som(duty)}.`,
      sources: [SRC.boji, SRC.pf115],
      // FPK 138-modda 2-qism: «…талаблар қисман қаноатлантирилган бўлса, … суммалар жавобгардан даъвогарга … қаноатлантирган қисмига мутаносиб равишда … ундириб берилади»
      notes: ["Da'vo qanoatlantirilsa, to'langan boj javobgardan qanoatlantirilgan qismga mutanosib undirib beriladi (FPK 138-modda)."],
    };
  },
};

const DAY = 86_400_000;
/**
 * Bugungi kun (Toshkent sanasi) boshi, parseDay o'lchovida (UTC yarim tun, ms). Toshkentda 00:00–05:00 orasida UTC hali kechagi kun:
 * soat qo'shilmasa kunlar bitta kam chiqardi
 */
const today = () => Math.floor((Date.now() + 5 * 3600_000) / DAY) * DAY;

/**
 * Kechikish kunlari 30/360 usulida. Plenum №163, 8-band: «…фоизларни ҳисоблашда йилдаги (ойдаги) кунлар 360 (30) кунга тенг деб қабул қилинади».
 * Kalendar kun sanalsa, bir yillik kechikish 365 kun / 360 = stavkadan ko'p (14% o'rniga 14,19%) chiqardi
 */
export function days360(from: number, to: number): number {
  if (to <= from) return 0;
  const a = new Date(from);
  const b = new Date(to);
  const d1 = Math.min(a.getUTCDate(), 30);
  const d2 = Math.min(b.getUTCDate(), 30);
  return Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 360 + (b.getUTCMonth() - a.getUTCMonth()) * 30 + (d2 - d1));
}

export const qarzFoiz: Calculator = {
  id: 'qarz_foiz',
  title: 'Kechiktirilgan qarz uchun foiz',
  short: "Qaytarilmagan pul uchun foiz (FK 327-modda)",
  category: 'qarz',
  fields: [
    { key: 'debt', label: 'Qarz summasi', type: 'money' },
    { key: 'from', label: "Qaytarish kerak bo'lgan sana", type: 'date' },
    { key: 'to', label: 'Hisob sanasi', type: 'date', optional: true, hint: "Bo'sh qolsa — bugun" },
    { key: 'rate', label: 'Yillik stavka, %', type: 'percent', optional: true, hint: 'Odatda Markaziy bank stavkasi: 14%' },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const debt = num(v.debt)!;
    // Kunlar faqat tekshirilgan sanalardan sanaladi. O'qib bo'lmagan sana — yetishmayotgan maydon: qayta so'raladi, taxminiy summa chiqmaydi
    const from = parseDay(v.from);
    const to = v.to === undefined || v.to === '' ? today() : parseDay(v.to);
    if (from === undefined) return { missing: ['from'] };
    if (to === undefined) return { missing: ['to'] };
    const days = days360(from, to);
    const rate = (num(v.rate) ?? CBU_RATE * 100) / 100;
    const interest = (debt * rate * days) / 360;
    return {
      headline: som(interest),
      headlineLabel: 'Foiz',
      lines: [
        { label: 'Qarz', value: som(debt) },
        { label: 'Kechikish', value: `${group(days)} kun` },
        // O'nlik vergul bilan (14,0%): ilovaning boshqa joylaridagidek; inglizchada tarjima uni nuqtaga aylantiradi
        { label: 'Yillik stavka', value: `${(rate * 100).toFixed(1).replace('.', ',')}%` },
        { label: 'Jami talab', value: som(debt + interest) },
      ],
      speech: `${days} kunlik kechikish uchun taxminan ${som(interest)} foiz talab qilish mumkin. Qarz bilan birga jami ${som(debt + interest)}.`,
      sources: [SRC.fk327, SRC.plenum163, SRC.cbu],
      notes: [
        "Hisob: qarz × stavka × kun / 360 (oy — 30 kun, yil — 360 kun). Shartnomada boshqa stavka bo'lsa, o'sha qo'llanadi.",
        "Stavka sifatida Markaziy bank asosiy stavkasi odatiy amaliyot; qonunda u to'g'ridan-to'g'ri nomlanmagan.",
      ],
      nextDocument: 'qarz_davo',
    };
  },
};

export const alimentPenya: Calculator = {
  id: 'aliment_penya',
  title: 'Aliment qarzi uchun penya',
  short: "Kechiktirilgan aliment uchun kunlik 0,1%",
  category: 'oila',
  fields: [
    // Oila kodeksi 142-modda 2-qism: «кечиктирилган ҳар бир кун учун тўланмай қолган алимент суммасининг ўндан бир фоизи» — har bir oylik to'lov o'z kechikishi bilan
    { key: 'debt', label: "To'lanmagan aliment summasi", type: 'money', hint: "Bitta oylik to'lov summasi" },
    { key: 'days', label: 'Kechiktirilgan kunlar', type: 'int', hint: "Shu to'lov kechikkan kunlar" },
  ],
  compute(v) {
    const missing = missingOf(this.fields, v);
    if (missing.length) return { missing };
    const debt = num(v.debt)!;
    const days = Math.round(num(v.days)!);
    const penya = debt * 0.001 * days;
    return {
      headline: som(penya),
      headlineLabel: 'Penya',
      lines: [
        { label: 'Aliment qarzi', value: som(debt) },
        { label: 'Kechikish', value: `${group(days)} kun × 0,1%` },
        { label: 'Jami', value: som(debt + penya) },
      ],
      speech: `${days} kunlik kechikish uchun penya ${som(penya)}. Qarz bilan jami ${som(debt + penya)}.`,
      sources: [SRC.oila142],
      notes: [
        "Penya qarz to'lovchining aybi bilan yuzaga kelgan bo'lsa undiriladi. Qonunda yuqori chegara yo'q.",
        // Oila kodeksi 142-modda 1-qism: kelishuv bo'yicha aliment — «ушбу келишувда белгиланган тартибда жавобгар бўлади»; 0,1% faqat sud qarori bo'yicha (2-qism)
        "Bir necha oy to'lanmagan bo'lsa, har oy uchun alohida hisoblang va qo'shing. Kunlik 0,1% faqat sud qarori bo'yicha to'lanadigan aliment uchun; notarial kelishuv bo'yicha bo'lsa — kelishuvda belgilangan javobgarlik qo'llanadi (Oila kodeksi 142-modda, 1-qism).",
      ],
    };
  },
};

export const CALCULATORS: Record<string, Calculator> = Object.fromEntries(
  [aliment, davlatBoji, qarzFoiz, alimentPenya, tatilPuli].map((c) => [c.id, c]),
);

export function runCalculator(id: string, values: CalcValues) {
  const c = CALCULATORS[id];
  if (!c) return { error: `unknown calculator ${id}` };
  return c.compute(values);
}
