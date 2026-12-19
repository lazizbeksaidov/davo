// Botdagi advokat oqimi: reyestr tekshiruvi (raqam, F.I.Sh.), holatga qarab kirish, admin kartasi va eski advokatlarga xabar.
// Baza qatlami (./lawyers.ts) va Telegram soxta: faqat suhbat mantig'i tekshiriladi. Ism va raqamlar o'ylab topilgan.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LawyerDoc, VerifyOutcome } from '../src/server/lawyers';

const h = vi.hoisted(() => ({
  sent: [] as { method: string; body: Record<string, any> }[],
  lawyers: new Map<number, Record<string, any>>(),
  /** Shu chatlarga yuborish muvaffaqiyatsiz (Telegram ok: false yoki xato) */
  failChats: new Set<number>(),
  throwChats: new Set<number>(),
  langs: new Map<number, string>(),
  awaiting: new Set<number>(),
  unverified: [] as Record<string, any>[],
  /** Bu hisoblar advokat emas (rol boshqa): ularning kontakti advokat oqimiga kirmaydi */
  citizens: new Set<number>(),
  /** Advokat oqimini boshlagan, keyin boshqa toifani bosgan hisoblar (accounts.lawyerLead) */
  leads: new Set<number>(),
  /** Baza o'qilmayapti: getLawyer va getAccount xato beradi */
  readFail: false,
  noticed: [] as number[],
}));

