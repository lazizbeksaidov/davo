// Adliya vazirligining ochiq advokatlar reyestri (e-advokat.uz, «Advokatlar» bo'limi).
// Advokat Davo ro'yxatiga qo'shilayotganda shu yerdan tekshiriladi: Telegram raqami reyestrdagi raqamga mos kelsa — bu o'sha advokat,
// ismi va litsenziya holati ham reyestrdan olinadi (o'zi yozgan ism emas).
// Bu — saytning hammaga ochiq qidiruvi ishlatadigan manzil: kalit so'ralmaydi. Reyestr ko'chirib olinmaydi — bitta tekshiruv 4 tagacha so'rov.

const ENDPOINT = 'https://api.e-advokat.uz/api/v.1/getInfo/lawyerList';
/** Reyestr shuncha vaqtda javob bermasa — «hozir javob bermayapti»: advokat keyinroq qayta urinadi (tekshiruvsiz hech kim qo'shilmaydi) */
const TIMEOUT_MS = 7000;
/** Telefonning qo'shimcha ko'rinishlari (yaxlit yetti raqam, probel bilan) shuncha kutiladi: ular javobni asosiy so'rovlardan uzoq ushlab turmasin */
const EXTRA_TIMEOUT_MS = 4000;
/** Bitta so'rovda so'raladigan yozuvlar: ism bo'yicha qidiruvda mos kelganlar shundan ko'p bo'lsa, keyingi sahifa ham o'qiladi */
const PAGE = 100;
/** Ism bo'yicha zaxira qidiruvda eng ko'pi shuncha sahifa o'qiladi */
const MAX_PAGES = 2;

/** Reyestrdagi bitta advokat (faqat bizga kerak maydonlar) */
export interface RegRecord {
  id: number;
  /** Reyestrdagidek: «RAMAZANOV SHOHZOD RUSTAM O‘G‘LI» */
  fullName: string;
  last: string;
  first: string;
  middle: string;
  /** Litsenziya faol (reyestrda `status: LICENSED`). To'xtatilgan yoki tugatilgan litsenziya — false */
  licensed: boolean;
  /** Litsenziyaning reyestr raqami (bo'lmasa — bo'sh satr) */
  licNumber: string;
  /** Litsenziya berilgan sana, YYYY-MM-DD */
  since: string | null;
  /** Ixtisoslik: «Fuqarolik va iqtisodiy sud ishlarini yuritish» */
  licType: string | null;
  /** Advokatlik tuzilmasi */
  firm: string | null;
  /** Viloyat: «Samarqand viloyati» */
  region: string | null;
  /** Tuman yoki shahar */
  district: string | null;
  /** Reyestrdagi telefonlar, 9 xonali ko'rinishda (998 siz): «940251070». Yozilmagan yoki «000…» bo'lsa — bo'sh */
  phones: string[];
}

/**
 * ok: false — reyestr javob bermadi (vaqt tugadi, xato holat yoki tushunarsiz javob): natija «topilmadi» emas, «noma'lum».
 * partial — javob bitta sahifaga sig'madi: ro'yxat to'liq emas, undagi yagona yozuvni «yagona» deb bo'lmaydi.
 */
export type RegLookup<T> = { ok: true; value: T; partial?: boolean } | { ok: false };

