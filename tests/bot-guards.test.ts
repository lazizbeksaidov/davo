import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Botning himoya qatlami: bir odamdan juda ko'p xabar, webhook vaqti tugashi yoki xatosi, chek fayli va uning adminlarga yetishi,
// to'lov yo'lining tillari. Telegram, baza va suhbat moduli — xotiradagi soxta nusxalar.
const h = vi.hoisted(() => ({
  sent: [] as { method: string; body: Record<string, any> }[],
  /** Shu usullar xato tashlaydi (Telegram sekin) */
  throws: new Set<string>(),
  /** Shu usullar faqat bir marta xato tashlaydi */
  throwOnce: new Set<string>(),
  /** Shu usullar ok:false qaytaradi (bot bloklangan) */
  refuses: new Set<string>(),
  files: new Map<string, Uint8Array>(),
  accounts: new Map<number, Record<string, any>>(),
  payments: new Map<string, Record<string, any>>(),
  admins: [900] as number[],
  chatText: [] as string[],
  /** chatText shu funksiyani bajaradi (osilib qolish yoki xato uchun) */
  onText: null as null | ((run: { answered?: boolean }) => Promise<void>),
}));

vi.mock('../src/server/telegram.js', () => ({
  APP_URL: 'https://example.test',
  BOT_USERNAME: 'mydavo_bot',
  MINI_APP_URL: 'https://example.test/?v=test',
  BUILD_TAG: 'test',
  telegramEnabled: () => true,
  webhookSecret: () => 'secret',
  safeEq: (a: string, b: string) => a === b,
  tg: vi.fn(async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    if (h.throws.has(method) || h.throwOnce.delete(method)) throw new Error('timeout');
    return h.refuses.has(method) ? { ok: false, description: 'Forbidden' } : { ok: true };
  }),
  tgDownload: vi.fn(async (fileId: string) => h.files.get(fileId) ?? null),
}));
vi.mock('../src/server/store.js', () => ({
  recordEvent: vi.fn(async () => {}),
  countAccounts: vi.fn(async () => 0),
  setAccountRole: vi.fn(async () => {}),
  markLawyerLead: vi.fn(async () => {}),
  upsertAccount: vi.fn(async () => ({ isNew: false, stored: true })),
  incrementWindow: vi.fn(async () => 1),
  getDb: vi.fn(async () => null),
  dbHealthy: () => true,
  toshkentDay: () => '2026-12-19',
}));
vi.mock('../src/server/bot-chat.js', () => ({
  BOT_LIMITS: { free: { text: 5, voice: 3 }, pro: { text: 150, voice: 30 } },
  chatText: vi.fn(async (_c: number, _u: number, text: string, run: { answered?: boolean }) => {
    h.chatText.push(text);
    if (h.onText) await h.onText(run);
  }),
  chatVoice: vi.fn(async () => {}),
  resetChat: vi.fn(async () => {}),
}));
vi.mock('../src/server/referral.js', async (orig) => ({ ...(await orig<typeof import('../src/server/referral')>()), addReferral: vi.fn(async () => null), markStarted: vi.fn(async () => {}) }));
vi.mock('../src/server/bot-docs.js', () => ({ chatDocument: vi.fn(async () => {}) }));
vi.mock('../src/server/bot-leads.js', () => ({
  askLead: vi.fn(async () => {}),
  dropLeadDraft: vi.fn(async () => {}),
  onLeadCallback: vi.fn(async () => false),
  onLeadText: vi.fn(async () => false),
  onLeadVoice: vi.fn(async () => false),
  reaskLead: vi.fn(async () => false),
}));
vi.mock('../src/server/bot-lawyers.js', () => ({
  askLawyerArea: vi.fn(async () => {}),
  beginLawyer: vi.fn(async () => {}),
  onLawyerCallback: vi.fn(async () => false),
  // Reyestr tekshiruvi: bu sinovlarda hech kim advokat oqimida emas — kontakt ham, ism ham kutilmaydi
  onLawyerContact: vi.fn(async () => false),
  onLawyerText: vi.fn(async () => false),
  showCabinet: vi.fn(async () => {}),
  showLawyerCard: vi.fn(async () => {}),
  showLawyers: vi.fn(async () => {}),
}));
vi.mock('../src/server/admin-stats.js', () => ({ adminReport: vi.fn(), statsText: vi.fn() }));
vi.mock('../src/server/billing.js', async (orig) => {
  const real = await orig<typeof import('../src/server/billing')>();
  let n = 0;
  return {
    ...real,
    adminIds: async () => h.admins,
    getAccount: async (id: number) => h.accounts.get(id),
    keepPendingFile: async (id: number, f: any) => {
      const acc = h.accounts.get(id) ?? {};
      h.accounts.set(id, { ...acc, pendingFile: f, pendingFiles: real.withFile(acc.pendingFiles, f) });
    },
    takePendingFile: async (id: number, uid?: string) => {
      const c = real.claimFile(h.accounts.get(id) as never, uid);
      if (c.patch) h.accounts.set(id, { ...h.accounts.get(id), ...c.patch });
      return c.file;
    },
    openPayment: async () => null,
    setAwaiting: async (id: number, on: boolean) => void h.accounts.set(id, { ...h.accounts.get(id), awaitingReceipt: on ? Date.now() : null }),
    createPayment: async (p: any) => {
      const payment = { id: String(++n).padStart(12, '0'), tgId: p.tgId, name: p.name, username: p.username, amount: p.amount, status: 'pending', fileId: p.fileId, isPhoto: p.isPhoto, createdAt: Date.now() };
      h.payments.set(payment.id, payment);
      return { ok: true, payment };
    },
    decidePayment: async (id: string, approve: boolean) => {
      const p = h.payments.get(id);
      if (!p) return null;
      if (p.status !== 'pending') return { payment: p, changed: false };
      p.status = approve ? 'approved' : 'rejected';
      const proUntil = Date.UTC(2027, 0, 18);
      if (approve) h.accounts.set(p.tgId, { ...h.accounts.get(p.tgId), plan: 'pro', proUntil });
      return { payment: p, changed: true, proUntil };
    },
  };
});