vi.mock('../src/server/telegram.js', () => ({
  tg: vi.fn(async (method: string, body: Record<string, any>) => {
    if (h.throwChats.has(body.chat_id)) throw new Error('network');
    h.sent.push({ method, body });
    return { ok: !h.failChats.has(body.chat_id) };
  }),
}));
vi.mock('../src/server/bot-lang.js', () => ({
  LANG_ASK: 'Tilni tanlang',
  langFor: async (id: number) => h.langs.get(id) ?? 'uz',
  langRow: (ctx?: string) => ['uz', 'ru', 'en'].map((l) => ({ text: l, callback_data: `lang:${l}${ctx ? `:${ctx}` : ''}` })),
}));
vi.mock('../src/server/billing.js', () => ({
  adminIds: async () => [900],
  getAccount: async (id: number) => {
    if (h.readFail) throw new Error('quota exceeded');
    return { role: h.citizens.has(id) ? 'citizen' : 'lawyer', ...(h.leads.has(id) ? { lawyerLead: true } : {}) };
  },
}));
vi.mock('../src/server/lead-flow.js', () => ({ CABINET_URL: 'https://example.test/?open=cabinet', offerWaiting: async () => 0 }));
vi.mock('../src/server/store.js', () => ({ markLawyerLead: async () => {}, setAccountRole: async () => {} }));
const verifyByPhone = vi.fn<(...a: any[]) => Promise<VerifyOutcome>>();
const verifyByName = vi.fn<(...a: any[]) => Promise<VerifyOutcome>>();
const decideLawyer = vi.fn();
const joinLawyer = vi.fn();
const finishPendingJoin = vi.fn();
const startLawyer = vi.fn();
vi.mock('../src/server/lawyers.js', () => ({
  REAPPLY_MS: 86_400_000,
  plainName: (n: string) => /^\p{L}[\p{L} .'-]{2,59}$/u.test(n),
  getLawyer: async (id: number) => {
    if (h.readFail) throw new Error('quota exceeded');
    return h.lawyers.get(id);
  },
  markNoticed: async (id: number) => void h.noticed.push(id),
  lawyerStatus: async (id: number) => h.lawyers.get(id)?.status,
  adminLawyers: async () => [...h.lawyers.values()],
  awaitsName: async (id: number) => h.awaiting.has(id),
  showable: (l: { name: string; verified?: boolean }) => l.verified === true || /\p{L}{4,}/u.test(l.name),
  unverifiedLawyers: async () => h.unverified,
  verifyByPhone: (...a: any[]) => verifyByPhone(...a),
  verifyByName: (...a: any[]) => verifyByName(...a),
  decideLawyer: (...a: any[]) => decideLawyer(...a),
  joinLawyer: (...a: any[]) => joinLawyer(...a),
  finishPendingJoin: (...a: any[]) => finishPendingJoin(...a),
  startLawyer: (...a: any[]) => startLawyer(...a),
}));

const bl = await import('../src/server/bot-lawyers');
const { LAWYER_TEXTS: T } = bl;

const ME = { tgId: 5550101, name: 'Test Odam', username: 'test_odam' };
const CHAT = ME.tgId;
const reg = (over: Record<string, any> = {}) => ({ id: 77, name: 'Toshev Bahrom', fullName: 'Toshev Bahrom Ilhom o‘g‘li', licNumber: '01234', since: '2019-03-01', licType: 'Jinoyat ishlari', firm: '«Adolat» advokatlik byurosi', region: 'Navoiy viloyati', district: 'Karmana tumani', phoneMatch: true, at: 1, ...over });
const doc = (over: Record<string, any> = {}) => ({ tgId: ME.tgId, name: 'Toshev Bahrom', username: ME.username, area: 'oila', region: 'Navoiy', status: 'draft', createdAt: 1, ...over }) as LawyerDoc;
const msgs = () => h.sent.filter((s) => s.method === 'sendMessage');
const to = (chat: number) => msgs().filter((s) => s.body.chat_id === chat);
const last = () => msgs()[msgs().length - 1];
const markup = (s: { body: Record<string, any> }) => JSON.stringify(s.body.reply_markup ?? null);

beforeEach(() => {
  h.sent.length = 0;
  h.lawyers.clear();
  h.failChats.clear();
  h.throwChats.clear();
  h.langs.clear();
  h.awaiting.clear();
  h.unverified = [];
  h.citizens.clear();
  h.leads.clear();
  h.readFail = false;
  h.noticed.length = 0;
  for (const f of [verifyByPhone, verifyByName, decideLawyer, joinLawyer, finishPendingJoin, startLawyer]) f.mockReset();
});

describe('matnlar', () => {
  it('har bir matn uch tilda bor va bo‘sh emas', () => {
    const keys = Object.keys(T.uz).sort();
    for (const lang of ['uz', 'ru', 'en'] as const) {
      expect(Object.keys(T[lang]).sort()).toEqual(keys);
      for (const [k, v] of Object.entries(T[lang])) {
        const out = typeof v === 'function' ? (v as (...a: any[]) => string)('X', null) : v;
        expect(out.length, `${lang}.${k}`).toBeGreaterThan(3);
      }
    }
  });
  it('raqam tugmasi faqat o‘z kontaktini so‘raydi', () => {
    expect(bl.verifyKeyboard('ru')).toEqual({ keyboard: [[{ text: T.ru.verifyButton, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true });
  });
});

describe('kirish (askLawyerArea)', () => {
  it('yangi odam: avval tekshiruv taklifi va til tugmalari, yo‘nalish so‘ralmaydi', async () => {
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(msgs()[0].body.text).toBe(T.uz.verify);
    expect(msgs()[0].body.reply_markup.keyboard[0][0].request_contact).toBe(true);
    expect(markup(msgs()[1])).toContain('lang:ru:lawyer');
    expect(markup(last())).not.toContain('la:');
  });
  it('username yo‘q — avval username', async () => {
    await bl.askLawyerArea(CHAT, { ...ME, username: null }, 'en');
    expect(last().body.text).toBe(T.en.needUsername);
  });
  it('reyestrdan o‘tgan qoralama — yo‘nalish savoli', async () => {
    h.lawyers.set(ME.tgId, doc({ reg: reg(), verified: true, area: undefined }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(last().body.text).toBe(T.uz.area);
    expect(markup(last())).toContain('la:mehnat');
  });
  it('ro‘yxatda va tasdiqlangan — faqat kabinet', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved', reg: reg(), verified: true }));
    await bl.askLawyerArea(CHAT, ME, 'ru');
    expect(msgs()).toHaveLength(1);
    expect(last().body.text).toBe(T.ru.listed);
    expect(markup(last())).toContain('web_app');
  });
  it('ro‘yxatda, eski tartibda (reg yo‘q) — kabinet va tekshiruv taklifi', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved' }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.listed, T.uz.verify]);
    expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });
  it('telefon mos kelmagan (ro‘yxatda yoki kutayotgan) — qo‘lda ko‘rilmoqda', async () => {
    for (const status of ['approved', 'pending']) {
      h.sent.length = 0;
      h.lawyers.set(ME.tgId, doc({ status, reg: reg({ phoneMatch: false }) }));
      await bl.askLawyerArea(CHAT, ME, 'en');
      expect(msgs().map((m) => m.body.text)).toEqual([`${T.en.review}\n\n${T.en.retry}`]);
      // Raqam yoki ism xato ketgan bo'lsa qayta urinish yo'li bor: raqam tugmasi shu xabarda
      expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
    }
  });
  it('kutayotgan va tasdiqlangan — darhol ro‘yxatga qo‘shiladi', async () => {
    const d = doc({ status: 'pending', reg: reg(), verified: true });
    h.lawyers.set(ME.tgId, d);
    finishPendingJoin.mockResolvedValue({ doc: { ...d, status: 'approved' }, notify: true, auto: true, gifted: true });
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(to(CHAT).at(-1)!.body.text).toBe(T.uz.approved(true));
    expect(to(900)).toHaveLength(1);
  });
  it('kutayotgan eski ariza (reg yo‘q) — tekshiruv taklifi', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'pending' }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(last().body.text).toBe(T.uz.verify);
    expect(finishPendingJoin).not.toHaveBeenCalled();
  });
  it('rad etilgan, kutish muddati o‘tmagan — wait; o‘tgan — qaytadan tekshiruv', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'rejected', decidedAt: Date.now() - 1000 }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(last().body.text).toBe(T.uz.wait);
    h.lawyers.set(ME.tgId, doc({ status: 'rejected', decidedAt: Date.now() - 2 * 86_400_000 }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(last().body.text).toBe(T.uz.verify);
  });
});

describe('raqam yuborildi (onLawyerContact)', () => {
  it('boshqa odamning kontakti qabul qilinmaydi', async () => {
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233', user_id: 4440404 }, ME.tgId)).toBe(true);
    expect(verifyByPhone).not.toHaveBeenCalled();
    expect(last().body.text).toBe(T.uz.ownNumber);
    expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });
  it('user_id yo‘q kontakt ham qabul qilinmaydi', async () => {
    await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233' }, ME.tgId);
    expect(verifyByPhone).not.toHaveBeenCalled();
  });
  it('tasdiqlandi, yangi advokat: kim topilgani, tugma olinadi, keyin yo‘nalish', async () => {
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: false, fresh: true, doc: doc({ reg: reg(), verified: true, area: undefined }) });
    await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233', user_id: ME.tgId }, ME.tgId);
    expect(verifyByPhone).toHaveBeenCalledWith(ME.tgId, { name: ME.name, username: ME.username }, '+998901112233');
    const [a, b] = msgs();
    expect(a.body.reply_markup).toEqual({ remove_keyboard: true });
    expect(a.body.text).toContain('Toshev Bahrom Ilhom');
    expect(a.body.text).toContain('Adolat');
    expect(b.body.text).toBe(T.uz.area);
  });
  it('tasdiqlandi, ro‘yxatdagi advokat: reyestr ismi va kabinet', async () => {
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: true, doc: doc({ status: 'approved', reg: reg(), verified: true }) });
    await bl.onLawyerContact(CHAT, ME, 'ru', { phone_number: '998901112233', user_id: ME.tgId }, ME.tgId);
    const [a, b] = msgs();
    expect(a.body.text).toBe(T.ru.verified('Toshev Bahrom'));
    expect(a.body.reply_markup).toEqual({ remove_keyboard: true });
    expect(markup(b)).toContain('web_app');
  });
  it('tasdiqlandi, eski kutayotgan ariza (yo‘nalish va hudud bor) — darhol ro‘yxatda', async () => {
    const d = doc({ status: 'pending', reg: reg(), verified: true });
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: false, doc: d });
    finishPendingJoin.mockResolvedValue({ doc: { ...d, status: 'approved' }, notify: true, auto: true, gifted: false });
    await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '901112233', user_id: ME.tgId }, ME.tgId);
    expect(to(CHAT).at(-1)!.body.text).toBe(T.uz.approved(false));
    expect(markup(to(CHAT).at(-1)!)).not.toContain('la:');
  });
  it('raqam topilmadi — F.I.Sh. so‘raladi', async () => {
    verifyByPhone.mockResolvedValue({ kind: 'ask_name' });
    await bl.onLawyerContact(CHAT, ME, 'en', { phone_number: '+998901112233', user_id: ME.tgId }, ME.tgId);
    expect(msgs()).toHaveLength(1);
    expect(last().body.text).toBe(T.en.askName);
    expect(last().body.reply_markup).toEqual({ remove_keyboard: true });
  });
  it.each([
    ['unlicensed', 'unlicensed'],
    ['taken', 'taken'],
    ['down', 'down'],
    ['limit', 'limit'],
    ['wait', 'wait'],
    ['bad', 'bad'],
  ] as const)('%s — o‘z matni, tugma olinadi', async (kind, key) => {
    verifyByPhone.mockResolvedValue({ kind } as VerifyOutcome);
    await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233', user_id: ME.tgId }, ME.tgId);
    expect(msgs()).toHaveLength(1);
    expect(last().body.text).toBe(T.uz[key]);
    expect(last().body.reply_markup).toEqual({ remove_keyboard: true });
  });
  it('tekshiruv xato bersa — «reyestr javob bermayapti» (hech kim tekshiruvsiz o‘tmaydi)', async () => {
    verifyByPhone.mockRejectedValue(new Error('boom'));
    await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233', user_id: ME.tgId }, ME.tgId);
    expect(last().body.text).toBe(T.uz.down);
  });
});

