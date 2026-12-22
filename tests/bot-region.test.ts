// Advokat so'rovidagi hudud qadami: bot fuqarodan hududni bir marta so'raydi, hisobda eslab qoladi va so'rovni shu hudud bilan yuboradi.
// Telegram va baza — xotiradagi soxta nusxalar (tests/bot.test.ts dagi kabi). So'rovni yaratish (lead-flow) soxta; oxirgi sinovda — haqiqiy.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import { LAW_REGIONS } from '../src/domain/lawyers';

const h = vi.hoisted(() => ({
  sent: [] as { method: string; body: Record<string, any> }[],
  /** getDb qaytaradigan baza; null — ulanmagan */
  db: null as any,
  /** store.ts uzgichi: false — baza hozirgina javob bermagan */
  healthy: true,
  chat: { text: [] as string[], voice: [] as string[] },
}));

vi.mock('../src/server/telegram.js', () => ({
  APP_URL: 'https://example.test',
  BOT_USERNAME: 'mydavo_bot',
  MINI_APP_URL: 'https://example.test/?v=test',
  BUILD_TAG: 'test',
  tg: vi.fn(async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    return { ok: true };
  }),
  tgDownload: vi.fn(async (fileId: string) => new TextEncoder().encode(`bytes-of-${fileId}`)),
}));
// Tugma formati shartnomadagidek (src/server/lead-flow.ts); so'rov qanday chaqirilishi shu soxta funksiyadan ko'rinadi
vi.mock('../src/server/lead-flow.js', () => ({
  LEAD_CB: { take: (id: string) => `ld:t:${id}`, more: (id: string) => `ld:m:${id}` },
  LEAD_CB_RE: /^ld:(t|m):([a-z0-9]{10})$/,
  CABINET_URL: 'https://example.test/?v=test&open=cabinet',
  submitLead: vi.fn(),
  acceptLead: vi.fn(),
  resendLead: vi.fn(),
  offerWaiting: vi.fn(),
}));
vi.mock('../src/server/leads.js', async (orig) => ({ ...(await orig<typeof import('../src/server/leads')>()), openLeadOf: vi.fn() }));
vi.mock('../src/server/speech.js', () => ({ transcribe: vi.fn() }));
vi.mock('../src/server/admin-stats.js', () => ({ adminReport: vi.fn(), statsText: vi.fn() }));
vi.mock('../src/server/bot-docs.js', () => ({ chatDocument: vi.fn(async () => {}) }));
vi.mock('../src/server/bot-chat.js', () => ({
  BOT_LIMITS: { free: { text: 5, voice: 3 }, pro: { text: 150, voice: 30 } },
  chatText: vi.fn(async (_c: number, _u: number, t: string) => void h.chat.text.push(t)),
  chatVoice: vi.fn(async (_c: number, _u: number, v: { file_id: string }) => void h.chat.voice.push(v.file_id)),
  resetChat: vi.fn(async () => {}),
  budget: vi.fn(async () => true),
  voiceByteLimit: () => 1_000_000,
}));
vi.mock('../src/server/referral.js', async (orig) => ({ ...(await orig<typeof import('../src/server/referral')>()), addReferral: vi.fn(async () => null), markStarted: vi.fn(async () => {}) }));
// Bot hududni store.ts orqali emas, kutilayotgan tavsif bilan bitta tranzaksiyada yozadi (bot-lead-draft.ts, changeState): bu soxta
// nusxada setAccountRegion yo'q — bot uni chaqirsa, sinov xato bilan tushadi
vi.mock('../src/server/store.js', () => ({
  recordEvent: vi.fn(async () => {}),
  countAccounts: vi.fn(async () => 0),
  markLawyerLead: vi.fn(async () => {}),
  setAccountRole: vi.fn(async () => {}),
  upsertAccount: vi.fn(async () => ({ isNew: false, stored: true })),
  incrementWindow: vi.fn(async () => 1),
  getDb: vi.fn(async () => h.db),
  dbHealthy: () => h.healthy,
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
}));
vi.mock('../src/server/billing.js', async (orig) => ({ ...(await orig<typeof import('../src/server/billing')>()), adminIds: async () => [900], getAccount: async (id: number) => h.db?.docs.get(`accounts/${id}`) }));

const { handleUpdate, resetRate } = await import('../src/server/bot');
const { resetBotLang, pickLang } = await import('../src/server/bot-lang');
const { onLeadCallback } = await import('../src/server/bot-leads');
const flow = await import('../src/server/lead-flow.js');
const leads = await import('../src/server/leads.js');
const speech = await import('../src/server/speech.js');
const R = await import('../src/server/bot-lead-region');

type U = { id: number; first_name: string; username?: string };
type Sent = Record<string, any>;
const user: U = { id: 101, first_name: 'Nodira', username: 'nodira' };
const msg = (extra: Record<string, any>, from: U = user) => ({ message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, ...extra } });
/** Tugma bosildi; `messageId` — tugma turgan xabar */
const tap = (data: string, messageId = 7, from: U = user) => ({ callback_query: { id: 'c1', from, data, message: { message_id: messageId, chat: { id: from.id, type: 'private' } } } });

const account = (id = user.id): Record<string, any> | undefined => h.db.docs.get(`accounts/${id}`);
const draft = (id = user.id) => account(id)?.leadDraft;
/** Fuqaroning hisobida saqlangan hudud (ilova yoki oldingi so'rov qo'ygan); null — ilovada olib tashlangan */
const seed = (region: string | null, id = user.id) => void h.db.docs.set(`accounts/${id}`, { ...account(id), region });
const submits = () => vi.mocked(flow.submitLead).mock.calls.map((c) => c[0]);
/** Hisobga tushgan hudud yozuvlari ([id, hudud]); `seed` bazaga to'g'ridan-to'g'ri qo'yadi — u bu yerda ko'rinmaydi */
const saves = () =>
  ((h.db?.log ?? []) as { path: string; data: Record<string, unknown> }[]).filter((w) => w.path.startsWith('accounts/') && 'region' in w.data).map((w) => [Number(w.path.split('/')[1]), w.data.region]);
const by = (method: string): Sent[] => h.sent.filter((s) => s.method === method).map((s) => s.body);
const methods = () => h.sent.map((s) => s.method);
const last = () => by('sendMessage').at(-1)!;
const rows = (m: Sent) => (m.reply_markup?.inline_keyboard ?? []) as { text: string; callback_data?: string }[][];
const datas = (m: Sent) => rows(m).flat().map((b) => b.callback_data);
const labels = (m: Sent) => rows(m).flat().map((b) => b.text);

