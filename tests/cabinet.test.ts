// Advokat kabineti va fuqaro so'rovi (ilova tomoni): server javobini tushunish, maxfiylik, havolalar va matnlar.
// Faqat sof funksiyalar — brauzer ham, tarmoq ham kerak emas.
import { describe, expect, it } from 'vitest';
import { asLawyerState } from '../src/account';
import { LANGS } from '../src/domain/lang';
import { LAW_REGIONS } from '../src/domain/lawyers';
import { TERMS_SECTIONS } from '../src/domain/terms';
import {
  ago,
  applyTake,
  asCabinet,
  asDirectory,
  asLead,
  cabinetOutcome,
  cleanText,
  clearsDraft,
  contactLink,
  IDLE_MS,
  inTelegram,
  initialOf,
  LEAD_BATCH,
  LEAD_TAKE_DAILY,
  NEED_TEXT_MAX,
  needBody,
  needOutcome,
  needReady,
  noteText,
  opensCabinet,
  parseDraft,
  profileNotice,
  REFRESH_MS,
  regDate,
  refreshDue,
  reloadsAfterTake,
  takeOutcome,
  tintOf,
  viewOf,
} from '../src/components/cabinet/logic';
import { CABINET_TEXT } from '../src/components/cabinet/text';
import { LEAD_BATCH as SERVER_BATCH, LEAD_TAKE_DAILY as SERVER_TAKE_DAILY, LEAD_TEXT_MAX, type Cabinet } from '../src/server/leads';

const lead = (over: Record<string, unknown> = {}) => ({ id: 'abc123defg', area: 'oila', region: 'Samarqand', text: 'Aliment undirish kerak', createdAt: 1_000, state: 'new', ...over });
const client = { name: 'Ali Valiyev', username: 'ali_v', tgId: 77001 };
const cabinet = (leads: unknown[], stats?: unknown): Cabinet => asCabinet({ profile: { name: 'Advokat Karimov', username: 'karimov_adv', area: 'oila', region: 'Toshkent shahri' }, stats, leads })!;

describe('hisobdagi advokat holati', () => {
  it("tanish holatlar o'tadi, qolgan hammasi — advokat emas", () => {
    for (const s of ['draft', 'pending', 'approved', 'rejected']) expect(asLawyerState(s)).toBe(s);
    for (const junk of [undefined, null, '', 'APPROVED', 'admin', 1, true, {}]) expect(asLawyerState(junk)).toBeNull();
  });
});

describe('sahifa: kabinet qachon ochiladi', () => {
  it('botdagi «Kabinet» tugmasi manzilga ?open=cabinet qo‘shadi', () => {
    expect(opensCabinet('?v=1x2y3z&open=cabinet')).toBe(true);
    expect(opensCabinet('?open=cabinet')).toBe(true);
    for (const q of ['', '?v=1x2y3z', '?open=profile', '?open=', '?cabinet=1']) expect(opensCabinet(q)).toBe(false);
  });

  it('Telegram ichida ochilgani manzilning # qismidan bilinadi', () => {
    expect(inTelegram('#tgWebAppData=query_id%3DAAE&tgWebAppVersion=9.1')).toBe(true);
    for (const h of ['', '#', '#section', '#tgWebAppVersion=9.1']) expect(inTelegram(h)).toBe(false);
  });

  it("kabinet faqat tasdiqlangan advokatga; u o'zi boshqa bo'limni tanlamaguncha birinchi turadi", () => {
    expect(viewOf(true, null)).toBe('cabinet');
    expect(viewOf(true, 'directory')).toBe('directory');
    expect(viewOf(true, 'cabinet')).toBe('cabinet');
    expect(viewOf(false, null)).toBe('directory');
    expect(viewOf(false, 'cabinet')).toBe('directory'); // tasdiq olib tashlansa, tanlov kabinetni ochib bermaydi
  });

  it("yo'nalish rangi va ismning bosh harfi", () => {
    expect(tintOf('oila')).toBe('tint-oila');
    expect(tintOf('fuqarolik')).toBe('tint-qarz');
    for (const a of [null, undefined, '', 'nomalum', 'constructor']) expect(tintOf(a)).toBe('tint-sud');
    expect(initialOf('  alisher')).toBe('A');
    expect(initialOf('😀 Ali')).toBe('😀'); // ikki bo'lakli belgi yarmidan kesilmaydi
    expect(initialOf('')).toBe('');
  });
});