describe('F.I.Sh. (onLawyerText)', () => {
  it('buyruq, kutilmayotgan odam va savolga o‘xshash matn — false', async () => {
    h.awaiting.add(ME.tgId);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', '/advokat')).toBe(false);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Aliment qancha?')).toBe(false);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Ishdan 2 oy oldin bo‘shatishdi')).toBe(false);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'menga qarz bergan odam pulni qaytarmayapti nima qilsam bo‘ladi')).toBe(false);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'a'.repeat(81))).toBe(false);
    h.awaiting.clear();
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Toshev Bahrom Ilhom o‘g‘li')).toBe(false);
    expect(verifyByName).not.toHaveBeenCalled();
    expect(msgs()).toHaveLength(0);
  });
  it('tasdiqlandi — onLawyerContact dagidek', async () => {
    h.awaiting.add(ME.tgId);
    verifyByName.mockResolvedValue({ kind: 'verified', listed: false, doc: doc({ reg: reg(), verified: true, area: undefined }) });
    expect(await bl.onLawyerText(CHAT, ME, 'uz', '  Toshev Bahrom Ilhom o‘g‘li ')).toBe(true);
    expect(verifyByName).toHaveBeenCalledWith(ME.tgId, 'Toshev Bahrom Ilhom o‘g‘li');
    expect(msgs()[0].body.reply_markup).toEqual({ remove_keyboard: true });
    expect(last().body.text).toBe(T.uz.area);
  });
  it('telefon boshqa, yangi advokat: rostini aytadi, yashirin raqam, keyin yo‘nalish; adminlarga hali yozilmaydi', async () => {
    h.awaiting.add(ME.tgId);
    verifyByName.mockResolvedValue({ kind: 'mismatch', listed: false, masked: '+998 90 *** ** 33', doc: doc({ reg: reg({ phoneMatch: false }), phone: '901119999', area: undefined }) });
    await bl.onLawyerText(CHAT, ME, 'uz', 'Toshev Bahrom');
    const [a, b] = to(CHAT);
    expect(a.body.text).toBe(`${T.uz.mismatch('+998 90 *** ** 33', false)}\n\n${T.uz.retry}`);
    expect(a.body.reply_markup.keyboard[0][0].request_contact).toBe(true); // qayta urinish uchun raqam tugmasi qoladi
    expect(b.body.text).toBe(T.uz.area);
    expect(to(900)).toHaveLength(0);
  });
  it('telefon boshqa, ro‘yxatdagi advokat: adminlarga «tasdiqlash» va «chiqarish» tugmali karta', async () => {
    h.awaiting.add(ME.tgId);
    verifyByName.mockResolvedValue({ kind: 'mismatch', listed: true, masked: null, doc: doc({ status: 'approved', submittedAt: 1_800_000_000_000, reg: reg({ phoneMatch: false }), phone: '901119999' }) });
    await bl.onLawyerText(CHAT, ME, 'ru', 'Toshev Bahrom');
    expect(to(CHAT).map((m) => m.body.text)).toEqual([`${T.ru.mismatch(null, true)}\n\n${T.ru.retry}`]);
    const card = to(900)[0];
    expect(card.body.text).toContain('Telefon mos kelmadi');
    expect(card.body.text).toContain('+998901119999');
    expect(card.body.text).toContain('https://e-advokat.uz/lawyer');
    expect(card.body.text).toContain('01234');
    const keys = card.body.reply_markup.inline_keyboard.flat().map((b: { callback_data: string }) => b.callback_data);
    const stamp = (1_800_000_000_000).toString(36);
    // Uchinchi yo'l: yozuvni bekor qilish — advokat ro'yxatda qoladi (xato moslikni tuzatish uchun ro'yxatdan chiqarish shart emas)
    expect(keys).toEqual([`law:vf:${ME.tgId}:${stamp}`, `law:un:${ME.tgId}:${stamp}`, `law:off:${ME.tgId}:${stamp}`]);
  });
  it('not_found va many — o‘z matni', async () => {
    h.awaiting.add(ME.tgId);
    verifyByName.mockResolvedValueOnce({ kind: 'not_found' }).mockResolvedValueOnce({ kind: 'many', count: 3 });
    await bl.onLawyerText(CHAT, ME, 'en', 'Toshev Bahrom');
    expect(last().body.text).toBe(T.en.notFound);
    await bl.onLawyerText(CHAT, ME, 'en', 'Toshev Bahrom');
    expect(last().body.text).toBe(T.en.many(3));
  });
});

