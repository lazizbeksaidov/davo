// Hujjat shablonlari. Agent maydonlarni suhbatdan to'ldiradi, foydalanuvchi qo'lda tuzatadi.
// Bo'sh maydon hujjatda "____" bo'lib ko'rinadi — taxmin qilinmaydi.
import { aliment as alimentCalc, alimentShare, qarzFoiz } from './calculators/index.js';
import { som } from './legal.js';
import { num, parseDay, type CalcField, type CalcValues } from './calculators/types.js';
import { showDay } from './calculators/tatil.js';

export interface DocBody {
  header: string[]; // o'ng yuqori burchak: kimga, kimdan
  title: string;
  subtitle?: string;
  paragraphs: string[];
  requests: string[]; // "So'rayman:" bandlari
  attachments: string[];
  /** Matnda foydalanuvchi nomidan aytilgan, lekin u tasdiqlamagan gaplar — imzolashdan oldin tekshirishi kerak */
  assumes?: string[];
}

export interface DocTemplate {
  id: string;
  title: string;
  short: string;
  category: string;
  fields: CalcField[];
  render(v: CalcValues): DocBody;
}

const B = '________';
const s = (v: unknown, fallback = B) => (v === undefined || v === null || String(v).trim() === '' ? fallback : String(v).trim());
const money = (v: unknown) => (v === undefined || v === '' ? B : som(Number(String(v).replace(/\D/g, ''))));
/** Bugungi sana, KK.OO.YYYY — Toshkent kuni bo'yicha (UTC+5): fayl serverda yig'iladi, u yerda soat UTC — yarim tundan keyin kechagi sana chiqardi */
const today = () => {
  const [y, m, d] = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
};
/** Sana maydoni: 2026-10-31 ham, 5.3.2026 ham → KK.OO.YYYY (bot yuboradigan faylda ham rasmiy ko'rinish bir xil bo'lsin) */
const dt = (v: unknown) => {
  const ms = parseDay(v);
  return ms === undefined ? s(v) : showDay(ms);
};

const PERSON: CalcField[] = [
  { key: 'plaintiff', label: "Sizning F.I.Sh.", type: 'select' },
  { key: 'plaintiff_address', label: 'Sizning manzilingiz', type: 'select' },
  { key: 'plaintiff_phone', label: 'Telefon', type: 'select', optional: true },
];
const text = (f: CalcField[]): CalcField[] => f.map((x) => ({ ...x, type: x.type === 'select' && !x.options ? ('text' as const) : x.type }));