describe("ochiq ro'yxat: server javobi", () => {
  const card = { name: 'Advokat Karimov', username: 'karimov_adv', area: 'oila', region: 'Toshkent shahri' };

  it("yuklab bo'lmagan ro'yxat bo'sh ro'yxat bilan adashtirilmaydi", () => {
    expect(asDirectory(200, { lawyers: [] })).toEqual([]); // haqiqatan bo'sh: «ro'yxat to'ldirilmoqda»
    expect(asDirectory(200, { lawyers: [card] })).toEqual([card]);
    // Tarmoq uzildi, cheklov, server yoki baza xatosi, tushunarsiz javob — hammasi «yuklab bo'lmadi»
    for (const [status, body] of [[0, null], [429, { error: 'x' }], [500, null], [503, { error: 'unavailable' }], [200, null], [200, {}], [200, { lawyers: 'x' }], [200, '<html>']] as const) expect(asDirectory(status, body)).toBeNull();
  });

  it("yaroqsiz yozuv tashlanadi, ortiqcha maydon sahifaga o'tmaydi", () => {
    const got = asDirectory(200, { lawyers: [card, null, 'x', { ...card, username: 'a b' }, { ...card, username: 'evil/../x' }, { ...card, username: '@Vali_2001', tgId: 77001, lastLeadAt: 5 }] });
    expect(got).toEqual([card, { ...card, username: 'Vali_2001' }]);
    // Ismi bo'sh advokat ro'yxatdan tushib qolmaydi: o'rniga username ko'rinadi
    expect(asDirectory(200, { lawyers: [{ ...card, name: '  ' }] })).toEqual([{ ...card, name: '@karimov_adv' }]);
  });

  it("reyestr belgisi faqat aniq `true` bo'lsa; tuzilma faqat tasdiqlangan advokatda", () => {
    const one = { ...card, username: 'adv_one' };
    const two = { ...card, username: 'adv_two' };
    const three = { ...card, username: 'adv_three' };
    // Tartib serverdagidek qoladi; telefon, litsenziya raqami va reyestr obyekti kartochkaga o'tmaydi
    const got = asDirectory(200, { lawyers: [{ ...one, verified: true, firm: '  «Himoya» byurosi ' }, { ...two, verified: 'true', firm: 'Soxta' }, { ...three, verified: true, firm: '', phone: '+998901112233', reg: { licNumber: '123' } }, { ...card, firm: 'Soxta' }] });
    expect(got).toEqual([{ ...one, verified: true, firm: '«Himoya» byurosi' }, two, { ...three, verified: true }, card]);
  });

  it('xato matni uch tilda, topshiriqdagidek', () => {
    expect(CABINET_TEXT.uz.list.failedTitle).toBe("Ro'yxatni yuklab bo'lmadi");
    for (const l of LANGS) for (const text of Object.values(CABINET_TEXT[l].list)) expect(text.length).toBeGreaterThan(5);
  });
});

describe("fuqaro so'rovi: yuboriladigan ma'lumot", () => {
  it("bo'sh maydonlar yuborilmaydi, til doim boradi", () => {
    expect(needBody({}, 'uz')).toEqual({ action: 'need', lang: 'uz' });
    expect(needBody({ area: null, region: '', text: '   \n ' }, 'ru')).toEqual({ action: 'need', lang: 'ru' });
    expect(needBody({ area: 'mehnat', region: 'Samarqand', text: '  Oylik berilmayapti  ' }, 'en')).toEqual({ action: 'need', lang: 'en', area: 'mehnat', region: 'Samarqand', text: 'Oylik berilmayapti' });
  });

  it("ro'yxatda yo'q yo'nalish va hudud tashlanadi", () => {
    expect(needBody({ area: 'soliq', region: 'Moskva', text: 'savol' }, 'uz')).toEqual({ action: 'need', lang: 'uz', text: 'savol' });
    expect(needBody({ area: 'toString', region: 'Andijon' }, 'uz')).toEqual({ action: 'need', lang: 'uz', region: 'Andijon' });
    for (const region of LAW_REGIONS) expect(needBody({ region }, 'uz').region).toBe(region);
  });

  it('pasport, JShShIR va karta raqamlari brauzerdan chiqmasdan yashiriladi', () => {
    const text = needBody({ text: 'Pasportim AB1234567, JShShIR 31234567890123, karta 8600 1234 5678 9012. Qarz 15 000 000 so‘m.' }, 'uz').text!;
    expect(text).toContain('[PASPORT]');
    expect(text).toContain('[JSHSHIR]');
    expect(text).toContain('[KARTA]');
    expect(text).not.toMatch(/AB1234567|31234567890123|8600 1234/);
    expect(text).toContain('15 000 000'); // summa joyida qoladi
  });

  it('matn serverdagi chegaradan oshmaydi; yashirish qirqishdan oldin bajariladi', () => {
    expect(NEED_TEXT_MAX).toBe(LEAD_TEXT_MAX);
    expect(cleanText('a'.repeat(2000))).toHaveLength(NEED_TEXT_MAX);
    // Raqam chegaraga to'g'ri kelsa ham yarmi ochiq qolmaydi
    const cut = cleanText('a'.repeat(NEED_TEXT_MAX - 8) + ' 31234567890123');
    expect(cut).not.toMatch(/\d{4}/);
    expect(cleanText('x'.repeat(NEED_TEXT_MAX - 1) + '😀')).toHaveLength(NEED_TEXT_MAX - 1); // emoji yarmidan kesilmaydi
    expect(cleanText('bir\r\n\r\n\r\n\r\nikki  \nuch')).toBe('bir\n\nikki\nuch');
  });

  it("yo'nalish ham, matn ham bo'lmasa yuborishga arzimaydi", () => {
    expect(needReady({})).toBe(false);
    expect(needReady({ region: 'Samarqand', text: '  ' })).toBe(false);
    expect(needReady({ area: 'soliq' })).toBe(false);
    expect(needReady({ area: 'uy' })).toBe(true);
    expect(needReady({ text: 'Ijara garovini qaytarmayapti' })).toBe(true);
  });

  it('saqlangan qoralama: buzilgan yozuv sahifani buzmaydi', () => {
    expect(parseDraft(null)).toEqual({});
    expect(parseDraft('{')).toEqual({});
    expect(parseDraft('"matn"')).toEqual({});
    expect(parseDraft(JSON.stringify({ area: 'oila', region: 'Buxoro', text: 'Savol' }))).toEqual({ area: 'oila', region: 'Buxoro', text: 'Savol' });
    expect(parseDraft(JSON.stringify({ area: null, text: '' }))).toEqual({ area: null }); // "ataylab tanlanmagan" saqlanadi
    expect(parseDraft(JSON.stringify({ area: 'soliq', region: 5, text: 'x'.repeat(5000) }))).toEqual({ text: 'x'.repeat(NEED_TEXT_MAX) });
  });
});