describe('tugmalar', () => {
  const cb = (data: string) => ({ data, message: { message_id: 1, chat: { id: CHAT } } });
  it('la: — tekshiruvdan o‘tmagan bo‘lsa raqam tugmasi', async () => {
    startLawyer.mockResolvedValue('verify');
    expect(await bl.onLawyerCallback(cb('la:oila'), CHAT, ME, 'uz', false)).toBe(true);
    expect(last().body.text).toBe(T.uz.verify);
  });
  it('la: — hudud tugmalari advokat tilida (tugma ma’lumoti — tartib raqami, o‘zgarmaydi)', async () => {
    startLawyer.mockResolvedValue('ok');
    const regions = () => (last().body.reply_markup.inline_keyboard as { text: string; callback_data: string }[][]).flat();
    await bl.onLawyerCallback(cb('la:oila'), CHAT, ME, 'ru', false);
    expect(regions()[0]).toEqual({ text: 'г. Ташкент', callback_data: 'lr:0' });
    expect(regions().map((b) => b.text)).toContain('Каракалпакстан');
    await bl.onLawyerCallback(cb('la:oila'), CHAT, ME, 'en', false);
    expect(regions().map((b) => b.text)).toContain('Karakalpakstan');
    await bl.onLawyerCallback(cb('la:oila'), CHAT, ME, 'uz', false);
    expect(regions().map((b) => b.text)).toContain("Qoraqalpog'iston");
  });
  it('lr: — tasdiqlangan: ro‘yxatda; telefon mos kelmagan: adminga karta, advokatga «qo‘lda ko‘riladi»', async () => {
    joinLawyer.mockResolvedValueOnce({ doc: doc({ status: 'approved', reg: reg(), verified: true }), notify: true, auto: true, gifted: true });
    await bl.onLawyerCallback(cb('lr:0'), CHAT, ME, 'uz', false);
    expect(to(CHAT).at(-1)!.body.text).toBe(T.uz.approved(true));
    h.sent.length = 0;
    joinLawyer.mockResolvedValueOnce({ doc: doc({ status: 'pending', submittedAt: 5, reg: reg({ phoneMatch: false }), phone: '901119999' }), notify: true, auto: false, gifted: false });
    await bl.onLawyerCallback(cb('lr:0'), CHAT, ME, 'uz', false);
    expect(to(CHAT).map((m) => m.body.text)).toEqual([T.uz.reviewSent]);
    expect(markup(to(900)[0])).toContain('law:ok:');
    expect(to(900)[0].body.text).toContain('Telefon mos kelmadi');
  });
  it('law:vf — faqat admin; advokatga o‘z tilida «tasdiqlandi» va kabinet', async () => {
    const d = doc({ status: 'approved', reg: reg({ phoneMatch: false }), verified: true });
    decideLawyer.mockResolvedValue({ doc: d, changed: true, gifted: false });
    expect(await bl.onLawyerCallback(cb(`law:vf:${ME.tgId}`), 900, ME, 'uz', false)).toBe(true);
    expect(decideLawyer).not.toHaveBeenCalled();
    h.langs.set(ME.tgId, 'en');
    await bl.onLawyerCallback(cb(`law:vf:${ME.tgId}`), 900, ME, 'uz', true);
    expect(decideLawyer).toHaveBeenCalledWith(ME.tgId, 'vf', undefined);
    const toLawyer = to(ME.tgId).at(-1)!;
    expect(toLawyer.body.text).toBe(T.en.verified('Toshev Bahrom'));
    expect(markup(toLawyer)).toContain('web_app');
    expect(h.sent.some((s) => s.method === 'editMessageText')).toBe(true);
  });
  it('law:ok telefon mos kelmagan arizaga — odatdagi «ro‘yxatdasiz»', async () => {
    decideLawyer.mockResolvedValue({ doc: doc({ status: 'approved', reg: reg({ phoneMatch: false }), verified: true }), changed: true, gifted: true });
    await bl.onLawyerCallback(cb(`law:ok:${ME.tgId}:5`), 900, ME, 'uz', true);
    expect(to(ME.tgId).at(-1)!.body.text).toBe(T.uz.approved(true));
  });
});

describe('admin kartasi', () => {
  it('tasdiqlangan advokatda reyestr bloki bor, ogohlantirish yo‘q; eski advokatda — «hali tasdiqlanmagan»', () => {
    const ok = bl.lawyerAdminText(doc({ status: 'approved', reg: reg(), verified: true }));
    expect(ok).toContain('Toshev Bahrom Ilhom');
    expect(ok).toContain('Navoiy viloyati, Karmana tumani');
    expect(ok).not.toContain('mos kelmadi');
    expect(bl.lawyerKeyboard(doc({ status: 'approved', reg: reg(), verified: true })).inline_keyboard.flat()).toHaveLength(1);
    expect(bl.lawyerAdminText(doc({ status: 'approved' }))).toContain('hali tasdiqlanmagan');
  });
});