export const alimentDavo: DocTemplate = {
  id: 'aliment_davo',
  title: "Aliment undirish to'g'risida da'vo arizasi",
  short: 'Bolalar uchun aliment undirish',
  category: 'oila',
  fields: text([
    { key: 'court', label: 'Sud nomi', type: 'select', hint: "Masalan: Yunusobod tumanlararo fuqarolik ishlari sudi" },
    ...PERSON,
    { key: 'defendant', label: "Javobgar (bolalar otasi/onasi) F.I.Sh.", type: 'select' },
    { key: 'defendant_address', label: 'Javobgar manzili', type: 'select' },
    { key: 'defendant_work', label: 'Javobgar ish joyi', type: 'select', optional: true },
    { key: 'income', label: 'Javobgarning oylik daromadi', type: 'money' },
    { key: 'children_list', label: "Bolalar (ism, tug'ilgan sana)", type: 'select', hint: 'Masalan: Ali, 12.03.2018; Zarina, 05.07.2020' },
    { key: 'children', label: 'Bolalar soni', type: 'int' },
  ]),
  render(v) {
    const calc = alimentCalc.compute({ income: v.income, children: v.children });
    const share = 'missing' in calc ? B : calc.lines[0].value;
    const amount = 'missing' in calc ? B : calc.headline;
    // Ulush eng kam miqdordan kam bo'lsa, arizada "1/4 qismi … (taxminan 360 400 so'm)" deb bir-biriga zid yozilmaydi: 1/4 deb o'qigan sud 250 000 undiradi
    const minApplied = !('missing' in calc) && alimentShare(num(v.income)!, num(v.children)!).minApplied;
    return {
      header: [s(v.court), `Da'vogar: ${s(v.plaintiff)}`, `Manzil: ${s(v.plaintiff_address)}`, `Tel: ${s(v.plaintiff_phone)}`, `Javobgar: ${s(v.defendant)}`, `Manzil: ${s(v.defendant_address)}`],
      title: "DA'VO ARIZASI",
      subtitle: "voyaga yetmagan bolalar uchun aliment undirish to'g'risida",
      paragraphs: [
        `Javobgar ${s(v.defendant)} bilan bizning umumiy voyaga yetmagan farzandlarimiz bor: ${s(v.children_list)}.`,
        `Bolalar men bilan birga yashaydi va mening qaramog'imda. Javobgar bolalarni moddiy ta'minlashda ixtiyoriy ishtirok etmayapti, aliment to'lash bo'yicha kelishuv tuzilmagan.`,
        v.defendant_work ? `Javobgar ${s(v.defendant_work)}da ishlaydi, oylik daromadi taxminan ${money(v.income)}.` : `Javobgarning oylik daromadi taxminan ${money(v.income)}.`,
        `O'zbekiston Respublikasi Oila kodeksining 99-moddasiga ko'ra, voyaga yetmagan bolalar uchun aliment ota-onadan sud tomonidan har oyda ularning ish haqi va (yoki) boshqa daromadining bir bolaga — to'rtdan bir, ikki bolaga — uchdan bir, uch va undan ortiq bolaga — yarmi miqdorida undiriladi.`,
        // Oila kodeksi 99-modda 2-qism: «ҳар бир бола учун ундириладиган алимент миқдори … меҳнатга ҳақ тўлаш энг кам миқдорининг 26,5 фоизидан кам бўлмаслиги керак»
        ...(minApplied ? ["Shu moddaning ikkinchi qismiga ko'ra, har bir bola uchun undiriladigan aliment miqdori mehnatga haq to'lash eng kam miqdorining 26,5 foizidan kam bo'lmasligi kerak."] : []),
        `"Davlat boji to'g'risida"gi Qonunning 8-moddasiga ko'ra, aliment undirish to'g'risidagi da'volar bo'yicha da'vogarlar davlat bojini to'lashdan ozod qilinadi.`,
      ],
      requests: [
        minApplied
          ? `Javobgar ${s(v.defendant)}dan voyaga yetmagan farzandlar foydasiga ish haqi va boshqa daromadining ${share} qismi, lekin har bir bola uchun mehnatga haq to'lash eng kam miqdorining 26,5 foizidan kam bo'lmagan miqdorda (taxminan oyiga ${amount}) aliment undirishni, bolalar voyaga yetgunga qadar.`
          : `Javobgar ${s(v.defendant)}dan voyaga yetmagan farzandlar foydasiga ish haqi va boshqa daromadining ${share} qismi miqdorida (taxminan oyiga ${amount}) aliment undirishni, bolalar voyaga yetgunga qadar.`,
        "Hal qiluv qarorini aliment undirish qismida darhol ijro etishga qaratishni.",
      ],
      attachments: ["Bolalarning tug'ilganlik to'g'risidagi guvohnomalari nusxasi", "Nikoh (ajralish) to'g'risidagi guvohnoma nusxasi", "Yashash joyidan ma'lumotnoma", "Javobgarning daromadi to'g'risidagi ma'lumot (mavjud bo'lsa)", "Da'vo arizasining javobgar uchun nusxasi"],
      assumes: ['Bolalar siz bilan yashaydi va sizning qaramog\'ingizda', 'Javobgar bolalarga ixtiyoriy yordam bermayapti', "Aliment to'lash bo'yicha kelishuv yoki sud qarori yo'q"],
    };
  },
};