/** Apostrofning hamma ko'rinishlari: reyestrda o‘ va g‘ U+2018 bilan yozilgan, odamlar esa ' ʻ ’ ` bilan yozadi */
const APOS = /[‘’ʻʼ'`´ʹ]/g;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
// Reyestr satrlari kesib olinadi: buzuq (juda uzun) yozuv Telegram xabarini 4096 belgidan oshirib, uni jimgina yo'qotib qo'ymasin
const cut = (v: unknown, max: number): string => str(v).slice(0, max).trim();
const orNull = (v: unknown, max: number): string | null => cut(v, max) || null;

/**
 * Telefon raqamining 9 xonali milliy ko'rinishi: «+998 (94) 025-10-70» → «940251070». Telegram raqamni «998…» yoki «+998…» ko'rinishida beradi.
 * O'zbekiston raqami bo'lmasa yoki to'ldirilmagan («000000000») bo'lsa — null.
 */
export function nationalNumber(raw: unknown): string | null {
  const d = (typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '').replace(/\D/g, '');
  const n = d.length === 12 && d.startsWith('998') ? d.slice(3) : d.length === 9 ? d : '';
  return n && !n.startsWith('0') && !/^(\d)\1{8}$/.test(n) ? n : null;
}

/** Bitta maydonda bir nechta raqam yozilgan bo'lishi mumkin («…, …»): hammasi olinadi */
function phonesOf(...fields: unknown[]): string[] {
  const out = new Set<string>();
  for (const f of fields) {
    const s = str(f);
    for (const part of [s, ...s.split(/[,;/]/)]) {
      const n = nationalNumber(part);
      if (n) out.add(n);
    }
  }
  return [...out];
}

/** «01-12-2026» → «2026-12-01» */
function isoDate(v: unknown): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(str(v));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Reyestr javobidagi bitta yozuv → RegRecord. Ism yoki raqami yo'q yozuv — null. */
export function toRecord(x: unknown): RegRecord | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  const id = typeof r.id === 'number' && Number.isSafeInteger(r.id) ? r.id : null;
  const last = cut(r.lastName, 60);
  const first = cut(r.firstName, 60);
  if (id === null || !last || !first) return null;
  const middle = cut(r.parentName, 60);
  return {
    id,
    fullName: cut(r.fullName, 190) || [last, first, middle].filter(Boolean).join(' '),
    last,
    first,
    middle,
    licensed: r.status === 'LICENSED',
    licNumber: cut(r.regNumber, 40),
    since: isoDate(r.beginDate),
    licType: orNull(r.licenseTypeNameLt, 120),
    firm: orNull(r.contragentName, 120),
    region: orNull(r.regionParentNameLt, 60),
    district: orNull(r.regionNameLt, 60),
    phones: phonesOf(r.phone, r.mobilePhone),
  };
}

interface Page {
  list: RegRecord[];
  total: number;
  /** Reyestrda mos yozuvlar shu sahifadagidan ko'p (yaroqsiz deb tashlangan yozuvlar hisobga olinmaydi) */
  more: boolean;
}

/** Reyestr qidiruvi: `search` dagi har bir so'z ism yoki telefonning bir bo'lagi sifatida qidiriladi. Xato chiqarmaydi. */
async function search(query: string, page = 0, ms = TIMEOUT_MS): Promise<RegLookup<Page>> {
  try {
    const res = await fetch(`${ENDPOINT}?search=${encodeURIComponent(query)}&contragentId=&regionId=`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ page, limit: PAGE }),
      signal: AbortSignal.timeout(ms),
    });
    if (!res.ok) return { ok: false };
    const body = (await res.json()) as { list?: unknown; total?: unknown } | null;
    if (!body || !Array.isArray(body.list)) return { ok: false };
    const list = body.list.map(toRecord).filter((r): r is RegRecord => r !== null);
    const total = typeof body.total === 'number' ? body.total : list.length;
    return { ok: true, value: { list, total, more: total > body.list.length } };
  } catch (e) {
    console.error('registry', String(e).slice(0, 120));
    return { ok: false };
  }
}

/**
 * Shu telefon raqami yozilgan advokatlar (litsenziyasi faol bo'lmaganlari ham — chaqiruvchi `licensed` ni o'zi tekshiradi).
 * Odatda bitta yozuv; bitta raqam bir nechta advokatda bo'lsa (tuzilmaning umumiy raqami) — hammasi qaytadi.
 * Reyestr raqamni har xil yozuvda saqlaydi va faqat aynan yozilgan bo'lakni topadi, shuning uchun raqam har doim HAMMA ko'rinishda
 * so'raladi va natijalar yozuv raqami bo'yicha birlashtiriladi. Birinchi topilgan ko'rinishda to'xtab qolinsa, boshqa ko'rinishda
 * yozilgan ikkinchi advokat ko'rinmay qolardi va umumiy raqam «yagona» bo'lib chiqardi (uning egasi o'zi tasdiqlanib ketardi).
 */