const QUESTION = 'Ikki oydan beri oyligimni berishmayapti';
const LANG_ROW = ['lang:uz:need', 'lang:ru:need', 'lang:en:need'];
const REGIONS = LAW_REGIONS.map((_, i) => `lead:rg:${i}`);
/** Savol ostidagi tugmalar; odatdagi tavsif oynasi; hududi ma'lum fuqaroning oynasi */
const ASK = [...REGIONS, 'lead:rg:skip', ...LANG_ROW];
const PROMPT = ['lead:skip:mehnat', 'lead:cancel', ...LANG_ROW];
const PROMPT_REGION = ['lead:skip:mehnat', 'lead:rg', 'lead:cancel', ...LANG_ROW];
const RU = ['г. Ташкент', 'Ташкентская область', 'Андижан', 'Бухара', 'Фергана', 'Джизак', 'Наманган', 'Навои', 'Кашкадарья', 'Каракалпакстан', 'Самарканд', 'Сырдарья', 'Сурхандарья', 'Хорезм'];
const EN = ['Tashkent city', 'Tashkent region', 'Andijan', 'Bukhara', 'Fergana', 'Jizzakh', 'Namangan', 'Navoi', 'Kashkadarya', 'Karakalpakstan', 'Samarkand', 'Syrdarya', 'Surkhandarya', 'Khorezm'];
const HEAD = "🙋 <b>Advokat so'rovi</b> · Mehnat";
const ASK_UZ = "Qaysi hududdasiz? Tugmalardan birini bosing — so'rovingiz avval shu hududdagi advokatlarga boradi.";
const TELL_UZ = 'Muammoingizni 1–3 gap bilan yozib yuboring';
const GONE = {
  uz: "Bu oyna eskirgan. Hududni keyingi so'rovda tanlashingiz mumkin.",
  ru: 'Это окно устарело. Регион можно выбрать при следующем запросе.',
  en: 'This prompt has expired. You can choose a region with your next request.',
} as const;
/** Hisobdagi so'rov: nomi, yo'nalishi va matni bilan — hudud alohida tekshiriladi */
const lead = (extra: Record<string, unknown> = {}) => ({ tgId: 101, name: 'Nodira', username: 'nodira', area: 'mehnat', text: QUESTION, lang: 'uz', ...extra });

beforeEach(() => {
  resetBotLang();
  resetRate();
  h.sent.length = 0;
  h.chat.text.length = 0;
  h.chat.voice.length = 0;
  h.db = fakeDb();
  h.healthy = true;
  vi.mocked(flow.submitLead).mockReset().mockResolvedValue({ lead: {} as never, sent: 3, fresh: true });
  vi.mocked(leads.openLeadOf).mockReset().mockResolvedValue(undefined);
  vi.mocked(speech.transcribe).mockReset().mockResolvedValue({ text: '' });
});

describe('hudud tugmalari va nomlari', () => {
  it("tugma ma'lumoti qat'iy o'qiladi: 0..13 — hudud; qolgani — begona tugma yoki «bunday hudud yo'q»", () => {
    expect(LAW_REGIONS).toHaveLength(14);
    expect(LAW_REGIONS.map((_, i) => R.regionTap(R.REGION_CB.pick(i)))).toEqual(LAW_REGIONS.map((region) => ({ kind: 'pick', region })));
    expect([R.regionTap('lead:rg'), R.regionTap('lead:rg:skip'), R.regionTap('lead:rg:back')]).toEqual([{ kind: 'list' }, { kind: 'skip' }, { kind: 'back' }]);
    for (const bad of ['lead:rg:14', 'lead:rg:99', 'lead:rg:-1', 'lead:rg:07', 'lead:rg:1e1', 'lead:rg:1.0', 'lead:rg: 1', 'lead:rg:', 'lead:rg:1:2', 'lead:rg:skip2', 'lead:rg:constructor']) expect(R.regionTap(bad)).toEqual({ kind: 'bad' });
    for (const other of ['lead:skip', 'lead:skip:mehnat', 'lead:cancel', 'lead:rgx', 'lead:r', 'xlead:rg:1', 'need', 'lr:3', '', undefined]) expect(R.regionTap(other)).toBeNull();
  });

  it("har bir hududning nomi uch tilda bor; o'zbekchasi — ro'yxatdagi qiymatning o'zi", () => {
    expect(LAW_REGIONS.map((r) => R.regionName(r, 'uz'))).toEqual(LAW_REGIONS);
    expect(LAW_REGIONS.map((r) => R.regionName(r, 'ru'))).toEqual(RU);
    expect(LAW_REGIONS.map((r) => R.regionName(r, 'en'))).toEqual(EN);
    for (const names of [RU, EN]) expect(new Set(names.filter(Boolean)).size).toBe(14);
    expect(R.regionName('Mars', 'ru')).toBe('Mars'); // ro'yxatda yo'q qiymat xato chiqarmaydi
  });

  it('matnlar uch tilda, bir xil tarkibda; nom matnga qo‘yiladi', () => {
    const keys = Object.keys(R.REGION_T.uz).sort();
    for (const lang of ['uz', 'ru', 'en'] as const) {
      const t = R.REGION_T[lang];
      expect(Object.keys(t).sort()).toEqual(keys);
      for (const s of [t.ask, t.skip, t.change, t.back, t.gone, t.bad]) expect(s.trim().length).toBeGreaterThan(3);
      for (const f of [t.line, t.picked, t.chosen]) expect(f('Buxoro')).toContain('Buxoro');
    }
    expect(datas({ reply_markup: R.regionAskKeyboard('uz') })).toEqual(ASK);
    expect(datas({ reply_markup: R.regionListKeyboard('uz') })).toEqual([...REGIONS, 'lead:rg:back']);
  });
});