export const qarzDavo: DocTemplate = {
  id: 'qarz_davo',
  title: "Qarzni undirish to'g'risida da'vo arizasi",
  short: "Qaytarilmagan qarzni sud orqali undirish",
  category: 'qarz',
  fields: text([
    { key: 'court', label: 'Sud nomi', type: 'select' },
    ...PERSON,
    { key: 'defendant', label: 'Qarzdor F.I.Sh.', type: 'select' },
    { key: 'defendant_address', label: 'Qarzdor manzili', type: 'select' },
    { key: 'debt', label: 'Qarz summasi', type: 'money' },
    { key: 'given', label: 'Qarz berilgan sana', type: 'date' },
    { key: 'from', label: "Qaytarish kerak bo'lgan sana", type: 'date' },
    { key: 'proof', label: 'Dalil (tilxat, o\'tkazma, guvoh)', type: 'select', hint: 'Masalan: 01.06.2026 dagi tilxat' },
    // Kalkulyatordagi stavka arizaga ham o'tadi: ilgari ariza har doim 14% bilan hisoblab, kalkulyatordan boshqa foiz yozardi
    { key: 'rate', label: 'Yillik stavka, %', type: 'percent', optional: true, hint: 'Odatda Markaziy bank stavkasi: 14%' },
  ]),
  render(v) {
    // Foiz ariza berilgan kungacha (bugungacha) sanaladi — kalkulyatordagi "hisob sanasi" olinmaydi
    const calc = qarzFoiz.compute({ debt: v.debt, from: v.from, rate: v.rate });
    const interest = 'missing' in calc ? B : calc.headline;
    const rate = 'missing' in calc ? B : calc.lines.find((l) => l.label === 'Yillik stavka')!.value;
    // Muddat hali kelmagan (yoki bugun) — foiz 0: "0 so'm foizni undirishni" yozilmaydi
    const noInterest = !('missing' in calc) && !/[1-9]/.test(calc.headline);
    const due = parseDay(v.from);
    const early = due !== undefined && due > parseDay(today())!;
    return {
      header: [s(v.court), `Da'vogar: ${s(v.plaintiff)}`, `Manzil: ${s(v.plaintiff_address)}`, `Tel: ${s(v.plaintiff_phone)}`, `Javobgar: ${s(v.defendant)}`, `Manzil: ${s(v.defendant_address)}`],
      title: "DA'VO ARIZASI",
      subtitle: "qarz summasini va foizlarni undirish to'g'risida",
      paragraphs: [
        `${dt(v.given)} kuni men javobgar ${s(v.defendant)}ga ${money(v.debt)} miqdorida qarz berdim. Javobgar qarzni ${dt(v.from)}-gacha qaytarish majburiyatini oldi. Buni ${s(v.proof)} tasdiqlaydi.`,
        `Belgilangan muddat o'tgan bo'lsa-da, javobgar qarzni qaytarmadi.`,
        `Fuqarolik kodeksiga ko'ra majburiyatlar lozim darajada va belgilangan muddatda bajarilishi kerak.` +
          (noInterest ? '' : ` Kodeksning 327-moddasiga ko'ra, pul mablag'larini qaytarishdan bo'yin tovlaganlik uchun qarz summasiga foiz to'lanadi. Hisob-kitobga ko'ra yillik ${rate} stavka bo'yicha bugungi kungacha foiz ${interest}ni tashkil etadi.`),
      ],
      requests: [
        `Javobgardan mening foydamga ${money(v.debt)} asosiy qarzni undirishni.`,
        ...(noInterest ? [] : [`Fuqarolik kodeksining 327-moddasi asosida ${interest} foizni undirishni.`]),
        "Sud xarajatlari va davlat bojini javobgar zimmasiga yuklashni.",
      ],
      attachments: ["Tilxat yoki pul o'tkazilganini tasdiqlovchi hujjat nusxasi", "Talabnoma yuborilganini tasdiqlovchi hujjat (mavjud bo'lsa)", "Davlat boji to'langanligi to'g'risida kvitansiya", "Da'vo arizasining javobgar uchun nusxasi"],
      // Qaytarish sanasi kelajakda (ko'pincha yil xato yozilgan) — da'vo muddatidan oldin bo'ladi: imzolashdan oldin ogohlantiriladi
      ...(early ? { assumes: ["Qaytarish muddati hali kelmagan — da'vo muddatidan oldin bo'ladi"] } : {}),
    };
  },
};