export async function findByPhone(phone: unknown): Promise<RegLookup<RegRecord[]>> {
  const n = nationalNumber(phone);
  if (!n) return { ok: true, value: [] };
  const tail = [n.slice(2, 5), n.slice(5, 7), n.slice(7)];
  // Asosiy ikki ko'rinish — yaxlit to'qqiz raqam va chiziqchali oxirgi yetti raqam («998 (94) 503-13-00»). Qo'shimcha ikkitasi —
  // yaxlit yetti raqam («(94) 5031300») va probel bilan ajratilgan guruhlar («94 503 13 00»; har bir guruh alohida so'z bo'lib qidiriladi)
  const [plain, dashed, ...extra] = await Promise.all([search(n), search(tail.join('-')), search(tail.join(''), 0, EXTRA_TIMEOUT_MS), search(tail.join(' '), 0, EXTRA_TIMEOUT_MS)]);
  // Asosiy ko'rinishlardan biri javob bermasa — natija noma'lum. Qo'shimchalari imkon qadar: javob bermasa, asosiy natija o'zgarmaydi
  if (!plain.ok || !dashed.ok) return { ok: false };
  const found = new Map<number, RegRecord>();
  for (const p of [plain, dashed, ...extra]) if (p.ok) for (const r of p.value.list) if (r.phones.includes(n)) found.set(r.id, r);
  const partial = plain.value.more || dashed.value.more;
  return { ok: true, value: [...found.values()], ...(partial ? { partial } : {}) };
}

// ---------- ism bo'yicha qidiruv ----------

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's',
  т: 't', у: 'u', ф: 'f', х: 'x', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '‘', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o‘', қ: 'q', ғ: 'g‘', ҳ: 'h',
};

const CYR_VOWELS = 'аоуэиўеёюя';

/** Kirillda yozilgan ism lotinga o'giriladi (reyestr lotinda). Pasportdagi yozuv boshqacha bo'lishi mumkin (Х → X yoki H) — unda advokat lotinda yozadi */
function latin(s: string): string {
  return s.toLowerCase().replace(/[\u0400-\u04FF]/g, (ch, i: number, all: string) => {
    // «е» so'z boshida va unlidan keyin «ye»: Елена → Yelena, Тоғаева → Tog‘ayeva
    if (ch === 'е' && (i === 0 || !/\p{L}/u.test(all[i - 1]) || CYR_VOWELS.includes(all[i - 1]))) return 'ye';
    return CYR[ch] ?? '';
  });
}