const { handleUpdate, resetRate } = await import('../src/server/bot');
const store = await import('../src/server/store.js');
const referral = await import('../src/server/referral.js');
const { POST } = await import('../api/telegram');
const { pickLang, resetBotLang } = await import('../src/server/bot-lang');
const { subscriptionText, accountText } = await import('../src/server/bot-pay');

type U = { id: number; first_name: string; username?: string };
const user: U = { id: 101, first_name: 'Nodira', username: 'nodira' };
const admin: U = { id: 900, first_name: 'Admin', username: 'admin' };
let updateId = 1;
const msg = (extra: Record<string, any>, from: U = user) => ({ update_id: updateId++, message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, ...extra } });
const cb = (data: string, from: U = user) => ({ update_id: updateId++, callback_query: { id: `c${updateId}`, from, data, message: { message_id: 7, chat: { id: from.id, type: 'private' } } } });
const texts = (chatId?: number) => h.sent.filter((s) => s.method === 'sendMessage' && (chatId === undefined || s.body.chat_id === chatId)).map((s) => String(s.body.text));
const webhook = (body: unknown) => POST(new Request('https://example.test/api/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'secret' }, body: JSON.stringify(body) }));

const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3);
const EXE = new TextEncoder().encode('MZ\x90\x00 dastur');

beforeEach(() => {
  resetRate();
  resetBotLang();
  h.sent.length = 0;
  h.throws.clear();
  h.throwOnce.clear();
  h.refuses.clear();
  h.files.clear();
  h.accounts.clear();
  h.payments.clear();
  h.admins = [900];
  h.chatText.length = 0;
  h.onText = null;
  process.env.PAY_CARD = '0000 1111 2222 3333';
  process.env.PAY_OWNER = 'Test Egasi';
});
afterEach(() => vi.useRealTimers());

describe('bir odamdan juda ko‘p xabar (xotiradagi tezlik chegarasi)', () => {
  it('daqiqasiga 20 tadan ortig‘i ishlanmaydi; odamga bir marta aytiladi; boshqa odam va keyingi daqiqa ta’sirlanmaydi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 0; i < 25; i++) await handleUpdate(msg({ text: `savol ${i}` }));
    expect(h.chatText).toHaveLength(20);
    expect(texts(101)).toEqual(["Juda ko'p xabar yubordingiz. Bir daqiqadan keyin davom eting."]);
    // Bir zalda (bitta Wi-Fi) o'tirgan boshqa odam to'xtatilmaydi: hisob Telegram ID bo'yicha, IP bo'yicha emas
    await handleUpdate(msg({ text: 'boshqa odam' }, { id: 202, first_name: 'Ali' }));
    expect(h.chatText.at(-1)).toBe('boshqa odam');
    vi.setSystemTime(Date.now() + 61_000);
    await handleUpdate(msg({ text: 'bir daqiqadan keyin' }));
    expect(h.chatText.at(-1)).toBe('bir daqiqadan keyin');
  });

  it('chegaradan oshgan tugma bosilishi javobsiz qolmaydi (aylanib turmaydi), xabar odam tilida', async () => {
    await pickLang(101, 'ru');
    for (let i = 0; i < 20; i++) await handleUpdate(cb('me'));
    h.sent.length = 0;
    await handleUpdate(cb('me'));
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ method: 'answerCallbackQuery', body: { text: 'Слишком много сообщений подряд. Продолжите через минуту.' } });
  });

  it('adminga chegara yo‘q (to‘lovlarni ketma-ket ko‘rib chiqadi)', async () => {
    for (let i = 0; i < 25; i++) await handleUpdate(msg({ text: `a${i}` }, admin));
    expect(h.chatText).toHaveLength(25);
  });
});