export const ishHaqiTalab: DocTemplate = {
  id: 'ish_haqi_talab',
  title: "Ish haqini to'lash to'g'risida talabnoma",
  short: "Ish beruvchiga yoziladigan rasmiy talab",
  category: 'mehnat',
  fields: text([
    { key: 'employer', label: 'Ish beruvchi (tashkilot nomi)', type: 'select' },
    { key: 'director', label: 'Rahbar F.I.Sh.', type: 'select', optional: true },
    ...PERSON,
    { key: 'position', label: 'Lavozimingiz', type: 'select' },
    { key: 'months', label: "To'lanmagan oylar", type: 'select', hint: 'Masalan: oktabr–noyabr 2026' },
    { key: 'debt', label: "To'lanmagan summa", type: 'money' },
  ]),
  render(v) {
    return {
      header: [`${s(v.employer)} rahbari`, s(v.director, ''), `${s(v.position)} ${s(v.plaintiff)}dan`, `Manzil: ${s(v.plaintiff_address)}`, `Tel: ${s(v.plaintiff_phone)}`],
      title: 'TALABNOMA',
      subtitle: "ish haqini to'lash to'g'risida",
      paragraphs: [
        `Men ${s(v.employer)}da ${s(v.position)} lavozimida ishlaganman (ishlayman). ${s(v.months)} uchun ish haqim ${money(v.debt)} miqdorida hozirgacha to'lanmagan.`,
        `Mehnat kodeksiga ko'ra ish beruvchi ish haqini o'z vaqtida va to'liq to'lashi shart, kechiktirilgan har bir kun uchun javobgar bo'ladi.`,
        `Talabim qondirilmagan taqdirda Davlat mehnat inspeksiyasiga, prokuraturaga va sudga murojaat qilishga majbur bo'laman. Mehnat nizolari bo'yicha xodim davlat bojidan ozod.`,
      ],
      requests: [`${money(v.debt)} ish haqi qarzini 10 kun ichida to'lashni.`, "Kechiktirilgan kunlar uchun kompensatsiya to'lashni."],
      attachments: ["Mehnat shartnomasi yoki buyruq nusxasi (mavjud bo'lsa)", "Ish haqi to'g'risida ma'lumot yoki bank ko'chirmasi"],
    };
  },
};

export const istemolchiPretenziya: DocTemplate = {
  id: 'istemolchi_pretenziya',
  title: "Sotuvchiga pretenziya (iste'molchi huquqi)",
  short: "Sifatsiz tovar yoki xizmat uchun pulni qaytarish",
  category: 'istemolchi',
  fields: text([
    { key: 'seller', label: 'Sotuvchi (do\'kon, kompaniya)', type: 'select' },
    ...PERSON,
    { key: 'product', label: 'Tovar yoki xizmat', type: 'select' },
    { key: 'date', label: 'Xarid sanasi', type: 'date' },
    { key: 'price', label: 'Narxi', type: 'money' },
    { key: 'problem', label: 'Muammo', type: 'select', hint: "Masalan: 2 haftada buzildi" },
  ]),
  render(v) {
    return {
      header: [`${s(v.seller)} rahbariga`, `${s(v.plaintiff)}dan`, `Manzil: ${s(v.plaintiff_address)}`, `Tel: ${s(v.plaintiff_phone)}`],
      title: 'PRETENZIYA',
      paragraphs: [
        `${dt(v.date)} kuni sizdan ${s(v.product)}ni ${money(v.price)}ga sotib oldim. ${s(v.problem)}.`,
        `"Iste'molchilarning huquqlarini himoya qilish to'g'risida"gi Qonunga ko'ra, sifatsiz tovar sotilganda iste'molchi uni almashtirishni, narxini kamaytirishni yoki pulini qaytarishni talab qilishga haqli.`,
        "Talabim qondirilmasa, sudga murojaat qilaman (da'vo berishda iste'molchi davlat bojidan ozod) va yetkazilgan zarar hamda ma'naviy zararni undirishni so'rayman.",
      ],
      requests: [`To'langan ${money(v.price)}ni qaytarishni yoki tovarni sifatlisiga almashtirishni.`],
      attachments: ['Chek yoki to\'lov tasdig\'i nusxasi', 'Kafolat taloni (mavjud bo\'lsa)'],
    };
  },
};