describe('eski advokatlarga xabar (notifyUnverified)', () => {
  const legacy = (tgId: number, name: string) => ({ tgId, name, username: `u${tgId}`, area: 'oila', region: 'Navoiy', status: 'approved', createdAt: 1 });
  it('send: false — faqat sanaydi', async () => {
    h.unverified = [legacy(101, 'Qodirov Sanjar'), legacy(102, 'A.C'), legacy(103, 'Г И')];
    expect(await bl.notifyUnverified({ send: false })).toEqual({ total: 3, hidden: 2, sent: 0, failed: 0, skipped: 0 });
    expect(msgs()).toHaveLength(0);
  });
  it('send: true — har biriga o‘z tilida, tugma bilan; bitta chatdagi xato qolganlarini to‘xtatmaydi', async () => {
    h.unverified = [legacy(101, 'Qodirov Sanjar'), legacy(102, 'A.C'), legacy(103, 'Nazarova Lola'), legacy(104, 'Rahimov Otabek')];
    h.langs.set(102, 'ru');
    h.failChats.add(103);
    h.throwChats.add(101);
    expect(await bl.notifyUnverified({ send: true })).toEqual({ total: 4, hidden: 1, sent: 2, failed: 2, skipped: 0 });
    expect(h.noticed).toEqual([102, 104]); // faqat yetib borganlar belgilanadi
    expect(to(102)[0].body.text).toBe(T.ru.notice(true));
    expect(to(102)[0].body.reply_markup.keyboard[0][0].request_contact).toBe(true);
    expect(to(104)[0].body.text).toBe(T.uz.notice(false));
  });
});

describe('ko‘rib chiqish natijalari bo‘yicha tuzatishlar', () => {
  const cb = (data: string) => ({ data, message: { message_id: 1, chat: { id: 900 } } });
  const own = { phone_number: '+998901112233', user_id: ME.tgId };

  it('advokat bo‘lmagan odamning kontakti advokat oqimiga kirmaydi: qoralama, raqam va reyestr so‘rovi yo‘q', async () => {
    h.citizens.add(ME.tgId);
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId)).toBe(false);
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', { phone_number: '+998901112233', user_id: 4440404 }, ME.tgId)).toBe(false);
    expect(verifyByPhone).not.toHaveBeenCalled();
    expect(msgs()).toHaveLength(0);
    // Advokat hujjati bor bo'lsa, rol muhim emas
    h.lawyers.set(ME.tgId, doc({ status: 'approved' }));
    verifyByPhone.mockResolvedValue({ kind: 'ask_name' });
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId)).toBe(true);
    expect(verifyByPhone).toHaveBeenCalledTimes(1);
  });

  it('F.I.Sh. kutilayotganda: bitta so‘z — urinish sarflanmaydi, to‘liq yozish so‘raladi; savol so‘zli gap yordamchiga', async () => {
    h.awaiting.add(ME.tgId);
    for (const word of ['Karimov', 'rahmat']) {
      expect(await bl.onLawyerText(CHAT, ME, 'uz', word)).toBe(true);
      expect(last().body.text).toBe(T.uz.fullName);
    }
    for (const q of ['Ajrashish uchun qanday hujjat kerak', 'Aliment qancha', 'Как подать на алименты', 'ishdan haydashdi, nima qilay']) expect(await bl.onLawyerText(CHAT, ME, 'uz', q), q).toBe(false);
    // «Nimatov» familiyasi savol so'zi emas
    verifyByName.mockResolvedValue({ kind: 'not_found' });
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Nimatov Aziz')).toBe(true);
    expect(verifyByName).toHaveBeenCalledTimes(1);
  });

  it('shu reyestr yozuvi bilan qayta mos kelmaslik adminlarga ikkinchi karta yubormaydi; boshqa yozuv — yangi karta', async () => {
    const under = doc({ status: 'approved', submittedAt: 7, reg: reg({ phoneMatch: false }), phone: '901119999' });
    h.lawyers.set(ME.tgId, under);
    h.awaiting.add(ME.tgId);
    verifyByName.mockResolvedValue({ kind: 'mismatch', listed: true, masked: null, doc: under });
    await bl.onLawyerText(CHAT, ME, 'uz', 'Toshev Bahrom');
    expect(to(900)).toHaveLength(0);
    expect(to(CHAT).at(-1)!.body.text).toBe(`${T.uz.mismatch(null, true)}\n\n${T.uz.retry}`);
    verifyByName.mockResolvedValue({ kind: 'mismatch', listed: true, masked: null, doc: { ...under, reg: reg({ id: 78, phoneMatch: false }) } });
    await bl.onLawyerText(CHAT, ME, 'uz', 'Boshqa Odam');
    expect(to(900)).toHaveLength(1);
  });

  it('reyestr raqami bo‘lmasa yoki raqam umumiy bo‘lsa, «boshqa raqam yozilgan» deyilmaydi; rus tilida son to‘g‘ri', () => {
    for (const lang of ['uz', 'ru', 'en'] as const) {
      expect(T[lang].mismatch(null, false)).not.toMatch(/boshqa telefon raqami yozilgan|указан другой номер|different phone number is listed/);
      expect(T[lang].mismatch('+998 90 *** ** 33', false)).toContain('+998 90 *** ** 33');
    }
    expect(T.ru.many(2)).toContain('2 адвоката ');
    expect(T.ru.many(5)).toContain('5 адвокатов ');
    expect(T.ru.many(12)).toContain('12 адвокатов ');
    expect(T.ru.many(23)).toContain('23 адвоката ');
  });

  it('eski advokatlarga xabar: salom, raqam «hech kimga» emas — ro‘yxatda ko‘rsatilmaydi, «o‘n soniya» va’dasi yo‘q', () => {
    for (const lang of ['uz', 'ru', 'en'] as const) {
      for (const hidden of [true, false]) expect(T[lang].notice(hidden)).not.toMatch(/hech kimga|никому|no one|o'n soniya|десять секунд|ten seconds/);
    }
    expect(T.uz.notice(false)).toContain('Assalomu alaykum');
    expect(T.uz.notice(false)).toContain("ro'yxatda qoladi");
    expect(T.uz.notice(true)).not.toContain("ro'yxatda qoladi");
    expect(T.uz.askName).not.toContain('topilmadi');
    expect(T.uz.found('X', 'Y')).toContain('Advokatlik tuzilmasi: Y');
  });

  it('yashirin eski advokat: /advokat da «ro‘yxatdasiz» emas, nega tasdiqlash kerakligi va raqam tugmasi', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved', name: 'A.C' }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.hidden]);
    expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });

  it('admin: yozuv boshqa hisobda tasdiqlangan — tasdiqlanmadi deb aytiladi, advokatga xabar yo‘q', async () => {
    decideLawyer.mockResolvedValue({ doc: doc({ status: 'pending', reg: reg({ phoneMatch: false }) }), changed: false, gifted: false, taken: true });
    await bl.onLawyerCallback(cb(`law:ok:${ME.tgId}:5`), 900, ME, 'uz', true);
    expect(to(900).at(-1)!.body.text).toContain('boshqa Telegram hisobida allaqachon tasdiqlangan');
    expect(to(ME.tgId)).toHaveLength(0);
  });

  it('admin «Baribir tasdiqlash» — ism to‘liq emas va reyestrsiz: «so‘rovlar keladi» emas, yashirinligi aytiladi', async () => {
    decideLawyer.mockResolvedValue({ doc: doc({ status: 'approved', name: 'A.C' }), changed: true, gifted: false });
    await bl.onLawyerCallback(cb(`law:re:${ME.tgId}:5`), 900, ME, 'uz', true);
    expect(to(ME.tgId).map((m) => m.body.text)).toEqual([T.uz.hidden]);
  });

  it('reyestrsiz kutayotgan (eski) arizada «Tasdiqlash» tugmasi yo‘q va buni admin ko‘radi', () => {
    const l = doc({ status: 'pending', submittedAt: 5 });
    expect(bl.lawyerKeyboard(l).inline_keyboard.flat().map((b) => b.callback_data)).toEqual([`law:no:${ME.tgId}:5`]);
    expect(bl.lawyerAdminText(l)).toContain("Reyestr bo'yicha tekshirilmagan");
    expect(bl.lawyerKeyboard(doc({ status: 'pending', submittedAt: 5, reg: reg({ phoneMatch: false }) })).inline_keyboard.flat()).toHaveLength(2);
  });
});