describe("fuqaro so'rovi: server javobi", () => {
  it('yuborildi, navbatda yoki shu sutkada allaqachon bor', () => {
    expect(needOutcome(200, { ok: true, sent: 3, again: false })).toEqual({ kind: 'sent', sent: 3 });
    expect(needOutcome(200, { ok: true, sent: 1, again: false })).toEqual({ kind: 'sent', sent: 1 });
    expect(needOutcome(200, { ok: true, sent: 0, again: false })).toEqual({ kind: 'queued' });
    expect(needOutcome(200, { ok: true, sent: 0, again: true })).toEqual({ kind: 'again' });
    expect(needOutcome(200, { ok: true, sent: 2, again: true })).toEqual({ kind: 'again' }); // "again" ustun: yangi so'rov yuborilmagan
  });

  it("xatolar: sessiya, cheklov, tarmoq va tushunarsiz javob", () => {
    expect(needOutcome(401, { error: 'session' })).toEqual({ kind: 'auth' });
    expect(needOutcome(429, null)).toEqual({ kind: 'busy' });
    for (const [status, body] of [[0, null], [500, null], [503, { error: 'unavailable' }], [200, null], [200, { ok: false }], [200, 'ok'], [415, { error: 'type' }]] as const) expect(needOutcome(status, body)).toEqual({ kind: 'error' });
  });

  it("ochiq so'rov bor degan javobda yozilgan matn o'chirilmaydi: forma faqat so'rov qabul qilinganda tozalanadi", () => {
    expect(clearsDraft(needOutcome(200, { ok: true, sent: 2, again: false }))).toBe(true);
    expect(clearsDraft(needOutcome(200, { ok: true, sent: 0, again: false }))).toBe(true);
    expect(clearsDraft(needOutcome(200, { ok: true, sent: 0, again: true }))).toBe(false); // yangisi yuborilmadi
    for (const [status, body] of [[401, null], [429, null], [0, null], [503, { error: 'unavailable' }]] as const) expect(clearsDraft(needOutcome(status, body))).toBe(false);
  });

  it("matnlar: nechta advokatga ketgani aytiladi", () => {
    expect(CABINET_TEXT.uz.need.sent(3)).toBe("So'rovingiz 3 ta advokatga yuborildi. Birinchi qabul qilgan advokat bilan «Suhbatlarim» bo'limida yozishasiz.");
    // Matndagi kontaktlar serverda yashiriladi (leads.ts, draftLead): fuqaro buni yozishdan oldin biladi — uch tilda ham
    expect(CABINET_TEXT.uz.need.privacy).toBe("Ism va Telegram manzilingiz faqat so'rovni qabul qilgan advokatga ko'rinadi. Davo bilan suhbatingiz bo'lsa, undan qisqa AI xulosa ham so'rov bilan boradi. Pasport va JShShIR raqamlarini yozmang; telefon raqami, @username, havola va e-pochta manzili matndan yashiriladi.");
    // Yozishma Davo ichida: hech bir matn «advokat Telegramda yozadi» yoki «kontakt beriladi» deb va'da qilmaydi
    for (const l of LANGS) expect(JSON.stringify([CABINET_TEXT[l].need, CABINET_TEXT[l].cab, CABINET_TEXT[l].need.sent(3), CABINET_TEXT[l].need.heroSub(3), CABINET_TEXT[l].cab.how(3)]), l).not.toMatch(/Telegram(da|'da| orqali) yoz|kontakt|напишет вам в Telegram|онтакт|write to you on Telegram|writes to you on Telegram|contact/);
    for (const l of LANGS) expect(CABINET_TEXT[l].need.privacy).toMatch(/@username.*(yashiriladi|скрываются|are hidden)/);
    expect(CABINET_TEXT.ru.need.sent(1)).toContain('1 адвокату');
    expect(CABINET_TEXT.ru.need.sent(3)).toContain('3 адвокатам');
    expect(CABINET_TEXT.en.need.sent(1)).toContain('1 lawyer.');
    expect(CABINET_TEXT.en.need.sent(2)).toContain('2 lawyers.');
  });

  it("matnlar: yuborilmagan so'rov «yuborildi» deb ko'rsatilmaydi, bajarilmaydigan va'da berilmaydi", () => {
    const uz = CABINET_TEXT.uz.need;
    expect(uz.againTitle).toBe("Sizda ochiq so'rov bor");
    expect(uz.again).toBe("Bugun yuborgan so'rovingiz hali ochiq — yangisi yuborilmadi. Advokat qabul qilsa, bot sizga xabar beradi.");
    expect(uz.queued).toBe("So'rovingiz bizga yetib keldi, lekin hozircha hech bir advokatga yetib bormadi. Advokat qabul qilsa, bot sizga xabar beradi.");
    expect(uz.verify).toBe("Ro'yxatdagi belgili advokatlar Adliya vazirligi reyestri bo'yicha tekshirilgan. Belgisi yo'q advokatdan kelishishdan oldin guvohnomasini so'rang. Hech kimga oldindan pul o'tkazmang.");
    for (const l of LANGS) {
      const T = CABINET_TEXT[l].need;
      // «Takror» holati «yuborildi» sarlavhasi bilan chiqmaydi va natijalar bir-biridan farq qiladi
      expect(new Set([T.sentTitle, T.queuedTitle, T.againTitle]).size).toBe(3);
      // «Mos advokat topilishi bilan xabar beramiz» kabi va'da qolmagan: bot faqat advokat qabul qilganda xabar beradi
      expect(`${T.queued} ${T.again}`).not.toMatch(/topil|найд|as soon as|is found/i);
      expect(T.verify.length).toBeGreaterThan(40);
      expect(T.backToText.length).toBeGreaterThan(5);
    }
  });
});

describe('kabinet: server javobi', () => {
  it("mijoz kontakti faqat advokat o'zi qabul qilgan so'rovda qoladi", () => {
    expect(asLead(lead({ state: 'mine', client, takenAt: 2_000 }))).toMatchObject({ state: 'mine', takenAt: 2_000, client });
    // Server adashib yuborsa ham: yangi yoki boshqa advokat olgan so'rovda ism, username va ID ko'rinmaydi
    for (const state of ['new', 'taken']) {
      const safe = asLead(lead({ state, client }))!;
      expect(safe.client).toBeUndefined();
      expect(JSON.stringify(safe)).not.toMatch(/Valiyev|ali_v|77001/);
    }
  });

  it("yaroqsiz yozuv tashlanadi, yetishmagan maydon sahifani buzmaydi", () => {
    for (const bad of [null, 'x', {}, lead({ id: '' }), lead({ id: 7 }), lead({ state: 'open' })]) expect(asLead(bad)).toBeNull();
    expect(asLead({ id: 'q1', state: 'new' })).toEqual({ id: 'q1', area: null, region: null, text: '', createdAt: 0, state: 'new' });
    const mine = asLead(lead({ state: 'mine', client: { name: '', username: '@Vali_2001', tgId: '12' } }))!;
    expect(mine.client).toEqual({ name: '', username: 'Vali_2001', tgId: 0 });
    expect(asLead(lead({ state: 'mine', client: { username: 'a b' } }))!.client).toBeUndefined();
  });

  it('savol matnidagi shaxsiy raqamlar ekranga ham chiqmaydi', () => {
    expect(asLead(lead({ text: 'Pasport AB1234567' }))!.text).toBe('Pasport [PASPORT]');
  });

  it("ro'yxat yangisidan eskisiga; sonlar kelmasa ro'yxatdan sanaladi", () => {
    const cab = cabinet([lead({ id: 'old', createdAt: 10 }), { id: 'broken' }, lead({ id: 'new', createdAt: 30 }), lead({ id: 'mid', createdAt: 20, state: 'mine', client })]);
    expect(cab.leads.map((l) => l.id)).toEqual(['new', 'mid', 'old']);
    expect(cab.stats).toEqual({ received: 3, taken: 1, open: 2 });
    expect(cabinet([], { received: 57, taken: 12, open: 0 }).stats).toEqual({ received: 57, taken: 12, open: 0 }); // server sonlari ustun (ro'yxat 40 ta bilan cheklangan)
    // Eski server reyestr maydonlarini yubormaydi: hammasi false, hech narsa va'da qilinmaydi
    expect(cab.profile).toEqual({ name: 'Advokat Karimov', username: 'karimov_adv', area: 'oila', region: 'Toshkent shahri', verified: false, hidden: false, review: false });
  });

  it('kabinet javobi: ochildi, sessiya eskirgan, advokat emas, xato', () => {
    expect(cabinetOutcome(200, { profile: { name: 'A' }, stats: {}, leads: [] }).kind).toBe('ok');
    expect(cabinetOutcome(401, { error: 'session' })).toEqual({ kind: 'auth' });
    expect(cabinetOutcome(403, { error: 'not_lawyer', status: 'pending' })).toEqual({ kind: 'denied' });
    for (const [status, body] of [[0, null], [429, null], [503, { error: 'unavailable' }], [200, null], [200, { lawyers: [] }], [200, { profile: {}, leads: 'x' }]] as const) expect(cabinetOutcome(status, body)).toEqual({ kind: 'error' });
  });
});

describe('kabinet: reyestr bo‘yicha tekshiruv', () => {
  const base = { name: 'Rustamov Javlon', username: 'javlon_adv', area: 'mehnat', region: 'Samarqand' };
  const reg = { fullName: 'Rustamov Javlon Baxtiyor o‘g‘li', firm: '«Adolat yo‘li» advokatlik firmasi', licType: 'Fuqarolik va iqtisodiy sud ishlarini yuritish', since: '2015-03-05' };
  const profileOf = (p: Record<string, unknown>) => asCabinet({ profile: p, stats: {}, leads: [] })!.profile;

  it('reyestr maydonlari faqat tasdiqlanganda va bo‘sh bo‘lmasa; sana faqat YYYY-MM-DD', () => {
    expect(profileOf({ ...base, ...reg, verified: true, hidden: false, review: false })).toEqual({ ...base, ...reg, verified: true, hidden: false, review: false });
    expect(profileOf({ ...base, ...reg, verified: false })).toEqual({ ...base, verified: false, hidden: false, review: false });
    expect(profileOf({ ...base, verified: true, fullName: '   ', firm: 7, licType: null, since: '05.03.2015' })).toEqual({ ...base, verified: true, hidden: false, review: false });
    // Mantiqiy maydonlar faqat aniq `true`; tasdiqlangan advokat «ko'rib chiqilmoqda» bo'lmaydi
    expect(profileOf({ ...base, verified: 'yes', hidden: 1, review: 'true' })).toMatchObject({ verified: false, hidden: false, review: false });
    expect(profileOf({ ...base, hidden: true, review: true })).toMatchObject({ verified: false, hidden: true, review: true });
    expect(profileOf({ ...base, verified: true, review: true })).toMatchObject({ verified: true, review: false });
  });

  it('qaysi profilga qaysi xabar chiqadi (ko‘rib chiqilayotgan ariza «yashirin» xabaridan ustun); litsenziya sanasi joriy tilda', () => {
    const cases = [[true, false, false], [false, false, true], [false, true, true], [false, true, false], [false, false, false]] as const;
    expect(cases.map(([verified, hidden, review]) => profileNotice({ verified, hidden, review }))).toEqual(['verified', 'review', 'review', 'hidden', 'offer']);
    expect((['uz', 'ru', 'en'] as const).map((l) => regDate('2015-03-05', l))).toEqual(['05.03.2015', '05.03.2015', '5 March 2015']);
    for (const bad of [undefined, '', '2015-13-01', '2015-00-10', '2015-03-00', '05.03.2015', '2015-3-5']) expect(regDate(bad, 'uz')).toBe('');
  });

  it('matnlar va shartlar: belgi so‘zi topshiriqdagidek, ortiqcha va‘da yo‘q', () => {
    expect([CABINET_TEXT.uz.mark, CABINET_TEXT.ru.mark, CABINET_TEXT.en.mark]).toEqual(["Reyestr bo'yicha tasdiqlangan", 'Проверен по реестру Минюста', 'Verified in the Ministry of Justice registry']);
    for (const l of LANGS) {
      const T = CABINET_TEXT[l].cab;
      // Tekshiruv faqat shaxs va litsenziyani ko'rsatadi: xizmat sifati yoki kafolat haqida gap yo'q
      expect(`${T.verify.offer} ${T.reg.source} ${CABINET_TEXT[l].need.verify}`).not.toMatch(/kafolat|гарант|guarantee/i);
      // Sabab — raqam bo'yicha avtomatik tasdiqlab bo'lmagani; «reyestrdagi telefon boshqa» deb da'vo qilinmaydi (u umumiy yoki umuman yo'q bo'lishi mumkin)
      expect(T.verify.review).toMatch(/raqam|номер|number/i);
      expect(T.verify.review).not.toMatch(/boshqa\.|отличается|differs/i);
      expect(T.takeHidden.length).toBeGreaterThan(20);
      expect(new Set([T.verify.reviewTitle, T.verify.hiddenTitle, T.verify.offerTitle]).size).toBe(3);
    }
    // Foydalanish shartlari: tekshiruv tartibi va telefon raqami qancha saqlanishi yozilgan
    const all = TERMS_SECTIONS.flatMap((s) => s.items).join('\n');
    expect(all).not.toContain('Davo uning advokatlik guvohnomasini tekshirmaydi');
    for (const part of ["Telegram'dagi telefon raqami reyestrdagi raqam bilan solishtiriladi", 'tekshiruv tugamaguncha saqlanadi', "admin arizani ko'rib chiqquncha saqlanadi", 'Davo ularning xizmati uchun javob bermaydi']) expect(all).toContain(part);
    // Chala qolgan tekshiruv va yuborilmagan ariza raqami qachon o'chishi kod bilan bir xil yozilgan (lawyer-verify.ts: 15 daqiqa, 7 kun)
    for (const part of ['kutish muddati (15 daqiqa) tugagach, navbatdagi tozalashda', "ariza yuborilmay qolsa — 7 kundan keyin o'chiriladi"]) expect(all).toContain(part);
    expect(all).not.toContain('advokat botga qaytganda');
  });
});

describe("kabinet: so'rovni qabul qilish", () => {
  it('server javobi natijaga aylanadi', () => {
    const ok = takeOutcome(200, { result: 'ok', lead: lead({ state: 'mine', client }) });
    expect(ok).toMatchObject({ kind: 'ok', lead: { state: 'mine', client } });
    expect(takeOutcome(409, { result: 'taken' })).toEqual({ kind: 'taken' });
    expect(takeOutcome(404, { result: 'gone' })).toEqual({ kind: 'gone' });
    expect(takeOutcome(403, { result: 'not_yours' })).toEqual({ kind: 'not_yours' });
    expect(takeOutcome(403, { result: 'not_lawyer' })).toEqual({ kind: 'not_lawyer' });
    // Yashirin profil: alohida natija — kabinet yopilmaydi, so'rov ostida nima qilish kerakligi chiqadi
    expect(takeOutcome(403, { result: 'hidden' })).toEqual({ kind: 'hidden' });
    for (const l of LANGS) expect(noteText('hidden', CABINET_TEXT[l].cab)).toBe(CABINET_TEXT[l].cab.takeHidden);
    expect(applyTake(cabinet([lead({ id: 'a' })]), 'a', { kind: 'hidden' }).leads[0].state).toBe('new');
    expect(takeOutcome(401, { error: 'session' })).toEqual({ kind: 'auth' });
    expect(takeOutcome(429, null)).toEqual({ kind: 'busy' });
    for (const [status, body] of [[0, null], [500, null], [503, { error: 'unavailable' }], [200, {}], [400, { error: 'action' }]] as const) expect(takeOutcome(status, body)).toEqual({ kind: 'error' });
  });

  it("kunlik chegara «tez-tez bosildi» bilan adashtirilmaydi: ikkalasi 429, farqi javob tanasida", () => {
    expect(takeOutcome(429, { result: 'limit' })).toEqual({ kind: 'limit' });
    expect(takeOutcome(429, { error: "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring." })).toEqual({ kind: 'busy' });
    expect(takeOutcome(429, { result: 'boshqa' })).toEqual({ kind: 'busy' });
  });

  it("«ok» kelib, so'rovning o'zi kelmasa ham xato deb ko'rsatilmaydi", () => {
    expect(takeOutcome(200, { result: 'ok' })).toEqual({ kind: 'ok', lead: null });
    expect(takeOutcome(200, { result: 'ok', lead: lead({ state: 'new', client }) })).toEqual({ kind: 'ok', lead: null }); // kontakt faqat «mine» holatida olinadi
  });

  const base = () => cabinet([lead({ id: 'a', createdAt: 30 }), lead({ id: 'b', createdAt: 20 }), lead({ id: 'c', createdAt: 10, state: 'mine', client })], { received: 9, taken: 4, open: 2 });

  it("qabul qilindi: so'rov kontakt bilan almashadi, sonlar to'g'rilanadi", () => {
    const next = applyTake(base(), 'a', takeOutcome(200, { result: 'ok', lead: lead({ id: 'a', createdAt: 30, state: 'mine', client, takenAt: 99 }) }));
    expect(next.leads[0]).toMatchObject({ id: 'a', state: 'mine', client, takenAt: 99 });
    expect(next.stats).toEqual({ received: 9, taken: 5, open: 1 });
    expect(next.leads.map((l) => l.id)).toEqual(['a', 'b', 'c']); // tartib o'zgarmaydi
    // Tugma ikkinchi marta bosilsa (server yana «ok» beradi) sonlar ikki marta o'zgarmaydi
    expect(applyTake(next, 'a', { kind: 'ok', lead: null }).stats).toEqual({ received: 9, taken: 5, open: 1 });
  });

  it("so'rovning o'zi qaytmagan bo'lsa ham «meniki» bo'ladi (kontakt keyingi yangilanishda keladi)", () => {
    const next = applyTake(base(), 'b', { kind: 'ok', lead: null });
    expect(next.leads[1]).toMatchObject({ id: 'b', state: 'mine' });
    expect(next.leads[1].client).toBeUndefined();
  });

  it('boshqa advokat ulgurdi: «band» bo‘ladi, kontakt ko‘rinmaydi, ochiqlar kamayadi', () => {
    const next = applyTake(base(), 'a', { kind: 'taken' });
    expect(next.leads[0]).toEqual({ id: 'a', area: 'oila', region: 'Samarqand', text: 'Aliment undirish kerak', createdAt: 30, state: 'taken' });
    expect(next.stats).toEqual({ received: 9, taken: 4, open: 1 });
    expect(applyTake(base(), 'c', { kind: 'taken' }).leads[2].client).toBeUndefined();
  });

  it("so'rov o'chirilgan bo'lsa ro'yxatdan chiqadi; qolgan natijalar hech narsani o'zgartirmaydi", () => {
    const gone = applyTake(base(), 'b', { kind: 'gone' });
    expect(gone.leads.map((l) => l.id)).toEqual(['a', 'c']);
    expect(gone.stats.open).toBe(1);
    const cab = base();
    // Kunlik chegarada ham: so'rov ro'yxatda yangi bo'lib qoladi, sonlar o'zgarmaydi
    for (const kind of ['not_yours', 'not_lawyer', 'limit', 'auth', 'busy', 'error'] as const) expect(applyTake(cab, 'a', { kind })).toBe(cab);
    expect(cab.leads[0]).toMatchObject({ id: 'a', state: 'new' });
    expect(applyTake(cab, 'yoq', { kind: 'taken' })).toBe(cab);
    expect(applyTake(cabinet([lead({ id: 'a' })], { received: 1, taken: 0, open: 0 }), 'a', { kind: 'taken' }).stats.open).toBe(0); // manfiy bo'lib ketmaydi
  });

  it("ro'yxat faqat serverda biror narsa o'zgargan bo'lishi mumkin bo'lganda qayta o'qiladi", () => {
    // Qabul qilingandan keyin — doim (sonlar va mijoz kontakti serverdagi holat bilan tenglashadi); javob kelmay qolganda ham
    for (const kind of ['ok', 'taken', 'gone', 'not_yours', 'error'] as const) expect(reloadsAfterTake(kind)).toBe(true);
    // Kunlik chegara va «tez-tez bosildi»: server so'rovga tegmagan — har bosishda o'nlab hujjat bekorga o'qilmaydi
    for (const kind of ['limit', 'busy'] as const) expect(reloadsAfterTake(kind)).toBe(false);
  });

  it('har natijaning uch tilda matni bor', () => {
    for (const l of LANGS) for (const kind of ['ok', 'taken', 'gone', 'not_yours', 'limit', 'busy', 'error'] as const) expect(noteText(kind, CABINET_TEXT[l].cab).length).toBeGreaterThan(5);
    expect(noteText('taken', CABINET_TEXT.uz.cab)).toBe("Boshqa advokat qabul qilib bo'ldi");
  });

  it('kunlik chegara matni: son serverdagi sozlamadan olinadi', () => {
    expect(LEAD_TAKE_DAILY).toBe(SERVER_TAKE_DAILY);
    expect(LEAD_TAKE_DAILY).toBe(5);
    expect(noteText('limit', CABINET_TEXT.uz.cab)).toBe("Bugun 5 ta so'rov qabul qildingiz — bu kunlik chegara. Qolganini ertaga qabul qilasiz.");
    for (const l of LANGS) expect(noteText('limit', CABINET_TEXT[l].cab)).toContain(String(LEAD_TAKE_DAILY));
    // Son o'zgarsa ham ruscha va inglizcha kelishik to'g'ri chiqadi
    const ru = CABINET_TEXT.ru.cab.takeLimit;
    expect([1, 2, 5, 11, 21, 22].map((n) => ru(n).split(' — ')[0])).toEqual(['Сегодня вы приняли 1 запрос', 'Сегодня вы приняли 2 запроса', 'Сегодня вы приняли 5 запросов', 'Сегодня вы приняли 11 запросов', 'Сегодня вы приняли 21 запрос', 'Сегодня вы приняли 22 запроса']);
    expect(CABINET_TEXT.en.cab.takeLimit(1)).toContain('1 request today');
    expect(CABINET_TEXT.en.cab.takeLimit(5)).toContain('5 requests today');
  });
});

describe('kabinet: avtomatik yangilanish', () => {
  const now = Date.UTC(2026, 11, 19, 12);
  const clock = (over: Partial<Parameters<typeof refreshDue>[0]> = {}) => ({ now, lastTry: now - REFRESH_MS, lastActive: now - 1000, visible: true, ...over });

  it("2 daqiqada bir marta va faqat sahifa ko'rinib turganda", () => {
    expect(REFRESH_MS).toBe(120_000);
    expect(refreshDue(clock())).toBe(true);
    expect(refreshDue(clock({ lastTry: now - REFRESH_MS + 1 }))).toBe(false); // hali erta
    expect(refreshDue(clock({ lastTry: now - 30_000 }))).toBe(false); // avvalgi 30 soniyalik oraliq endi yetarli emas
    expect(refreshDue(clock({ visible: false }))).toBe(false);
    expect(refreshDue(clock({ visible: false, lastTry: 0 }))).toBe(false); // orqa fonda — hech qachon
  });

  it("10 daqiqa ekranga tegilmasa to'xtaydi, keyingi harakatdan keyin davom etadi", () => {
    expect(IDLE_MS).toBe(600_000);
    expect(refreshDue(clock({ lastActive: now - IDLE_MS + 1 }))).toBe(true);
    expect(refreshDue(clock({ lastActive: now - IDLE_MS }))).toBe(false);
    expect(refreshDue(clock({ lastActive: now - 5 * IDLE_MS, lastTry: 0 }))).toBe(false); // ro'yxat qancha eski bo'lmasin
    expect(refreshDue(clock({ lastActive: now, lastTry: now - 5 * IDLE_MS }))).toBe(true); // ekranga tegildi
  });

  it("ochiq qoldirilgan kabinet bazani band qilmaydi: bir soatda 4 ta yangilanish (avval 120 ta edi)", () => {
    // Kabinet ochildi (bu ham harakat) va unga boshqa tegilmadi; sahifa har 15 soniyada vaqtni tekshiradi
    let lastTry = 0;
    const loads: number[] = [];
    for (let t = 15_000; t <= 3_600_000; t += 15_000) {
      if (!refreshDue({ now: t, lastTry, lastActive: 0, visible: true })) continue;
      loads.push(t / 1000);
      lastTry = t;
    }
    expect(loads).toEqual([120, 240, 360, 480]);
  });
});

describe('kabinet: mijozga yozish havolasi', () => {
  it("username bo'lsa t.me, bo'lmasa Telegram ichki havolasi", () => {
    expect(contactLink({ username: 'ali_v', tgId: 77001 })).toBe('https://t.me/ali_v');
    expect(contactLink({ username: '@Ali_V', tgId: 77001 })).toBe('https://t.me/Ali_V');
    expect(contactLink({ username: null, tgId: 77001 })).toBe('tg://user?id=77001');
    expect(contactLink({ username: '', tgId: 77001 })).toBe('tg://user?id=77001');
  });

  it("havolaga begona manzil qo'shib bo'lmaydi", () => {
    for (const username of ['ali/../evil', 'ali?start=x', 'a b', 'abc', 'evil.example', 'x'.repeat(33), 'али_в']) expect(contactLink({ username, tgId: 77001 })).toBe('tg://user?id=77001');
    for (const tgId of [0, -5, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) expect(contactLink({ username: null, tgId })).toBeNull();
  });
});

describe('kabinet: vaqt', () => {
  const now = Date.UTC(2026, 11, 19, 12);
  const min = 60_000;
  it('necha vaqt oldin', () => {
    expect(ago(now, now)).toEqual({ unit: 'now' });
    expect(ago(now - 59_000, now)).toEqual({ unit: 'now' });
    expect(ago(now + 5 * min, now)).toEqual({ unit: 'now' }); // soati oldinda yurgan qurilma: manfiy vaqt chiqmaydi
    expect(ago(now - min, now)).toEqual({ unit: 'min', n: 1 });
    expect(ago(now - 59 * min, now)).toEqual({ unit: 'min', n: 59 });
    expect(ago(now - 60 * min, now)).toEqual({ unit: 'hour', n: 1 });
    expect(ago(now - 23 * 60 * min, now)).toEqual({ unit: 'hour', n: 23 });
    expect(ago(now - 24 * 60 * min, now)).toEqual({ unit: 'day', n: 1 });
    expect(ago(now - 6 * 24 * 60 * min, now)).toEqual({ unit: 'day', n: 6 });
    expect(ago(now - 7 * 24 * 60 * min, now)).toEqual({ unit: 'date' });
  });
});

describe('matnlar: uch til', () => {
  // Har satr va har funksiya natijasi bo'sh bo'lmasligi kerak (til qo'shilganda biror kalit unutilmasin)
  const leaves = (v: unknown, path: string): [string, string][] => {
    if (typeof v === 'string') return [[path, v]];
    if (typeof v === 'function') return leaves((v as (...a: unknown[]) => unknown)(3, 'x'), `${path}()`);
    if (Array.isArray(v)) return v.flatMap((x, i) => leaves(x, `${path}[${i}]`));
    return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => leaves(x, path ? `${path}.${k}` : k));
  };

  it("uchala tilda bir xil kalitlar, bo'sh satr yo'q", () => {
    const uz = leaves(CABINET_TEXT.uz, '').map(([k]) => k);
    expect(uz.length).toBeGreaterThan(80);
    for (const l of LANGS) {
      const all = leaves(CABINET_TEXT[l], '');
      expect(all.map(([k]) => k)).toEqual(uz);
      expect(all.filter(([, s]) => !s.trim()).map(([k]) => k)).toEqual([]);
    }
  });

  it("rus va ingliz matnida o'zbekcha qolib ketmagan", () => {
    const uz = new Map(leaves(CABINET_TEXT.uz, ''));
    for (const l of ['ru', 'en'] as const) {
      const same = leaves(CABINET_TEXT[l], '').filter(([k, s]) => uz.get(k) === s).map(([k]) => k);
      expect(same).toEqual([]);
    }
  });

  it("so'rov nechta advokatga borishi serverdagi sozlamadan olinadi", () => {
    expect(LEAD_BATCH).toBe(SERVER_BATCH);
    for (const l of LANGS) {
      expect(CABINET_TEXT[l].need.heroSub(LEAD_BATCH)).toContain(String(LEAD_BATCH));
      expect(CABINET_TEXT[l].cab.how(LEAD_BATCH).join(' ')).toContain(String(LEAD_BATCH));
    }
  });

  it("foydalanish shartlari so'rov oqimiga mos: kimga, nimasiz va nechta advokatga borishi yozilgan", () => {
    const stored = TERMS_SECTIONS.find((s) => s.title.startsWith('5.'))!.items.join('\n');
    const shared = TERMS_SECTIONS.find((s) => s.title.startsWith('6.'))!.items.join('\n');
    expect(stored).toContain("Advokatga so'rov qoldirsangiz, so'rov matni saqlanadi");
    expect(stored).toContain("hujjat raqamlari, telefon raqamlari va username'lar saqlashdan oldin yashiriladi");
    // Son matnga qo'lda yozilgan: serverdagi sozlama o'zgarsa, shu sinov eslatadi
    expect(shared).toContain(`ismingizsiz ro'yxatdagi ${SERVER_BATCH} tagacha advokatga yuboriladi`);
    expect(shared).toContain("Ismingiz, Telegram username'ingiz va Telegram ID'ingiz faqat so'rovni qabul qilgan advokatga va Davo adminlariga ko'rinadi.");
    // «Uchinchi shaxslarga berilmaydi» degan gap shu holatni nomlab aytadi
    expect(shared).toContain("(sun'iy intellekt xizmatlari, advokatga so'rov va advokatni reyestrda tekshirish) tashqari uchinchi shaxslarga berilmaydi");
    expect(shared).not.toContain('sotilmaydi va uchinchi shaxslarga berilmaydi');
  });

  it('asosiy yozuvlar topshiriqdagidek', () => {
    const T = CABINET_TEXT.uz;
    expect([T.tabs.cabinet, T.tabs.directory]).toEqual(['Kabinet', 'Advokatlar']);
    expect(T.cab.stats).toEqual({ received: 'Kelgan', taken: 'Qabul qilingan', open: 'Ochiq' });
    expect([T.cab.listed, T.cab.take, T.cab.takenByOther]).toEqual(["Ro'yxatda", 'Qabul qilaman', 'Boshqa advokat qabul qildi']);
    expect(T.pending.title).toBe("Arizangiz ko'rib chiqilmoqda");
    // Reyestr tekshiruvisiz kutib qolgan (eski) arizani hech kim tasdiqlay olmaydi: ilova «kuting» deb qo'ymaydi, nima qilishni aytadi
    for (const l of LANGS) expect(CABINET_TEXT[l].pending.text, l).toContain('/advokat');
  });
});