export const zakalatTalab: DocTemplate = {
  id: 'zakalat_talab',
  title: "Zakalatni (garov pulini) qaytarish to'g'risida talabnoma",
  short: 'Ijara tugagach uy egasidan zakalatni qaytarib olish',
  category: 'uy',
  fields: text([
    { key: 'landlord', label: 'Uy egasi F.I.Sh.', type: 'select' },
    { key: 'landlord_address', label: 'Uy egasining manzili', type: 'select', optional: true },
    ...PERSON,
    { key: 'property', label: 'Ijaraga olingan uy manzili', type: 'select' },
    { key: 'lease_start', label: 'Ijara boshlangan sana', type: 'date' },
    { key: 'lease_end', label: 'Uy topshirilgan (ijara tugagan) sana', type: 'date' },
    { key: 'deposit', label: 'Zakalat summasi', type: 'money' },
    { key: 'contract', label: 'Zakalat berilganini nima tasdiqlaydi?', type: 'select', hint: "Masalan: yozma shartnoma, tilxat, o'tkazma cheki" },
  ]),
  render(v) {
    const calc = qarzFoiz.compute({ debt: v.deposit, from: v.lease_end });
    const interest = 'missing' in calc ? B : calc.headline;
    return {
      header: [`${s(v.landlord)}ga`, `Manzil: ${s(v.landlord_address)}`, `${s(v.plaintiff)}dan`, `Manzil: ${s(v.plaintiff_address)}`, `Tel: ${s(v.plaintiff_phone)}`],
      title: 'TALABNOMA',
      subtitle: "zakalat (garov) pulini qaytarish to'g'risida",
      paragraphs: [
        `${dt(v.lease_start)}-dan boshlab men sizdan ${s(v.property)} manzilidagi uyni ijaraga oldim. Ijara boshida sizga ${money(v.deposit)} miqdorida zakalat (garov puli) to'ladim. Buni ${s(v.contract)} tasdiqlaydi.`,
        `${dt(v.lease_end)} kuni ijara tugadi va uy sizga topshirildi. Zakalat hozirgacha qaytarilmadi.`,
        `Zakalat ijara majburiyatlari bajarilishini ta'minlash uchun berilgan pul bo'lib, majburiyat bajarilgach qaytarilishi lozim. Uni asossiz ushlab turish Fuqarolik kodeksiga zid. Kodeksning 327-moddasiga ko'ra, pulni qaytarishdan bo'yin tovlanganda unga foiz hisoblanadi: hozircha taxminan ${interest}.`,
        "Talabim qondirilmasa, sudga murojaat qilib, zakalatni, foizlarni va sud xarajatlarini undirishni so'rashga majbur bo'laman.",
      ],
      requests: [`Talabnoma olingan kundan boshlab 10 kun ichida ${money(v.deposit)} zakalatni menga qaytarishni.`],
      attachments: ["Ijara shartnomasi yoki tilxat nusxasi (mavjud bo'lsa)", "Zakalat to'langanini tasdiqlovchi hujjat (o'tkazma, tilxat, guvohlar)", "Uy topshirilganini tasdiqlovchi hujjat yoki yozishmalar"],
    };
  },
};

export const DOCUMENTS: Record<string, DocTemplate> = Object.fromEntries(
  [alimentDavo, qarzDavo, ishHaqiTalab, istemolchiPretenziya, zakalatTalab].map((d) => [d.id, d]),
);

export const docDate = today;

/** Word ochadigan HTML (.doc) — brauzerda yuklab olish va Telegram'ga yuborish uchun bir xil */
export function renderDocHtml(d: DocBody): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<html><head><meta charset="utf-8"><style>body{font-family:'Times New Roman';font-size:14pt;line-height:1.5}.h{margin-left:55%}.c{text-align:center}p{text-indent:1.25cm;text-align:justify}</style></head><body>
<div class="h">${d.header.filter(Boolean).map(esc).join('<br>')}</div><br>
<p class="c"><b>${esc(d.title)}</b>${d.subtitle ? '<br>' + esc(d.subtitle) : ''}</p>
${d.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
<p>Yuqoridagilarga asosan, <b>SO'RAYMAN:</b></p>
${d.requests.map((r, i) => `<p>${i + 1}. ${esc(r)}</p>`).join('')}
<p><b>Ilovalar:</b></p>${d.attachments.map((a, i) => `<p>${i + 1}. ${esc(a)}</p>`).join('')}
<br><p>Sana: ${docDate()} &nbsp;&nbsp;&nbsp;&nbsp; Imzo: ____________</p></body></html>`;
}

/** Fayl nomi 60 belgidan oshsa so'z o'rtasidan emas, oxirgi butun so'zdan keyin kesiladi (ilgari 50 belgida "…talabno.doc" bo'lib qolardi) */
export const docFileName = (t: DocTemplate) => {
  const n = t.title.replace(/[^\p{L}\d ]/gu, '').replace(/\s+/g, ' ').trim();
  const cut = n.length > 60 ? n.slice(0, n.lastIndexOf(' ', 60)) : n;
  return `${cut}.doc`;
};