describe("hududi saqlanmagan fuqaro: tavsifdan oldin hudud so'raladi", () => {
  it("savol: bir gaplik izoh, 14 ta hudud (qatoriga ikkitadan), «O'tkazib yuborish» va til; tavsif shu paytdan kutiladi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    const asked = by('sendMessage');
    expect(asked).toHaveLength(1); // tavsif oynasi hali yuborilmagan
    expect(asked[0]).toMatchObject({ chat_id: 101, parse_mode: 'HTML', text: `${HEAD}\n\n${ASK_UZ}` });
    const keys = rows(asked[0]);
    expect(keys.map((r) => r.length)).toEqual([2, 2, 2, 2, 2, 2, 2, 1, 3]);
    expect(keys.slice(0, 7).flat()).toEqual(LAW_REGIONS.map((text, i) => ({ text, callback_data: `lead:rg:${i}` })));
    expect(keys[7]).toEqual([{ text: "⏭ O'tkazib yuborish", callback_data: 'lead:rg:skip' }]);
    expect(keys[8].map((b) => b.callback_data)).toEqual(LANG_ROW);
    // Hudud kutilayotgan tavsifga nusxalanmaydi: so'rov hisobdagi hudud bilan ketadi
    expect(draft()).toEqual({ area: 'mehnat', at: expect.any(Number), pick: true, list: null });
    expect([submits(), saves()]).toEqual([[], []]);

    // Suhbatdagi tugma ham shunday so'raydi; yo'nalish sarlavhada
    await handleUpdate(tap('need:qarz'));
    expect(last().text).toBe(`🙋 <b>Advokat so'rovi</b> · Qarz va shartnoma\n\n${ASK_UZ}`);
    await handleUpdate(tap('need'));
    expect(last().text).toBe(`🙋 <b>Advokat so'rovi</b>\n\n${ASK_UZ}`);
    expect(datas(last())).toEqual(ASK);
    expect(draft()).toMatchObject({ area: null, pick: true });
  });

  it("hududni bosmasdan muammosini yozgan odam savolda qolib ketmaydi: shu xabar — tavsif, so'rov hududsiz ketadi", async () => {
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead()]); // `region` maydoni yo'q
    expect(h.chat.text).toEqual([]);
    expect([saves(), account()?.region]).toEqual([[], undefined]);
    // Hech narsa saqlanmagan: savol keyingi so'rovda yana beriladi
    h.sent.length = 0;
    await handleUpdate(tap('need:mehnat'));
    expect(datas(last())).toEqual(ASK);
    // Ovozli xabar ham tavsif bo'ladi
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ text: 'Oylik berilmadi' });
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
    expect(submits()).toEqual([lead(), lead({ text: 'Oylik berilmadi' })]);
    expect(h.chat.voice).toEqual([]);
  });

  it("hudud bosilsa: hisobga yoziladi, savol xabarida tugmalar o'rnida tanlov qoladi, keyin tavsif oynasi keladi; so'rov shu hudud bilan ketadi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:10'));
    expect(saves()).toEqual([[101, 'Samarqand']]);
    // Hudud va kutish bitta yozuvda: ikkalasi birga saqlanadi
    expect(h.db.log.filter((w: { path: string }) => w.path === 'accounts/101').slice(-1)[0].data).toEqual({ region: 'Samarqand', leadDraft: { area: 'mehnat', at: expect.any(Number), pick: false, list: null } });
    expect(account()).toMatchObject({ region: 'Samarqand', leadDraft: { area: 'mehnat', pick: false } });
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageText', 'sendMessage']);
    expect(by('answerCallbackQuery')[0]).toEqual({ callback_query_id: 'c1' });
    expect(by('editMessageText')[0]).toEqual({ chat_id: 101, message_id: 7, text: `${HEAD}\n\n📍 Hudud: <b>Samarqand</b> ✅`, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } });
    const prompt = last();
    // Izoh hozirgina savolda aytildi, tanlov tepadagi xabarda turibdi: oynada faqat hududning o'zi
    expect(prompt.text.startsWith(`${HEAD}\n📍 Hududingiz: Samarqand\n\n${TELL_UZ}`)).toBe(true);
    expect(prompt).toMatchObject({ chat_id: 101, parse_mode: 'HTML' });
    expect(rows(prompt).slice(0, 3)).toEqual([
      [{ text: '➡️ Yozmasdan yuborish', callback_data: 'lead:skip:mehnat' }],
      [{ text: "📍 Hududni o'zgartirish", callback_data: 'lead:rg' }],
      [{ text: '✖️ Bekor qilish', callback_data: 'lead:cancel' }],
    ]);
    expect(datas(prompt)).toEqual(PROMPT_REGION);

    await handleUpdate(msg({ text: `  ${QUESTION} ` }));
    expect(submits()).toEqual([lead({ region: 'Samarqand' })]);
    expect(draft()).toBeNull();
    // Hudud eslab qolindi: keyingi so'rovda savol yo'q
    h.sent.length = 0;
    await handleUpdate(tap('need:oila'));
    expect(by('sendMessage')).toHaveLength(1);
    expect(last().text).toContain('📍 Hududingiz: Samarqand');
  });

  it("«O'tkazib yuborish»: tugmalar olinadi, odatdagi oyna keladi, hech narsa saqlanmaydi — savol keyingi so'rovda yana beriladi", async () => {
    await handleUpdate(tap('need:mehnat'));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:skip'));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup', 'sendMessage']);
    expect(by('answerCallbackQuery')[0]).toEqual({ callback_query_id: 'c1' });
    expect(by('editMessageReplyMarkup')[0]).toEqual({ chat_id: 101, message_id: 7, reply_markup: { inline_keyboard: [] } });
    expect(last().text.startsWith(`${HEAD}\n\n${TELL_UZ}`)).toBe(true); // hudud qatori yo'q
    expect(datas(last())).toEqual(PROMPT);
    expect([saves(), account()?.region]).toEqual([[], undefined]);
    expect(draft()).toEqual({ area: 'mehnat', at: expect.any(Number), pick: false, list: null });
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead()]);
    h.sent.length = 0;
    await handleUpdate(tap('need:mehnat'));
    expect(datas(last())).toEqual(ASK);
  });
});

describe('hududi saqlangan fuqaro', () => {
  it("tavsif oynasi darhol keladi: hudud qatori va «Hududni o'zgartirish» tugmasi bilan; savol berilmaydi", async () => {
    seed('Samarqand');
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    expect(by('sendMessage')).toHaveLength(1);
    expect(last().text.startsWith(`${HEAD}\n📍 Hududingiz: Samarqand — so'rov avval shu hududdagi advokatlarga boradi.\n\n${TELL_UZ}`)).toBe(true);
    expect(datas(last())).toEqual(PROMPT_REGION);
    expect(draft()).toEqual({ area: 'mehnat', at: expect.any(Number), pick: false, list: null });
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Samarqand' })]);
    expect(saves()).toEqual([]); // hisobga qayta yozilmaydi
  });

  it("«Hududni o'zgartirish»: oyna tugmalari o'rniga ro'yxat («Orqaga» bilan); tanlov saqlanadi, oyna yangi hudud bilan joyiga qaytadi", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat'));
    account()!.leadDraft.at -= 9 * 60_000; // oyna 9 daqiqa oldin ochilgan
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg', 42));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    const list = by('editMessageReplyMarkup')[0];
    expect(list).toMatchObject({ chat_id: 101, message_id: 42 });
    expect(rows(list).map((r) => r.length)).toEqual([2, 2, 2, 2, 2, 2, 2, 1]);
    expect(datas(list)).toEqual([...REGIONS, 'lead:rg:back']);
    expect(rows(list).at(-1)).toEqual([{ text: '⬅️ Orqaga', callback_data: 'lead:rg:back' }]);
    expect([saves(), draft().list, account()?.region]).toEqual([[], 42, 'Samarqand']); // ro'yxatni ochish hududni o'zgartirmaydi
    expect(Date.now() - draft().at).toBeLessThan(5_000); // odam oyna bilan ishlayapti: kutish muddati yangilanadi, tanlaguncha eskirmaydi

    // «Orqaga»: oynaning o'z tugmalari qaytadi
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:back', 42));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    expect(datas(by('editMessageReplyMarkup')[0])).toEqual(PROMPT_REGION);
    expect(saves()).toEqual([]);

    await handleUpdate(tap('lead:rg', 42));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:3', 42));
    expect(saves()).toEqual([[101, 'Buxoro']]);
    expect(account()).toMatchObject({ region: 'Buxoro', leadDraft: { area: 'mehnat', list: 42 } }); // ro'yxat shu xabarniki bo'lib qoladi
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageText']); // yangi xabar yo'q: o'sha oyna tiklanadi
    const restored = by('editMessageText')[0];
    expect(restored).toMatchObject({ chat_id: 101, message_id: 42, parse_mode: 'HTML' });
    expect(restored.text.startsWith(`${HEAD}\n📍 Hududingiz: Buxoro — so'rov avval shu hududdagi advokatlarga boradi.\n\n${TELL_UZ}`)).toBe(true);
    expect(datas(restored)).toEqual(PROMPT_REGION);

    // Oqim ichida almashtirilgan hudud — so'rov ketadigan hudud
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Buxoro' })]);
  });

  it("«Yozmasdan yuborish» va ovozli tavsif ham hudud bilan ketadi; eski oynadagi tugma — hisobdagi hudud bilan", async () => {
    seed('Navoiy');
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(tap('lead:skip:mehnat'));
    expect(submits()).toEqual([lead({ region: 'Navoiy', text: '' })]);
    // Kutish allaqachon o'chgan (eski oyna): tugma baribir ishlaydi va fuqaroning hududi yo'qolmaydi
    expect(draft()).toBeNull();
    await handleUpdate(tap('lead:skip:oila'));
    expect(submits()[1]).toEqual(lead({ area: 'oila', region: 'Navoiy', text: '' }));

    await handleUpdate(tap('need:mehnat'));
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ text: 'Oylik berilmadi' });
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
    expect(submits()[2]).toEqual(lead({ region: 'Navoiy', text: 'Oylik berilmadi' }));
  });

  it("hudud ovoz tanilayotgan paytda almashtirilsa, so'rov yangi hudud bilan ketadi", async () => {
    seed('Navoiy');
    await handleUpdate(tap('need:mehnat'));
    vi.mocked(speech.transcribe).mockImplementationOnce(async () => {
      await handleUpdate(tap('lead:rg', 42));
      await handleUpdate(tap('lead:rg:13', 42));
      return { text: 'Oylik berilmadi' };
    });
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
    expect(submits()).toEqual([lead({ region: 'Xorazm', text: 'Oylik berilmadi' })]);
  });

  it("so'rov hisobdagi hozirgi hudud bilan ketadi: oyna ochiq turganda ilovada almashtirilgan yoki olib tashlangan hudud ham (alohida o'qishsiz)", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat'));
    seed('Andijon'); // shu orada ilovada almashtirildi: fuqaroning oxirgi tanlovi ustun
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Andijon' })]);
    // Ilovada olib tashlandi: so'rov hududsiz ketadi — ochiq oyna eski hududni qaytarib olib kelmaydi
    await handleUpdate(tap('need:mehnat'));
    seed(null);
    expect(JSON.stringify(account())).not.toContain('Andijon'); // hisob hujjatining hech bir joyida eski hudud qolmagan
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()[1]).toEqual(lead());
    // Hisob o'qilmagan paytda ochilgan oyna (hududsiz): yuborish paytida hisobdagi hudud ishlatiladi
    seed('Andijon');
    h.healthy = false;
    await handleUpdate(tap('need:mehnat'));
    expect(draft()).toMatchObject({ pick: false });
    h.healthy = true;
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()[2]).toEqual(lead({ region: 'Andijon' }));
  });

  it("eski (muddati o'tgan) oynadagi tugmalar ham hozirgi tanlovni ishlatadi: til tugmasi va «Yozmasdan yuborish» eski hududni qaytarmaydi", async () => {
    seed('Andijon');
    await handleUpdate(tap('need:mehnat'));
    account()!.leadDraft.at -= 2 * 86_400_000; // oyna ikki kun oldin ochilgan
    seed(null); // keyin ilovada hudud olib tashlandi
    // Eski oynadagi til tugmasi: oyna yangi tilda qaytadi — hududsiz; keyingi tavsif ham hududsiz ketadi
    h.sent.length = 0;
    await handleUpdate(tap('lang:en:need'));
    expect(by('sendMessage')).toHaveLength(1);
    expect(last().text).not.toContain('📍');
    expect(datas(last())).toEqual(PROMPT);
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ lang: 'en' })]);
    // Oyna hudud bilan ochilgan, ikki kundan keyin ilovada boshqa hudud tanlandi: shu oynadagi «Yozmasdan yuborish» — yangi hudud bilan
    seed('Andijon');
    await handleUpdate(tap('need:oila'));
    expect(last().text).toContain('📍 Your region: Andijan');
    account()!.leadDraft.at -= 2 * 86_400_000;
    seed('Xorazm');
    await handleUpdate(tap('lead:skip:oila'));
    expect(submits()[1]).toEqual(lead({ area: 'oila', region: 'Xorazm', text: '', lang: 'en' }));
  });
});