describe('yakuniy ko‘rik natijalari bo‘yicha tuzatishlar', () => {
  const cb = (data: string, chat = 900) => ({ data, message: { message_id: 1, chat: { id: chat } } });
  const own = { phone_number: '+998901112233', user_id: ME.tgId };

  it('uzatilgan (eski) kontakt xabari isbot emas: reyestr so‘ralmaydi, o‘z raqami tugma bilan so‘raladi', async () => {
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', { ...own, forwarded: true }, ME.tgId)).toBe(true);
    expect(verifyByPhone).not.toHaveBeenCalled();
    expect(last().body.text).toBe(T.uz.ownNumber);
    expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });

  it('kimligini o‘qib bo‘lmasa (baza javob bermadi) tugmani bosgan advokat umumiy maslahat emas, «javob bermayapti» ni oladi', async () => {
    h.readFail = true;
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId)).toBe(true);
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.down]);
    expect(verifyByPhone).not.toHaveBeenCalled();
  });

  it('oqimni boshlab, keyin boshqa toifani bosgan odamning raqami ham tekshiriladi (lawyerLead)', async () => {
    h.citizens.add(ME.tgId);
    h.leads.add(ME.tgId);
    verifyByPhone.mockResolvedValue({ kind: 'ask_name' });
    expect(await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId)).toBe(true);
    expect(verifyByPhone).toHaveBeenCalledTimes(1);
  });

  it('avvaldan tasdiqlangan advokat raqamini qayta yuborsa «litsenziya faol» deyilmaydi (reyestr so‘ralmagan)', async () => {
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: false, doc: doc({ reg: reg(), verified: true, area: undefined }) });
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId);
    expect(msgs()[0].body.text).toBe(T.uz.already('Toshev Bahrom Ilhom o‘g‘li'));
    for (const lang of ['uz', 'ru', 'en'] as const) expect(T[lang].already('X')).not.toMatch(/litsenziya faol|лицензия действует|licence active/);
  });

  it('avval admin qaror chiqargan ariza tasdiqlansa: o‘zi qo‘shilmaydi — adminlarga tugmali karta boradi (faqat shu tekshiruvda)', async () => {
    const d = doc({ status: 'pending', decidedAt: 5, submittedAt: 7, reg: reg(), verified: true });
    finishPendingJoin.mockResolvedValue(null);
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: false, fresh: true, doc: d });
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId);
    expect(to(CHAT).at(-1)!.body.text).toBe(T.uz.pending);
    expect(to(900)).toHaveLength(1);
    expect(markup(to(900)[0])).toContain('law:ok:');
    expect(to(900)[0].body.text).toContain("reyestr bo'yicha tasdiqlangan");
    // Raqam qayta yuborilsa (endi «fresh» emas) adminlarga ikkinchi karta bormaydi
    verifyByPhone.mockResolvedValue({ kind: 'verified', listed: false, doc: d });
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId);
    expect(to(900)).toHaveLength(1);
  });

  it('raqami mos kelgan advokat band yozuvga urilsa: unga «adminlarga xabar berdik», adminlarga — kimda bandligi', async () => {
    verifyByPhone.mockResolvedValue({ kind: 'taken', proven: { holder: 4440404, fullName: 'Toshev Bahrom Ilhom o‘g‘li' } });
    await bl.onLawyerContact(CHAT, ME, 'ru', own, ME.tgId);
    expect(to(CHAT).map((m) => m.body.text)).toEqual([T.ru.takenTold]);
    expect(to(900)).toHaveLength(1);
    expect(to(900)[0].body.text).toContain('Reyestr yozuvi band');
    expect(to(900)[0].body.text).toContain('/advokat 4440404');
    expect(to(900)[0].body.text).toContain(`ID ${ME.tgId}`);
    // Isbotsiz «band» (ism bo'yicha) — adminlarga yozilmaydi
    h.sent.length = 0;
    verifyByPhone.mockResolvedValue({ kind: 'taken' });
    await bl.onLawyerContact(CHAT, ME, 'ru', own, ME.tgId);
    expect(to(CHAT).map((m) => m.body.text)).toEqual([T.ru.taken]);
    expect(to(900)).toHaveLength(0);
  });

  it('ro‘yxatdagi advokatning litsenziyasi faol emas: «qo‘shilmaydi» deb ro‘yxatda qoldirilmaydi — adminlarga chiqarish tugmali karta', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved', submittedAt: 9 }));
    verifyByPhone.mockResolvedValue({ kind: 'unlicensed', listed: true, fullName: 'Toshev Bahrom Ilhom o‘g‘li' });
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId);
    expect(to(CHAT).map((m) => m.body.text)).toEqual([T.uz.unlicensedListed]);
    expect(to(900)).toHaveLength(1);
    expect(to(900)[0].body.text).toContain('Litsenziya faol emas');
    expect(markup(to(900)[0])).toContain(`law:off:${ME.tgId}:9`);
  });

  it('F.I.Sh. kutilayotganda: kirillcha savol va «men…» gaplar ism emas; vergul va qator uzilishi ismni buzmaydi', async () => {
    h.awaiting.add(ME.tgId);
    for (const q of ['Алимент қанча', 'Нима қилиш керак', 'Мне нужна помощь', 'Men advokat emasman', "Meni ishdan bo'shatishdi", 'I was fired yesterday']) expect(await bl.onLawyerText(CHAT, ME, 'uz', q), q).toBe(false);
    expect(verifyByName).not.toHaveBeenCalled();
    verifyByName.mockResolvedValue({ kind: 'not_found' });
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Karimov Aziz, Anvar o‘g‘li')).toBe(true);
    expect(await bl.onLawyerText(CHAT, ME, 'uz', 'Karimov Aziz\nAnvar o‘g‘li')).toBe(true);
    expect(verifyByName.mock.calls.map((c) => c[1])).toEqual(['Karimov Aziz Anvar o‘g‘li', 'Karimov Aziz Anvar o‘g‘li']);
    // «Topilmadi» matni qayta urinish yo'lini aytadi va savol yozish mumkinligini va'da qiladi
    expect(last().body.text).toBe(T.uz.notFound);
    for (const lang of ['uz', 'ru', 'en'] as const) expect(T[lang].notFound).toContain('/advokat');
  });

  it('natija yetib borgach «javob berildi» belgilanadi: keyingi xabar yetmasa ham umumiy «qayta yuboring» chiqmaydi', async () => {
    const run = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    verifyByPhone.mockResolvedValue({ kind: 'ask_name' });
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId, run);
    expect(run.answered).toBe(true);
    // Birinchi xabarning o'zi yetmagan bo'lsa — belgi qo'yilmaydi
    const lost = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    h.failChats.add(CHAT);
    await bl.onLawyerContact(CHAT, ME, 'uz', own, ME.tgId, lost);
    expect(lost.answered).toBeUndefined();
    h.failChats.clear();
    h.awaiting.add(ME.tgId);
    const named = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    verifyByName.mockResolvedValue({ kind: 'many', count: 2 });
    await bl.onLawyerText(CHAT, ME, 'uz', 'Toshev Bahrom', named);
    expect(named.answered).toBe(true);
  });

  it('isbotlanmagan yozuv bilan davom etayotgan ariza: yo‘nalish savolidan oldin qayta urinish tugmasi', async () => {
    h.lawyers.set(ME.tgId, doc({ reg: reg({ phoneMatch: false }), area: undefined }));
    await bl.askLawyerArea(CHAT, ME, 'uz');
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.retry, T.uz.area]);
    expect(msgs()[0].body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });

  it('eski tugmalar (la:, lr:) /advokat bilan bir xil javob beradi: yashirin profilga «ro‘yxatdasiz» deyilmaydi, muddati o‘tgan rad — qayta tekshiruv', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved', name: 'A.K' }));
    startLawyer.mockResolvedValue('approved');
    await bl.onLawyerCallback(cb('la:oila', CHAT), CHAT, ME, 'uz', false);
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.hidden]);
    h.sent.length = 0;
    joinLawyer.mockResolvedValue({ doc: h.lawyers.get(ME.tgId), notify: false, auto: false, gifted: false });
    await bl.onLawyerCallback(cb('lr:1', CHAT), CHAT, ME, 'uz', false);
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.hidden]);
    h.sent.length = 0;
    const old = doc({ status: 'rejected', decidedAt: Date.now() - 2 * 86_400_000 });
    h.lawyers.set(ME.tgId, old);
    joinLawyer.mockResolvedValue({ doc: old, notify: false, auto: false, gifted: false });
    await bl.onLawyerCallback(cb('lr:1', CHAT), CHAT, ME, 'uz', false);
    expect(last().body.text).toBe(T.uz.verify); // «bir sutka kuting» emas
  });

  it('/kabinet: yashirin profilga kabinet bilan birga nima qilish kerakligi ham aytiladi', async () => {
    h.lawyers.set(ME.tgId, doc({ status: 'approved', name: 'A.K' }));
    await bl.showCabinet(CHAT, ME.tgId, 'uz');
    expect(msgs().map((m) => m.body.text)).toEqual([T.uz.cabinet, T.uz.hidden]);
    expect(last().body.reply_markup.keyboard[0][0].request_contact).toBe(true);
  });

  it('admin kartasi: belgi nimaga asoslangani ko‘rinadi; raqam teng, lekin yagonaligi isbotlanmagan bo‘lsa — shu aytiladi', () => {
    const byAdmin = bl.lawyerAdminText(doc({ status: 'approved', reg: reg({ phoneMatch: false }), verified: true }));
    expect(byAdmin).toContain('admin tasdiqlagan (telefon bilan isbotlanmagan)');
    expect(byAdmin).not.toContain("reyestr bo'yicha tasdiqlangan");
    const same = bl.lawyerAdminText(doc({ status: 'pending', phone: '712223344', reg: reg({ phoneMatch: false, sameNumber: true }) }));
    expect(same).toContain('Telefon yagona ekani isbotlanmadi');
    expect(same).toContain('+998712223344');
    expect(same).not.toContain('Telefon mos kelmadi');
    // Avval qaror chiqarilgan reyestrsiz ariza «o'zi qo'shiladi» deb va'da qilinmaydi
    expect(bl.lawyerAdminText(doc({ status: 'pending', decidedAt: 5 }))).toContain("o'zi qo'shilmaydi");
    expect(bl.lawyerAdminText(doc({ status: 'pending' }))).toContain("ro'yxatga o'zi qo'shiladi");
  });

  it('rad etilgan hujjat tugmalari: isbotlanmagan yozuv bilan — nima qilishi yozilgan; reyestrsiz — faqat avval ro‘yxatda bo‘lganga', () => {
    const keys = (l: LawyerDoc) => bl.lawyerKeyboard(l).inline_keyboard.flat().map((b) => b.text);
    expect(keys(doc({ status: 'rejected', reg: reg({ phoneMatch: false }) }))).toEqual(['✅ Reyestr yozuvi bilan tasdiqlash']);
    expect(keys(doc({ status: 'rejected', lastLeadAt: 5 }))).toEqual(['↩️ Baribir tasdiqlash']);
    expect(keys(doc({ status: 'rejected', reg: reg(), verified: true }))).toEqual(['↩️ Baribir tasdiqlash']);
    expect(keys(doc({ status: 'rejected' }))).toEqual([]); // hech qachon ro'yxatda bo'lmagan: tekshiruvsiz qo'shib bo'lmaydi
  });

  it('admin: reyestrsiz rad etilgan odamni «Baribir tasdiqlash» qo‘shmaydi — sababi aytiladi', async () => {
    decideLawyer.mockResolvedValue({ doc: doc({ status: 'rejected' }), changed: false, gifted: false });
    await bl.onLawyerCallback(cb(`law:re:${ME.tgId}`), 900, ME, 'uz', true);
    expect(to(900).some((m) => String(m.body.text).includes('Reyestr tekshiruvisiz ariza tasdiqlanmaydi'))).toBe(true);
    expect(to(ME.tgId)).toHaveLength(0);
  });

  it('admin «Yozuvni bekor qilish» (un): advokat ro‘yxatda qoladi, unga qayta tekshiruv tugmasi boradi', async () => {
    decideLawyer.mockResolvedValue({ doc: doc({ status: 'approved' }), changed: true, gifted: false });
    expect(await bl.onLawyerCallback(cb(`law:un:${ME.tgId}:5`), 900, ME, 'uz', false)).toBe(true);
    expect(decideLawyer).not.toHaveBeenCalled(); // admin emas
    h.langs.set(ME.tgId, 'ru');
    await bl.onLawyerCallback(cb(`law:un:${ME.tgId}:5`), 900, ME, 'uz', true);
    expect(decideLawyer).toHaveBeenCalledWith(ME.tgId, 'un', 5);
    const toLawyer = to(ME.tgId).at(-1)!;
    expect(toLawyer.body.text).toBe(T.ru.regDropped);
    expect(toLawyer.body.reply_markup.keyboard[0][0].request_contact).toBe(true);
    expect(toLawyer.body.text).not.toMatch(/исключены|chiqarildingiz/);
  });

  it('eski advokatlarga xabar ikkinchi marta yuborilmaydi (again bo‘lmasa)', async () => {
    const legacy = (tgId: number, extra: Record<string, unknown> = {}) => ({ tgId, name: 'Qodirov Sanjar', username: `u${tgId}`, area: 'oila', region: 'Navoiy', status: 'approved', createdAt: 1, ...extra });
    h.unverified = [legacy(101, { noticeAt: 5 }), legacy(102)];
    expect(await bl.notifyUnverified({ send: false })).toEqual({ total: 2, hidden: 0, sent: 0, failed: 0, skipped: 1 });
    expect(await bl.notifyUnverified({ send: true })).toEqual({ total: 2, hidden: 0, sent: 1, failed: 0, skipped: 1 });
    expect(to(101)).toHaveLength(0);
    expect(h.noticed).toEqual([102]);
    expect(await bl.notifyUnverified({ send: true, again: true })).toMatchObject({ sent: 2, skipped: 0 });
  });

  it('ko‘rib chiqilayotgan holat matnlari «reyestrdagi telefon boshqa» deb da’vo qilmaydi (raqam umumiy yoki reyestrda yo‘q bo‘lishi mumkin)', () => {
    const claim = /farq qiladi|boshqa bo'lgani|отличается|другой|differs|is different/;
    for (const lang of ['uz', 'ru', 'en'] as const) for (const text of [T[lang].review, T[lang].reviewSent]) expect(text, lang).not.toMatch(claim);
    for (const lang of ['uz', 'ru', 'en'] as const) expect(T[lang].mismatch(null, true)).not.toMatch(/Siz reyestrda borsiz|Вы есть в реестре|You are in the registry/);
  });
});