/** Odam yozgan ism → so'zlar (lotin, katta harf, apostroflar bir xil ko'rinishda — U+2018) */
export function nameTokens(input: unknown): string[] {
  return latin(typeof input === 'string' ? input.normalize('NFKC') : '')
    .replace(APOS, '‘')
    .replace(/[^\p{L}‘\s-]/gu, ' ')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

/** Solishtirish kaliti: apostrof va chiziqchasiz katta harflar («TOG‘AYEVA» va «Togayeva» bir xil) */
const key = (s: string) => s.normalize('NFKC').toUpperCase().replace(APOS, '').replace(/[^\p{L}]/gu, '');

/**
 * So'zning reyestr qidiruviga xavfsiz bo'lagi. Reyestr faqat aynan o'zidagi yozuvni topadi («tog'ayeva» ni «TOG‘AYEVA» dan topmaydi),
 * odam esa apostrofni boshqacha yozadi yoki umuman yozmaydi. Apostrof faqat «o» va «g» dan keyin keladi, shuning uchun so'z shu harflardan
 * keyin va yozilgan apostroflarda bo'linadi: eng uzun bo'lak ichida apostrof bo'lishi mumkin emas («TOGAYEVA» → «AYEVA»).
 */
function fragment(token: string): string {
  const pieces = token.split('‘').flatMap((p) => p.split(/(?<=[OG])/));
  const best = pieces.reduce((a, b) => (b.length > a.length ? b : a), '');
  return best.length >= 3 ? best : token.replace(/‘/g, '');
}

/** Ota ismining o'zagi: «RUSTAMOVICH» va «RUSTAM O‘G‘LI» bir odamniki — birinchi to'rt harf solishtiriladi */
const fatherRoot = (s: string) => key(s).replace(/(OVICH|EVICH|OVNA|EVNA|OGLI|UGLI|QIZI|KIZI)$/, '').slice(0, 4);

/**
 * Ism va familiya bo'yicha advokatlar (litsenziyasi faol bo'lmaganlari ham). Familiya va ism to'liq mos kelishi shart (tartibi farqsiz, apostrofsiz
 * solishtiriladi); ota ismi yozilgan bo'lsa, adashlar orasidan mosi tanlanadi. Ikki so'zdan kam yozilgan bo'lsa — bo'sh ro'yxat.
 */
export async function findByName(input: unknown): Promise<RegLookup<RegRecord[]>> {
  const tokens = nameTokens(input);
  if (tokens.length < 2) return { ok: true, value: [] };
  const [a, b, c] = tokens;
  const [ka, kb, kc] = [key(a), key(b), key(c ?? '')];
  if (ka.length < 2 || kb.length < 2) return { ok: true, value: [] };
  const pair = (x: string, y: string) => [x, y].sort().join(' ');
  // Familiya yoki ism reyestrda ikki so'zdan iborat bo'lishi mumkin («ABDUL AZIZ», «MIRZO ULUG‘BEK»): uchinchi so'z qo'shnisiga
  // ulab ham solishtiriladi — aks holda bunday advokat ism bo'yicha hech qachon topilmasdi
  const wants = new Set([pair(ka, kb), ...(kc ? [pair(ka + kb, kc), pair(ka, kb + kc)] : [])]);
  const same = (r: RegRecord) => wants.has(pair(key(r.last), key(r.first)));
  const found = new Map<number, RegRecord>();
  const take = (p: Page) => p.list.filter(same).forEach((r) => found.set(r.id, r));

  // 1) Ikkala so'zning xavfsiz bo'laklari bilan: apostrof qanday yozilganidan qat'i nazar topadi
  const first = await search(`${fragment(a)} ${fragment(b)}`);
  if (!first.ok) return first;
  take(first.value);
  // 2) Topilmadi: so'zlarning o'zi bilan (bo'laklar juda umumiy bo'lib, mos yozuv birinchi sahifaga sig'magan bo'lishi mumkin)
  if (!found.size && first.value.total > first.value.list.length) {
    const exact = await search(`${a} ${b}`);
    if (!exact.ok) return exact;
    take(exact.value);
  }
  // 3) Baribir topilmadi: bitta so'zning eng uzun bo'lagi bilan (ikkinchi so'zda yozilmay qolgan tutuq belgisi bo'lsa — «Maruf» / «MA’RUF»)
  if (!found.size) {
    const wide = [fragment(a), fragment(b)].sort((x, y) => y.length - x.length)[0];
    for (let page = 0; page < MAX_PAGES; page++) {
      const more = await search(wide, page);
      if (!more.ok) return more;
      take(more.value);
      if (found.size || (page + 1) * PAGE >= more.value.total) break;
    }
  }
  let list = [...found.values()];
  // Adashlar: ota ismi yozilgan bo'lsa, shunga mosi qoladi (hech biri mos kelmasa — hammasi qaytadi, chaqiruvchi aniqlashtiradi)
  if (list.length > 1 && tokens.length > 2) {
    const root = fatherRoot(tokens.slice(2).join(' '));
    const narrowed = root.length >= 3 ? list.filter((r) => fatherRoot(r.middle) === root) : [];
    if (narrowed.length) list = narrowed;
  }
  return { ok: true, value: list };
}

// ---------- ko'rsatish ----------

/** Ota ismidagi qo'shimcha so'zlar kichik harfda yoziladi: «Rustam o‘g‘li» */
const PARTICLES = new Set(['OGLI', 'UGLI', 'QIZI', 'KIZI']);
const titleWord = (w: string) => (PARTICLES.has(key(w)) ? w.toLowerCase() : w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '');
/** «VOXIDJON-O‘G‘LI» → «Voxidjon-o‘g‘li» */
const title = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.split('-').map(titleWord).join('-'))
    .join(' ');

/** Ro'yxatda ko'rinadigan ism: «Ramazanov Shohzod» */
export const prettyName = (r: Pick<RegRecord, 'last' | 'first'>): string => `${title(r.last)} ${title(r.first)}`.trim().slice(0, 60);
/** To'liq ism: «Ramazanov Shohzod Rustam o‘g‘li» */
export const prettyFullName = (r: Pick<RegRecord, 'last' | 'first' | 'middle'>): string => [title(r.last), title(r.first), title(r.middle)].filter(Boolean).join(' ').slice(0, 90);
/** Advokatning o'ziga ko'rsatiladigan yashirilgan raqam: «+998 94 *** ** 70» */
export const maskPhone = (national: string): string => (/^\d{9}$/.test(national) ? `+998 ${national.slice(0, 2)} *** ** ${national.slice(7)}` : '');