describe('hudud qadami bilan ham avvalgi qoidalar ishlaydi', () => {
  it("ochiq so'rovi bor fuqarodan hudud ham, tavsif ham so'ralmaydi", async () => {
    vi.mocked(leads.openLeadOf).mockResolvedValue({ id: 'abc123def4' } as never);
    for (const region of [null, 'Samarqand']) {
      if (region) seed(region);
      h.sent.length = 0;
      await handleUpdate(tap('need:mehnat'));
      expect(by('sendMessage').map((m) => m.text)).toEqual(["Sizda ochiq so'rov bor ✅ Advokat uni qabul qilishi bilan bot sizga xabar beradi."]);
      expect(draft() ?? null).toBeNull();
    }
    expect(saves()).toEqual([]);
  });

  it("til almashsa o'sha qadam yangi tilda qaytadi: avval hudud savoli (ruscha), keyin tavsif oynasi (inglizcha)", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    h.sent.length = 0;
    await handleUpdate(tap('lang:ru:need')); // savol ostidagi til tugmasi
    expect(by('sendMessage')).toHaveLength(1);
    expect(last().text).toBe('🙋 <b>Запрос адвокату</b> · Трудовое\n\nВ каком вы регионе? Нажмите кнопку — запрос сначала получат адвокаты этого региона.');
    expect(datas(last())).toEqual(ASK);
    expect(labels(last()).slice(0, 15)).toEqual([...RU, '⏭ Пропустить']);
    expect(draft()).toMatchObject({ area: 'mehnat', pick: true });
    expect(submits()).toEqual([]);

    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:10'));
    expect(saves()).toEqual([[101, 'Samarqand']]); // tugmadagi yozuv ruscha, saqlanadigan qiymat — ro'yxatdagi
    expect(by('editMessageText')[0].text).toBe('🙋 <b>Запрос адвокату</b> · Трудовое\n\n📍 Регион: <b>Самарканд</b> ✅');
    expect(last().text.startsWith('🙋 <b>Запрос адвокату</b> · Трудовое\n📍 Ваш регион: Самарканд\n\nОпишите проблему в 1–3 предложениях')).toBe(true);
    expect(datas(last())).toEqual(PROMPT_REGION);
    expect(rows(last())[1]).toEqual([{ text: '📍 Изменить регион', callback_data: 'lead:rg' }]);
    await handleUpdate(msg({ text: 'Мне два месяца не платят зарплату' }));
    expect(submits()).toEqual([lead({ region: 'Samarqand', lang: 'ru', text: 'Мне два месяца не платят зарплату' })]);
    expect(last().text).toContain('Запрос отправлен 3 адвокатам');

    // Keyingi so'rov: hudud eslab qolingan — oyna darhol. /til va uning (belgisiz) tugmasi: kutish davom etadi, oyna inglizcha — hudud bilan
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(msg({ text: '/til' }));
    await handleUpdate(tap('lang:en'));
    expect(last().text.startsWith('🙋 <b>Lawyer request</b> · Labour\n📍 Your region: Samarkand — the request goes to lawyers in this region first.\n\nDescribe your problem in 1–3 sentences')).toBe(true);
    expect(datas(last())).toEqual(PROMPT_REGION);
    expect(rows(last())[1]).toEqual([{ text: '📍 Change region', callback_data: 'lead:rg' }]);
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg', 42));
    expect(labels(by('editMessageReplyMarkup')[0])).toEqual([...EN, '⬅️ Back']);
    await handleUpdate(tap('lead:rg:4', 42));
    expect(by('editMessageText')[0].text).toContain('📍 Your region: Fergana —');
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()[1]).toEqual(lead({ region: "Farg'ona", lang: 'en' }));
    expect(last().text).toContain('Your request was sent to 3 lawyers');
  });

  it("o'tkazib yuborilgan savol til almashganda qaytmaydi; eski oynadagi til tugmasi oqimni boshidan boshlaydi", async () => {
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(tap('lead:rg:skip'));
    h.sent.length = 0;
    await handleUpdate(tap('lang:ru:need'));
    expect(datas(last())).toEqual(PROMPT);
    expect(last().text).not.toContain('📍');
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ lang: 'ru' })]);
    // Kutish tugagan: til tugmasi oynani qayta ochadi — hududi yo'q odamdan yana so'raladi, hech narsa o'zi yuborilmaydi
    h.sent.length = 0;
    await handleUpdate(tap('lang:en:need'));
    expect(last().text).toBe('🙋 <b>Lawyer request</b>\n\nWhich region are you in? Tap a button — your request goes to lawyers in that region first.');
    expect(labels(last()).slice(0, 15)).toEqual([...EN, '⏭ Skip']);
    expect(submits()).toHaveLength(1);
  });

  it("«Bekor qilish» va «Qayta urinish» avvalgidek; saqlangan hudud joyida qoladi", async () => {
    seed('Jizzax');
    await handleUpdate(tap('need:mehnat'));
    h.sent.length = 0;
    await handleUpdate(tap('lead:cancel'));
    expect(by('sendMessage').map((m) => m.text)).toEqual(["Bekor qilindi — so'rov advokatlarga yuborilmadi."]);
    expect([draft(), account()?.region]).toEqual([null, 'Jizzax']);
    await handleUpdate(msg({ text: QUESTION }));
    expect([submits(), h.chat.text]).toEqual([[], [QUESTION]]);

    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(flow.submitLead).mockRejectedValueOnce(new Error('db down'));
      await handleUpdate(tap('need:mehnat'));
      await handleUpdate(msg({ text: QUESTION }));
      expect(last().text).toContain("yuborib bo'lmadi");
      expect(rows(last())).toEqual([[{ text: '🔁 Qayta urinish', callback_data: 'need:mehnat' }]]);
      await handleUpdate(tap('need:mehnat')); // «Qayta urinish»: oyna hudud bilan qayta ochiladi
      expect(datas(last())).toEqual(PROMPT_REGION);
      await handleUpdate(msg({ text: QUESTION }));
      expect(submits()).toEqual([lead({ region: 'Jizzax' }), lead({ region: 'Jizzax' })]);
    } finally {
      err.mockRestore();
    }
  });

  it("ovoz tanilmasa kutish davom etadi: hudud va javobsiz turgan hudud savoli joyida qoladi", async () => {
    const FAIL = "Ovozli xabarni matnga aylantirib bo'lmadi. Muammoingizni yozib yuboring yoki pastdagi «Yozmasdan yuborish» tugmasini bosing.";
    // Hududi saqlangan fuqaro: xabar ostidagi tugmalar — hududli oynaniki; so'rov keyin ham shu hudud bilan ketadi
    seed('Sirdaryo');
    await handleUpdate(tap('need:mehnat'));
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ error: 'timeout' });
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
    expect([last().text, datas(last())]).toEqual([FAIL, PROMPT_REGION]);
    expect(draft()).toMatchObject({ area: 'mehnat', pick: false });
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Sirdaryo' })]);

    // Hudud savoli javobsiz turgan paytda: tugmalar — odatdagi oynaniki, savolga esa hali javob berish mumkin
    h.db = fakeDb();
    await handleUpdate(tap('need:mehnat'));
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ text: ' ' });
    await handleUpdate(msg({ voice: { file_id: 'V2', duration: 5 } }));
    expect([last().text, datas(last())]).toEqual([FAIL, PROMPT]);
    expect(draft()).toMatchObject({ area: 'mehnat', pick: true });
    await handleUpdate(tap('lead:rg:11'));
    expect([saves(), account()?.region, draft().pick]).toEqual([[[101, 'Sirdaryo']], 'Sirdaryo', false]);
  });

  it("kutishni eslab qolib bo'lmasa so'rov darhol ketadi: hudud o'qilgan bo'lsa — u bilan, baza ulanmagan bo'lsa — hududsiz; savol berilmaydi", async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      seed('Samarqand');
      const base = h.db;
      // Baza o'qiydi, lekin yozmaydi
      h.db = { ...base, doc: (path: string) => ({ ...base.doc(path), set: async () => Promise.reject(new Error('unavailable')) }) };
      await handleUpdate(msg({ text: '/start need_jinoyat' }));
      expect(submits()).toEqual([lead({ area: 'jinoyat', region: 'Samarqand', text: '' })]);
      expect(by('sendMessage').map((m) => m.text)).toEqual(["So'rovingiz 3 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — bot xabar beradi."]);
      h.db = null; // baza umuman ulanmagan
      h.sent.length = 0;
      await handleUpdate(msg({ text: '/start need_jinoyat' }));
      expect(submits()[1]).toEqual(lead({ area: 'jinoyat', text: '' }));
      expect(by('sendMessage')).toHaveLength(1);
    } finally {
      err.mockRestore();
    }
  });

  it("hisobni o'qib bo'lmasa hudud so'ralmaydi — odatdagi oyna keladi (eslab qolib bo'lmaydigan savol har safar qaytadan chiqaverardi)", async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // 1) Baza hozirgina javob bermagan (uzgich ochiq): o'qilmaydi
      h.healthy = false;
      await handleUpdate(tap('need:mehnat'));
      expect(by('sendMessage')).toHaveLength(1);
      expect(datas(last())).toEqual(PROMPT);
      expect(draft()).toMatchObject({ area: 'mehnat', pick: false });
      // 2) O'qish xato beradi: hududi saqlangan odamga ham oyna hududsiz keladi
      h.healthy = true;
      seed('Samarqand');
      const base = h.db;
      h.db = { ...base, doc: (path: string) => ({ ...base.doc(path), get: async () => Promise.reject(new Error('unavailable')) }) };
      h.sent.length = 0;
      await handleUpdate(tap('need:mehnat'));
      expect(by('sendMessage')).toHaveLength(1);
      expect(datas(last())).toEqual(PROMPT);
      expect(last().text).not.toContain('📍');
      expect([submits(), saves()]).toEqual([[], []]);
    } finally {
      err.mockRestore();
    }
  });

  it("uzgich ochiq paytda oddiy xabar oldida baza o'qilmaydi: matn Davoga boradi, kutilayotgan tavsif va hududi keyingi xabarga qoladi", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat'));
    const base = h.db;
    let reads = 0;
    h.db = { ...base, doc: (path: string) => ({ ...base.doc(path), get: () => (reads++, base.doc(path).get()) }) };
    h.healthy = false;
    await handleUpdate(msg({ text: QUESTION }));
    expect([reads, submits(), h.chat.text]).toEqual([0, [], [QUESTION]]);
    expect([draft()?.area, account()?.region]).toEqual(['mehnat', 'Samarqand']);
    h.healthy = true;
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Samarqand' })]);
    expect(reads).toBe(3); // til, kutilayotgan tavsif va AI xulosasi uchun bot suhbati (botChats): hudud uchun alohida o'qish yo'q
  });

  it("hisobni o'qish osilib qolsa oyna ushlanib qolmaydi: o'qish 1,5 soniyadan ortiq kutilmaydi, hudud so'ralmaydi", async () => {
    const base = h.db;
    h.db = { ...base, doc: (path: string) => ({ ...base.doc(path), get: () => new Promise<never>(() => {}) }) };
    vi.useFakeTimers();
    try {
      let done = false;
      void handleUpdate(tap('need:mehnat')).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(2900);
      expect(by('sendMessage')).toEqual([]);
      await vi.advanceTimersByTimeAsync(300); // til (1,5 s) + hisobdagi hudud (1,5 s)
      expect(done).toBe(true);
      expect(datas(last())).toEqual(PROMPT);
      expect(draft()).toMatchObject({ area: 'mehnat', pick: false });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("hudud tugmalari: eski xabar, takroriy bosish, yo'q hudud — so'rov ham, xato ham yo'q, qisqa javob bor", () => {
  it("ro'yxatda yo'q hudud raqami yoki buzilgan tugma: hech narsa o'zgarmaydi", async () => {
    await handleUpdate(tap('need:mehnat'));
    for (const bad of ['lead:rg:14', 'lead:rg:99', 'lead:rg:-1', 'lead:rg:07', 'lead:rg:1e1', 'lead:rg:', 'lead:rg:x']) {
      h.sent.length = 0;
      await handleUpdate(tap(bad));
      expect(h.sent.map((s) => [s.method, s.body.text, s.body.show_alert])).toEqual([['answerCallbackQuery', "Bunday hudud yo'q. Ro'yxatdagi tugmalardan birini bosing.", true]]);
    }
    expect([submits(), saves()]).toEqual([[], []]);
    expect(draft()).toMatchObject({ area: 'mehnat', pick: true }); // savol javobsiz turibdi: to'g'ri tugma hali ishlaydi
    await pickLang(101, 'ru');
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:14'));
    expect(by('answerCallbackQuery')[0].text).toBe('Такого региона нет. Нажмите одну из кнопок в списке.');
    await pickLang(101, 'en');
    await handleUpdate(tap('lead:rg:14'));
    expect(by('answerCallbackQuery')[1].text).toBe('There is no such region. Tap one of the buttons in the list.');
  });

  it("tavsif kutilmayotgan paytda bosilgan hudud tugmasi (eski xabar): javob odam tilida, tugmalar olinadi, hech narsa saqlanmaydi", async () => {
    for (const lang of ['uz', 'ru', 'en'] as const) {
      await pickLang(101, lang);
      for (const data of ['lead:rg:5', 'lead:rg:skip', 'lead:rg:back']) {
        h.sent.length = 0;
        await handleUpdate(tap(data));
        expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
        expect(by('answerCallbackQuery')[0]).toEqual({ callback_query_id: 'c1', text: GONE[lang], show_alert: true });
        expect(by('editMessageReplyMarkup')[0]).toEqual({ chat_id: 101, message_id: 7, reply_markup: { inline_keyboard: [] } });
      }
      // Eski tavsif oynasidagi «Hududni o'zgartirish»: javob bor, oynaning qolgan tugmalariga tegilmaydi («Yozmasdan yuborish» hali ishlaydi)
      h.sent.length = 0;
      await handleUpdate(tap('lead:rg'));
      expect(h.sent.map((s) => [s.method, s.body.text, s.body.show_alert])).toEqual([['answerCallbackQuery', GONE[lang], true]]);
    }
    expect([submits(), saves(), account()?.region]).toEqual([[], [], undefined]);
  });

  it("hududi saqlangan odamga eski oynadagi tugma «keyingi so'rovda tanlaysiz» demaydi: saqlangan hududini va uni o'zgartirish mumkinligini aytadi", async () => {
    const OLD = {
      uz: "Bu oyna eskirgan. Saqlangan hududingiz: Samarqand — keyingi so'rovda uni o'zgartirishingiz mumkin.",
      ru: 'Это окно устарело. Ваш сохранённый регион: Самарканд — его можно изменить при следующем запросе.',
      en: 'This prompt has expired. Your saved region: Samarkand — you can change it with your next request.',
    } as const;
    seed('Samarqand');
    for (const lang of ['uz', 'ru', 'en'] as const) {
      await pickLang(101, lang);
      for (const data of ['lead:rg:5', 'lead:rg:skip', 'lead:rg:back', 'lead:rg']) {
        h.sent.length = 0;
        await handleUpdate(tap(data));
        expect(by('answerCallbackQuery')).toEqual([{ callback_query_id: 'c1', text: OLD[lang], show_alert: true }]);
      }
    }
    expect([submits(), saves(), account()?.region]).toEqual([[], [], 'Samarqand']);
  });

  it("so'rov yozib yuborilgach yoki muddat o'tgach savoldagi tugma endi javob emas", async () => {
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(msg({ text: QUESTION })); // so'rov hududsiz ketdi; savol xabarida tugmalar qolgan
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:10'));
    expect(by('answerCallbackQuery')[0]).toMatchObject({ text: GONE.uz, show_alert: true });
    expect(by('sendMessage')).toEqual([]);
    // 10 daqiqadan eski kutish
    await handleUpdate(tap('need:mehnat'));
    account()!.leadDraft.at -= 11 * 60_000;
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:10'));
    expect(by('answerCallbackQuery')[0]).toMatchObject({ text: GONE.uz, show_alert: true });
    expect(by('sendMessage')).toEqual([]);
    expect([submits().length, saves(), account()?.region]).toEqual([1, [], undefined]);
  });

  it('takroriy bosish: ikkinchi tavsif oynasi ham, ikkinchi yozuv ham yo‘q', async () => {
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(tap('lead:rg:10'));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:10')); // ikki marta bosildi
    await handleUpdate(tap('lead:rg:3')); // javob berilgan savoldagi boshqa hudud
    await handleUpdate(tap('lead:rg:skip'));
    expect(by('answerCallbackQuery').map((a) => [a.text, a.show_alert])).toEqual(Array(3).fill(['Hudud tanlangan: Samarqand', false]));
    expect(by('editMessageReplyMarkup').map((e) => e.reply_markup)).toEqual(Array(3).fill({ inline_keyboard: [] }));
    expect(by('sendMessage')).toEqual([]);
    expect([saves(), account()?.region, draft().pick]).toEqual([[[101, 'Samarqand']], 'Samarqand', false]);
    await pickLang(101, 'ru');
    await handleUpdate(tap('lead:rg:10'));
    expect(by('answerCallbackQuery').at(-1)!.text).toBe('Регион уже выбран: Самарканд');
    await pickLang(101, 'en');
    await handleUpdate(tap('lead:rg:10'));
    expect(by('answerCallbackQuery').at(-1)!.text).toBe('Region already chosen: Samarkand');

    // «O'tkazib yuborish» ikki marta bosilsa ham bitta oyna
    h.db = fakeDb();
    resetRate();
    await pickLang(101, 'uz');
    await handleUpdate(tap('need:mehnat'));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:skip'));
    await handleUpdate(tap('lead:rg:skip'));
    await handleUpdate(tap('lead:rg:10'));
    expect(by('sendMessage')).toHaveLength(1);
    expect(by('answerCallbackQuery').slice(1).map((a) => [a.text, a.show_alert])).toEqual(Array(2).fill([GONE.uz, false]));
    expect([submits(), account()?.region]).toEqual([[], undefined]);
  });

  it("ro'yxatdagi tanlov faqat ro'yxat ochilgan xabardan qabul qilinadi", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(tap('lead:rg', 42));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:3', 41)); // boshqa (eski) xabardagi ro'yxat
    await handleUpdate(tap('lead:rg:back', 41));
    expect(by('answerCallbackQuery').map((a) => a.text)).toEqual(Array(2).fill('Hudud tanlangan: Samarqand'));
    expect(by('editMessageReplyMarkup').map((e) => [e.message_id, e.reply_markup])).toEqual(Array(2).fill([41, { inline_keyboard: [] }]));
    expect([saves(), account()?.region]).toEqual([[], 'Samarqand']);
    await handleUpdate(tap('lead:rg:3', 42)); // o'z joyidan — qabul qilinadi
    expect(account()?.region).toBe('Buxoro');
  });

  it("holatni o'qib bo'lmasa (baza javob bermayapti) tugma hech narsani o'zgartirmaydi — «birozdan keyin» deydi", async () => {
    await handleUpdate(tap('need:mehnat'));
    h.healthy = false;
    for (const data of ['lead:rg:10', 'lead:rg:skip', 'lead:rg', 'lead:rg:back']) {
      h.sent.length = 0;
      await handleUpdate(tap(data));
      expect(h.sent.map((s) => [s.method, s.body.text])).toEqual([['answerCallbackQuery', "Hozir bajarib bo'lmadi. Birozdan keyin qayta bosing."]]);
    }
    expect([submits(), saves()]).toEqual([[], []]);
    h.healthy = true;
    await handleUpdate(tap('lead:rg:10')); // baza tiklangach savol hali javob kutyapti
    expect(account()?.region).toBe('Samarqand');
  });
});

describe('hudud tugmalari: ikkinchi bosish, saqlanmagan yozuv, bir vaqtda ishlangan yangilanishlar', () => {
  const BUSY = { uz: "Hozir bajarib bo'lmadi. Birozdan keyin qayta bosing.", ru: 'Сейчас не получилось. Нажмите ещё раз чуть позже.', en: 'That did not work right now. Tap again a little later.' } as const;
  const answers = () => h.sent.map((s) => [s.method, s.body.text]);

  it("ro'yxatdan tanlangach telefonda ro'yxat hali turgan paytdagi bosish oynani buzmaydi: o'sha hudud, tuzatish yoki kechikkan «Orqaga»", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat'));
    await handleUpdate(tap('lead:rg', 42));
    await handleUpdate(tap('lead:rg:3', 42)); // Buxoro: oyna yangi hudud bilan tiklandi
    // O'sha hudud ikkinchi marta: qabul qilinadi, oyna tugmalari joyida qoladi
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:3', 42));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageText']);
    expect(by('answerCallbackQuery')[0]).toEqual({ callback_query_id: 'c1' });
    expect(datas(by('editMessageText')[0])).toEqual(PROMPT_REGION);
    // Tuzatish: boshqa hudud — oxirgi bosilgani qoladi, oyna shu hudud bilan
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:0', 42));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageText']);
    expect(by('editMessageText')[0]).toMatchObject({ chat_id: 101, message_id: 42 });
    expect(by('editMessageText')[0].text).toContain("📍 Hududingiz: Toshkent shahri — so'rov avval");
    expect(datas(by('editMessageText')[0])).toEqual(PROMPT_REGION);
    expect([account()?.region, saves().at(-1)]).toEqual(['Toshkent shahri', [101, 'Toshkent shahri']]);
    // Kechikkan «Orqaga»: oynaning o'z tugmalari qaytadi, o'chirib yuborilmaydi
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg:back', 42));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    expect(datas(by('editMessageReplyMarkup')[0])).toEqual(PROMPT_REGION);
    // Ekranda ko'ringan hudud — so'rov ketadigan hudud
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Toshkent shahri' })]);
  });

  it("ro'yxat bir vaqtda faqat bitta xabarda ochiq: ovoz tanilmaganda kelgan nusxada ochilsa, asl oynaga uning tugmalari qaytadi", async () => {
    seed('Samarqand');
    await handleUpdate(tap('need:mehnat')); // oyna — 42-xabar
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ error: 'timeout' });
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } })); // nusxa — 44-xabar, unda ham «Hududni o'zgartirish» bor
    expect(datas(last())).toEqual(PROMPT_REGION);
    await handleUpdate(tap('lead:rg', 42));
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg', 44));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup', 'editMessageReplyMarkup']);
    const [restored, list] = by('editMessageReplyMarkup');
    expect([restored.message_id, datas(restored)]).toEqual([42, PROMPT_REGION]);
    expect([list.message_id, datas(list)]).toEqual([44, [...REGIONS, 'lead:rg:back']]);
    await handleUpdate(tap('lead:rg:0', 44));
    expect([account()?.region, by('editMessageText').at(-1)!.message_id]).toEqual(['Toshkent shahri', 44]);
    // O'sha xabarda qayta ochilsa boshqa xabarga tegilmaydi
    h.sent.length = 0;
    await handleUpdate(tap('lead:rg', 44));
    expect(methods()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: 'Toshkent shahri' })]);
  });

  it("hudud saqlanmasa «saqlandi» deyilmaydi: «birozdan keyin», tugmalar joyida, so'rov ekrandagi hudud bilan ketadi; qayta bosilsa o'tadi", async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const base = h.db;
      // Baza o'qiydi, lekin hisobga yozmaydi
      const refuse = async () => Promise.reject(Object.assign(new Error('14 UNAVAILABLE: transient'), { code: 14 }));
      const broken = { ...base, doc: (path: string) => ({ ...base.doc(path), set: refuse }), runTransaction: refuse };
      // 1) Savoldagi hudud: na tanlov, na tavsif oynasi ko'rsatiladi — savol javob kutishda davom etadi
      await handleUpdate(tap('need:mehnat'));
      h.db = broken;
      h.sent.length = 0;
      await handleUpdate(tap('lead:rg:10'));
      expect(answers()).toEqual([['answerCallbackQuery', BUSY.uz]]);
      h.db = base;
      expect([account()?.region, draft().pick]).toEqual([undefined, true]);
      await handleUpdate(tap('lead:rg:10'));
      expect(by('editMessageText').map((e) => e.text)).toEqual([`${HEAD}\n\n📍 Hudud: <b>Samarqand</b> ✅`]);
      await handleUpdate(msg({ text: QUESTION }));
      expect(submits()).toEqual([lead({ region: 'Samarqand' })]);
      // 2) Ro'yxatdagi Buxoro saqlanmadi (ruscha): oyna matnida eski hudud qoladi — so'rov ham o'sha bilan ketadi
      await pickLang(101, 'ru');
      await handleUpdate(tap('need:mehnat'));
      await handleUpdate(tap('lead:rg', 42));
      h.db = broken;
      h.sent.length = 0;
      await handleUpdate(tap('lead:rg:3', 42));
      expect(answers()).toEqual([['answerCallbackQuery', BUSY.ru]]);
      h.db = base;
      await handleUpdate(msg({ text: QUESTION }));
      expect(submits()[1]).toEqual(lead({ region: 'Samarqand', lang: 'ru' }));
      // 3) Inglizcha: rad etilgan bosishdan keyin qayta bosish o'tadi va so'rov yangi hudud bilan ketadi
      await pickLang(101, 'en');
      await handleUpdate(tap('need:mehnat'));
      await handleUpdate(tap('lead:rg', 42));
      h.db = broken;
      h.sent.length = 0;
      await handleUpdate(tap('lead:rg:3', 42));
      expect(answers()).toEqual([['answerCallbackQuery', BUSY.en]]);
      h.db = base;
      await handleUpdate(tap('lead:rg:3', 42));
      expect(by('editMessageText').at(-1)!.text).toContain('📍 Your region: Bukhara —');
      await handleUpdate(msg({ text: QUESTION }));
      expect(submits()[2]).toEqual(lead({ region: 'Buxoro', lang: 'en' }));
    } finally {
      err.mockRestore();
    }
  });

  it("hisob yozuvi osilib qolsa tugma 3 soniyadan ortiq kutilmaydi: «birozdan keyin», hech narsa saqlangan deb ko'rsatilmaydi", async () => {
    await handleUpdate(tap('need:mehnat'));
    const base = h.db;
    h.db = { ...base, doc: (path: string) => ({ ...base.doc(path), set: () => new Promise<never>(() => {}) }), runTransaction: () => new Promise<never>(() => {}) };
    vi.useFakeTimers();
    try {
      let done = false;
      h.sent.length = 0;
      void handleUpdate(tap('lead:rg:10')).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(2900);
      expect([done, h.sent]).toEqual([false, []]);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      expect(answers()).toEqual([['answerCallbackQuery', BUSY.uz]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("bir vaqtda ishlangan ikki bosish: bitta tavsif oynasi; ikki xil hudud bo'lsa ham ekrandagi, saqlangani va so'rovdagisi bir xil", async () => {
    await handleUpdate(tap('need:mehnat'));
    h.sent.length = 0;
    await Promise.all([handleUpdate(tap('lead:rg:10')), handleUpdate(tap('lead:rg:10'))]);
    expect(by('sendMessage')).toHaveLength(1);
    expect(by('answerCallbackQuery').map((a) => a.text ?? '').sort()).toEqual(['', 'Hudud tanlangan: Samarqand']);
    expect(saves()).toEqual([[101, 'Samarqand']]);
    // Ikki xil hudud: bittasi qabul qilinadi, ikkinchisiga «tanlangan» deyiladi
    h.db = fakeDb();
    resetRate();
    await handleUpdate(tap('need:mehnat'));
    h.sent.length = 0;
    await Promise.all([handleUpdate(tap('lead:rg:10')), handleUpdate(tap('lead:rg:3'))]);
    const chosen = account()?.region as string;
    expect(['Samarqand', 'Buxoro']).toContain(chosen);
    expect(by('sendMessage')).toHaveLength(1);
    expect(by('editMessageText').map((e) => e.text)).toEqual([`${HEAD}\n\n📍 Hudud: <b>${chosen}</b> ✅`]);
    expect(last().text).toContain(`📍 Hududingiz: ${chosen}\n`);
    expect(by('answerCallbackQuery').map((a) => a.text ?? '').sort()).toEqual(['', `Hudud tanlangan: ${chosen}`]);
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([lead({ region: chosen })]);
  });

  it("hudud tugmasi va tavsif bir vaqtda ishlansa, ishlatilgan kutish qayta yoqilmaydi: keyingi oddiy xabar Davoga boradi", async () => {
    for (const data of ['lead:rg:skip', 'lead:rg:10']) {
      h.db = fakeDb();
      h.sent.length = 0;
      h.chat.text.length = 0;
      vi.mocked(flow.submitLead).mockClear();
      await handleUpdate(tap('need:mehnat'));
      // Tugma holatni o'qidi, lekin o'qish javobi tavsif ishlanib bo'lgach keladi (ikki yangilanish parallel ishlangandagidek)
      const base = h.db;
      let release!: () => void;
      const later = new Promise<void>((r) => (release = r));
      let reached!: () => void;
      const reading = new Promise<void>((r) => (reached = r));
      let first = true;
      const held = async <T>(read: () => Promise<T>): Promise<T> => {
        const hold = first;
        first = false;
        const out = await read();
        if (hold) {
          reached();
          await later;
        }
        return out;
      };
      h.db = {
        ...base,
        doc: (path: string) => ({ ...base.doc(path), get: () => held(() => base.doc(path).get()) }),
        runTransaction: (fn: (tx: any) => Promise<unknown>) => base.runTransaction((tx: any) => fn({ ...tx, get: (ref: { path: string }) => held(() => tx.get(ref)) })),
      };
      const tapped = onLeadCallback({ id: 'c1', data, message: { message_id: 7, chat: { id: 101 } } }, { tgId: 101, name: 'Nodira', username: 'nodira' }, 'uz');
      await reading;
      await handleUpdate(msg({ text: QUESTION }));
      expect(submits()).toEqual([lead()]);
      release();
      await tapped;
      expect(draft()).toBeNull();
      expect(by('sendMessage').filter((m) => m.text.includes(TELL_UZ))).toEqual([]); // tavsif oynasi ham qayta ochilmaydi
      await handleUpdate(msg({ text: 'Shartnoma qanday tuziladi?' }));
      expect([h.chat.text, submits()]).toEqual([['Shartnoma qanday tuziladi?'], [lead()]]);
    }
  });
});

describe("to'liq oqim: haqiqiy lead-flow va ma'lumot qatlami bilan", () => {
  it("so'rov bazaga tanlangan hudud bilan yoziladi va avval shu hududdagi advokatlarga boradi", async () => {
    const real = await vi.importActual<typeof import('../src/server/lead-flow')>('../src/server/lead-flow.js');
    vi.mocked(flow.submitLead).mockImplementation(real.submitLead);
    vi.mocked(leads.openLeadOf).mockImplementation((await vi.importActual<typeof import('../src/server/leads')>('../src/server/leads.js')).openLeadOf);
    // Toshkentdagi uch advokat hali so'rov olmagan (navbatda oldinda); Samarqanddagi ikkitasi yaqinda olgan — hudud navbatdan ustun
    const team: [number, string, number?][] = [[301, 'Toshkent shahri'], [302, 'Toshkent shahri'], [303, 'Toshkent shahri'], [304, 'Samarqand', Date.now() - 60_000], [305, 'Samarqand', Date.now() - 120_000]];
    for (const [id, region, lastLeadAt] of team) h.db.docs.set(`lawyers/${id}`, { tgId: id, name: `Advokat ${'ABCDE'[id - 301]}lisher`, username: `adv_${id}`, area: 'mehnat', region, status: 'approved', createdAt: 1, ...(lastLeadAt ? { lastLeadAt } : {}) });

    await handleUpdate(msg({ text: '/start need_mehnat' }));
    await handleUpdate(tap('lead:rg:10'));
    h.sent.length = 0;
    await handleUpdate(msg({ text: QUESTION }));
    const stored = [...h.db.docs].filter(([path]: [string]) => path.startsWith('leads/')).map(([, d]: [string, Record<string, any>]) => d);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ tgId: 101, area: 'mehnat', region: 'Samarqand', text: QUESTION, status: 'open' });
    expect(stored[0].sentTo.slice(0, 2)).toEqual([305, 304]); // shu hududdagilar oldinda (ular ichida — uzoqroq kutgani)
    expect([301, 302, 303]).toContain(stored[0].sentTo[2]);
    // Advokat taklifda hududni ko'radi; fuqaroga — odatdagi javob
    const offer = by('sendMessage').find((m) => m.chat_id === 305)!;
    expect(offer.text).toContain('Hudud: Samarqand');
    expect(by('sendMessage').filter((m) => m.chat_id === 101).map((m) => m.text)).toEqual(["So'rovingiz 3 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — bot xabar beradi."]);
  });
});