describe('/start: hisob yozilmagan bo‘lsa taklif yo‘qolmaydi', () => {
  it('baza yozmadi (stored: false) — taklif sanalmaydi va «boshlagan» belgisi qo‘yilmaydi (keyingi /start qayta urinadi)', async () => {
    vi.mocked(store.upsertAccount).mockResolvedValueOnce({ isNew: false, stored: false });
    await handleUpdate(msg({ text: '/start ref_12345' }, { id: 4242, first_name: 'Yangi' }));
    expect(referral.addReferral).not.toHaveBeenCalled();
    expect(referral.markStarted).not.toHaveBeenCalled();
    expect(texts(4242).length).toBeGreaterThan(0); // salomlashuv baribir yuboriladi
    await handleUpdate(msg({ text: '/start ref_12345' }, { id: 4242, first_name: 'Yangi' }));
    expect(referral.addReferral).toHaveBeenCalledWith(12345, 4242);
    expect(referral.markStarted).toHaveBeenCalled();
  });
});

describe('webhook: xato yoki vaqt tugashi odamni javobsiz qoldirmaydi', () => {
  it('xato bo‘lsa — odam tilida bitta qisqa xabar, javob baribir 200', async () => {
    await pickLang(101, 'ru');
    h.onText = async () => {
      throw new Error('baza javob bermadi');
    };
    const res = await webhook(msg({ text: 'вопрос' }));
    expect(res.status).toBe(200);
    expect(texts(101)).toEqual(['Сейчас не получилось ответить. Отправьте ещё раз через минуту.']);
  });

  it('50 soniyada tugamasa — o‘zbekcha (tanlanmagan til) bitta xabar, 200', async () => {
    vi.useFakeTimers();
    h.onText = () => new Promise(() => {}); // osilib qolgan xizmat
    const pending = webhook(msg({ text: 'savol' }));
    await vi.advanceTimersByTimeAsync(49_000);
    expect(texts(101)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_500);
    expect((await pending).status).toBe(200);
    expect(texts(101)).toEqual(['Hozir javob bera olmadim. Bir daqiqadan keyin qayta yuboring.']);
  });

  it('javob allaqachon yetgan bo‘lsa, keyingi xato ikkinchi xabar chiqarmaydi; tugma bosilishi ham javob oladi', async () => {
    h.onText = async (run) => {
      run.answered = true;
      throw new Error("qo'shimcha qism yuborilmadi");
    };
    expect((await webhook(msg({ text: 'savol' }))).status).toBe(200);
    expect(texts(101)).toEqual([]);
    // Tugma: xato bo'lsa ham aylanib qolmaydi va odam qisqa xabar oladi
    h.throws.add('editMessageText');
    await webhook(cb('role:citizen'));
    expect(h.sent.filter((s) => s.method === 'answerCallbackQuery').length).toBeGreaterThanOrEqual(1);
    expect(texts(101)).toEqual(['Hozir javob bera olmadim. Bir daqiqadan keyin qayta yuboring.']);
  });

  it('JSON buzilgan yoki maxfiy sarlavha noto‘g‘ri bo‘lsa — xabar yuborilmaydi', async () => {
    const bad = await POST(new Request('https://example.test/api/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'secret' }, body: '{' }));
    expect(bad.status).toBe(200);
    const denied = await POST(new Request('https://example.test/api/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'x' }, body: '{}' }));
    expect(denied.status).toBe(401);
    expect(h.sent).toEqual([]);
  });
});

describe('to‘lov cheki', () => {
  const sendReceipt = async (fileId: string, bytes: Uint8Array | null, doc = false) => {
    if (bytes) h.files.set(fileId, bytes);
    await handleUpdate(cb('sub'));
    await handleUpdate(msg(doc ? { document: { file_id: fileId, file_unique_id: `u-${fileId}`, mime_type: 'application/pdf' } } : { photo: [{ file_id: fileId, file_unique_id: `u-${fileId}` }] }));
    h.sent.length = 0;
    await handleUpdate(cb('file:pay'));
  };
  const toAdmins = () => h.sent.filter((s) => s.method === 'sendPhoto' || s.method === 'sendDocument');

  it('PDF deb aytilgan dastur (MZ) adminlarga yuborilmaydi va to‘lov yozilmaydi', async () => {
    await sendReceipt('EXE1', EXE, true);
    expect(toAdmins()).toEqual([]);
    expect(h.payments.size).toBe(0);
    expect(texts(101).at(-1)).toContain("Chekni o'qib bo'lmadi");
  });

  it('yuklab bo‘lmagan fayl ham adminlarga yuborilmaydi', async () => {
    await sendReceipt('BIG', null);
    expect(toAdmins()).toEqual([]);
    expect(h.payments.size).toBe(0);
  });

  it('iPhone cheki fayl sifatida (HEIC) — rad etilmaydi; boshqa ftyp (video) — rad etiladi', async () => {
    const { receiptKind } = await import('../src/server/bot-pay');
    const box = (brand: string) => Uint8Array.from([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`), 0, 0, 0, 0]);
    expect(receiptKind(box('heic'))).toBe('image/heic');
    expect(receiptKind(box('mif1'))).toBe('image/heic');
    expect(receiptKind(box('isom'))).toBeNull(); // MP4 video
    expect(receiptKind(JPEG)).toBe('image/jpeg');
    expect(receiptKind(EXE)).toBeNull();
  });

  it('haqiqiy rasm — adminga boradi, foydalanuvchi «qabul qilindi» oladi', async () => {
    await sendReceipt('OK1', JPEG);
    expect(toAdmins().map((s) => s.body.chat_id)).toEqual([900]);
    expect(texts(101).at(-1)).toContain('Chek qabul qilindi');
  });

  it('hech bir adminga yetmasa (xato yoki ok:false) — foydalanuvchiga «saqlandi, keyinroq tekshiriladi»', async () => {
    h.admins = [900, 901];
    h.throws.add('sendPhoto');
    await sendReceipt('T1', JPEG);
    expect(toAdmins()).toHaveLength(2); // birinchisi xato bersa ham ikkinchisiga urinildi
    expect(texts(101).at(-1)).toContain('Chek saqlandi');
    expect(h.payments.size).toBe(1);

    h.throws.clear();
    h.refuses.add('sendPhoto');
    await sendReceipt('T2', JPEG);
    expect(texts(101).at(-1)).toContain('Chek saqlandi');
  });

  it('bitta adminga yetsa yetarli — «qabul qilindi»', async () => {
    h.admins = [900, 901];
    h.throwOnce.add('sendPhoto'); // birinchi admin — xato, ikkinchisi — yetdi
    await sendReceipt('P1', JPEG);
    expect(toAdmins().map((s) => s.body.chat_id)).toEqual([900, 901]);
    expect(texts(101).at(-1)).toContain('Chek qabul qilindi');
  });

  it('tasdiqlansa, admin xabarini yangilash xato bersa ham to‘lovchiga aytiladi (uning tilida)', async () => {
    await pickLang(101, 'en');
    await sendReceipt('A1', JPEG);
    const id = [...h.payments.keys()][0];
    h.sent.length = 0;
    h.throws.add('editMessageCaption');
    await handleUpdate(cb(`pay:ok:${id}`, admin));
    expect(h.accounts.get(101)?.plan).toBe('pro');
    expect(texts(101)).toHaveLength(1);
    expect(texts(101)[0]).toContain('Your payment is confirmed');
    expect(h.sent.find((s) => s.method === 'answerCallbackQuery')?.body.text).toBe('Tasdiqlandi');
  });

  it('to‘lovchiga xabar yetmasa admin buni ko‘radi', async () => {
    await sendReceipt('A2', JPEG);
    const id = [...h.payments.keys()][0];
    h.sent.length = 0;
    h.refuses.add('sendMessage');
    await handleUpdate(cb(`pay:no:${id}`, admin));
    expect(h.sent.find((s) => s.method === 'answerCallbackQuery')?.body).toMatchObject({ text: 'Rad etildi — foydalanuvchiga xabar yetmadi', show_alert: true });
  });
});

describe('to‘lov yo‘li odam tanlagan tilda', () => {
  it('obuna taklifi, karta va chek javoblari rus tilida', async () => {
    await pickLang(101, 'ru');
    h.files.set('R1', JPEG);
    await handleUpdate(cb('sub'));
    expect(texts(101).at(-1)).toContain('Подписка Davo');
    // Narx rus tilida «сум» (ilovadagidek), «so'm» emas
    expect(texts(101).at(-1)).toContain('Подписка Davo — 29 000 сум / 30 дней');
    expect(texts(101).at(-1)).not.toContain("so'm");
    expect(texts(101).at(-1)).toContain('0000 1111 2222 3333');
    await handleUpdate(msg({ photo: [{ file_id: 'R1', file_unique_id: 'uR1' }] }));
    expect(texts(101).at(-1)).toBe('Что это?');
    await handleUpdate(cb('file:pay'));
    expect(texts(101).at(-1)).toContain('Чек принят');
    // Admin xabari o'zbekcha qoladi
    expect(h.sent.find((s) => s.method === 'sendPhoto')?.body.caption).toContain("Obuna to'lovi");
  });

  it('hisob matni va /hisob ingliz tilida; o‘zbekcha matnlar avvalgidek', async () => {
    await pickLang(101, 'en');
    await handleUpdate(msg({ text: '/hisob' }));
    expect(texts(101).at(-1)).toContain('Your account');
    expect(accountText(undefined, Date.now(), 'uz')).toContain('Hisobingiz');
    expect(subscriptionText('1', '', 29_000, false, true, 'uz')).toContain('Davo obunasi');
    expect(subscriptionText('1', '', 29_000, false, true, 'en')).toContain('Davo subscription');
    expect(subscriptionText('1', '', 29_000, false, true, 'en')).toContain('Transfer 29 000 UZS to this card');
    expect(subscriptionText('1', '', 14_500, true, false, 'ru')).toContain('(обычная цена 29 000 сум)');
    expect(subscriptionText('1', '', 29_000, false, true, 'uz')).toContain("29 000 so'm");
    // Taklif oynasi ham odam tilida
    await handleUpdate(msg({ text: '/taklif' }));
    expect(texts(101).at(-1)).toContain('costs you 14 500 UZS (normally 29 000 UZS)');
  });
});
