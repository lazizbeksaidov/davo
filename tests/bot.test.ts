import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

// Telegram va baza o'rniga xotiradagi soxta nusxalar: bot mantiqi haqiqiy xizmatlarsiz tekshiriladi
const sent: { method: string; body: Record<string, any> }[] = [];
const db = {
  accounts: new Map<number, Record<string, any>>(),
  payments: new Map<string, Record<string, any>>(),
  receipts: new Set<string>(),
  admins: [900] as number[],
};

vi.mock('../src/server/telegram.js', () => ({
  APP_URL: 'https://example.test',
  BOT_USERNAME: 'mydavo_bot',
  MINI_APP_URL: 'https://example.test/?v=test',
  BUILD_TAG: 'test',
  tg: vi.fn(async (method: string, body: Record<string, any>) => {
    sent.push({ method, body });
    return { ok: true };
  }),
  tgDownload: vi.fn(async (fileId: string) => new TextEncoder().encode('bytes-of-' + fileId)),
}));
const chat = { text: [] as string[], voice: [] as string[], docs: [] as string[], reset: 0 };
// Taklif tizimi: bazasiz, xotirada (qoidalar haqiqiy moduldagidek: o'zini emas, bir odam bir marta, faqat birinchi /start)
vi.mock('../src/server/referral.js', async (orig) => {
  const real = await orig<typeof import('../src/server/referral')>();
  const invited = new Set<number>();
  return {
    ...real,
    addReferral: async (inviter: number, invitee: number) => {
      const acc = db.accounts.get(inviter);
      if (inviter === invitee || !acc || invited.has(invitee) || db.accounts.get(invitee)?.refChecked) return null;
      invited.add(invitee);
      const count = (acc.refCount || 0) + 1;
      db.accounts.set(inviter, { ...acc, refCount: count });
      db.accounts.set(invitee, { ...db.accounts.get(invitee), refChecked: true, invitedBy: inviter });
      return { count, reached: count === real.REF_NEEDED, lang: acc.lang };
    },
    markStarted: async (id: number, lang: string, checked = true) => void db.accounts.set(id, { ...db.accounts.get(id), ...(checked ? { refChecked: true } : {}), lang }),
  };
});
// Advokatlar: bazasiz, xotirada. Qoidalar haqiqiy moduldagidek (ular tests/server-logic.test.ts da haqiqiy kod bilan tekshiriladi).
const lawyers = new Map<number, Record<string, any>>();
vi.mock('../src/server/lawyers.js', () => ({
  lawyerStatus: async (tgId: number) => lawyers.get(tgId)?.status,
  startLawyer: async (tgId: number, name: string, username: string, area: string) => {
    const cur = lawyers.get(tgId);
    if (cur?.status === 'approved' || cur?.status === 'pending') return cur.status;
    if (cur?.status === 'rejected' && !cur.canReapply) return 'wait';
    lawyers.set(tgId, { ...cur, tgId, name, username, area, status: 'draft' }); // avvalgi qaror belgisi (decided) va sovg'a saqlanadi
    return 'ok';
  },
  // Birinchi marta topshirgan advokat darhol ro'yxatda; admin avval qaror chiqargan bo'lsa — ariza tekshiruvga boradi
  joinLawyer: async (tgId: number, i: number) => {
    const l = lawyers.get(tgId);
    if (!l) return null;
    if (l.status !== 'draft') return { doc: l, notify: false, auto: false, gifted: false };
    const auto = !l.decided;
    Object.assign(l, { region: `R${i}`, status: auto ? 'approved' : 'pending', submittedAt: 1_800_000_000_000 + i });
    const gifted = auto && !l.gift;
    if (gifted) l.gift = true;
    return { doc: l, notify: true, auto, gifted };
  },
  submitLawyer: async (tgId: number, i: number) => {
    const l = lawyers.get(tgId);
    if (!l) return null;
    if (l.status !== 'draft') return { doc: l, notify: false };
    Object.assign(l, { region: `R${i}`, status: 'pending', submittedAt: 1_800_000_000_000 + i });
    return { doc: l, notify: true };
  },
  getLawyer: async (tgId: number) => lawyers.get(tgId),
  adminLawyers: async () => [...lawyers.values()].filter((l) => l.status === 'pending' || l.status === 'approved'),
  decideLawyer: async (tgId: number, action: 'ok' | 'no' | 'off' | 're', stamp?: number) => {
    const l = lawyers.get(tgId);
    if (!l) return null;
    if (l.submittedAt !== undefined && l.submittedAt !== stamp) return { doc: l, changed: false, gifted: false, stale: true };
    const allowed = action === 'off' ? l.status === 'approved' : action === 're' ? l.status === 'rejected' : l.status === 'pending';
    if (!allowed) return { doc: l, changed: false, gifted: false };
    const approve = action === 'ok' || action === 're';
    l.status = approve ? 'approved' : 'rejected';
    l.decided = true;
    const gifted = approve && !l.gift;
    if (gifted) l.gift = true;
    return { doc: l, changed: true, gifted };
  },
}));
// Fuqaro so'rovlari oqimi (advokat tanlash, xabar tarqatish, kontakt almashish) — alohida modul; bu yerda bot uni qanday chaqirishi tekshiriladi.
// Tugma formati shartnomadagidek (src/server/lead-flow.ts).
vi.mock('../src/server/lead-flow.js', () => ({
  LEAD_CB: { take: (id: string) => `ld:t:${id}`, more: (id: string) => `ld:m:${id}` },
  LEAD_CB_RE: /^ld:(t|m):([a-z0-9]{10})$/,
  CABINET_URL: 'https://example.test/?v=test&open=cabinet',
  submitLead: vi.fn(),
  acceptLead: vi.fn(),
  resendLead: vi.fn(),
}));
// Kutilayotgan tavsif (accounts/<id>.leadDraft) shu soxta bazaga yoziladi; odatda baza ulanmagan (getDb → null)
const fdb = fakeDb();
// Statistika: hisobot matni tests/admin.test.ts da haqiqiy modul bilan tekshiriladi; bu yerda faqat kim ko'ra olishi
const statsCalls = { n: 0, fail: false };
vi.mock('../src/server/admin-stats.js', () => ({
  adminReport: vi.fn(async () => {
    statsCalls.n++;
    if (statsCalls.fail) throw new Error('db down');
    return { n: statsCalls.n };
  }),
  statsText: (r: { n: number }) => `📊 <b>Davo statistikasi</b> #${r.n}`,
}));
vi.mock('../src/server/bot-docs.js', () => ({ chatDocument: vi.fn(async (_c: number, _u: number, fileId: string) => void chat.docs.push(fileId)) }));
vi.mock('../src/server/bot-chat.js', () => ({
  BOT_LIMITS: { free: { text: 5, voice: 3 }, pro: { text: 150, voice: 30 } },
  chatText: vi.fn(async (_c: number, _u: number, t: string) => void chat.text.push(t)),
  chatVoice: vi.fn(async (_c: number, _u: number, v: { file_id: string }) => void chat.voice.push(v.file_id)),
  resetChat: vi.fn(async () => void chat.reset++),
}));
vi.mock('../src/server/store.js', () => ({ recordEvent: vi.fn(async () => {}), countAccounts: vi.fn(async () => 0), markLawyerLead: vi.fn(async (id: number) => void db.accounts.set(id, { ...db.accounts.get(id), lawyerLead: true })), setAccountRole: vi.fn(async (id: number, role: string) => void db.accounts.set(id, { ...db.accounts.get(id), role })), upsertAccount: vi.fn(async () => ({ isNew: true })), incrementWindow: vi.fn(async () => 1), getDb: vi.fn(async () => null), toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10) }));
vi.mock('../src/server/billing.js', async (orig) => {
  const real = await orig<typeof import('../src/server/billing')>();
  let n = 0;
  return {
    ...real,
    adminIds: async () => db.admins,
    getAccount: async (id: number) => db.accounts.get(id),
    setPendingFile: async (id: number, f: unknown) => void db.accounts.set(id, { ...db.accounts.get(id), pendingFile: f }),
    setAwaiting: async (id: number, on: boolean) => void db.accounts.set(id, { ...db.accounts.get(id), awaitingReceipt: on ? Date.now() : null }),
    claimAdmin: async (code: string, id: number) => (code === 'a'.repeat(24) ? (db.admins.push(id), true) : false),
    createPayment: async (p: any) => {
      if (p.keys.some((k: string) => db.receipts.has(k))) return { ok: false, reason: 'duplicate' };
      p.keys.forEach((k: string) => db.receipts.add(k));
      const payment = { id: String(++n).padStart(12, '0'), tgId: p.tgId, name: p.name, username: p.username, amount: p.amount ?? real.SUB_PRICE, discount: p.discount || undefined, status: 'pending', fileId: p.fileId, isPhoto: p.isPhoto, createdAt: Date.now() };
      db.payments.set(payment.id, payment);
      return { ok: true, payment };
    },
    decidePayment: async (id: string, approve: boolean, adminId: number) => {
      const p = db.payments.get(id);
      if (!p) return null;
      if (p.status !== 'pending') return { payment: p, changed: false };
      Object.assign(p, { status: approve ? 'approved' : 'rejected', decidedBy: adminId });
      if (!approve) return { payment: p, changed: true };
      const proUntil = real.extendUntil(db.accounts.get(p.tgId)?.proUntil, Date.now());
      db.accounts.set(p.tgId, { ...db.accounts.get(p.tgId), plan: 'pro', proUntil });
      return { payment: p, changed: true, proUntil };
    },
    pendingPayments: async () => [...db.payments.values()].filter((p) => p.status === 'pending'),
    billingSummary: async () => ({ pending: 1, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 2, recent: [] }),
  };
});

const { handleUpdate, parseDecision, subscriptionText, accountText } = await import('../src/server/bot');
const { resetBotLang, pickLang } = await import('../src/server/bot-lang');
const store = await import('../src/server/store.js');
const flow = await import('../src/server/lead-flow.js');
const { extendUntil, isPro, awaiting, contentKey, fileKey } = await import('../src/server/billing');

type U = { id: number; first_name: string; username?: string };
const user: U = { id: 101, first_name: 'Nodira', username: 'nodira' };
const msg = (extra: Record<string, any>, from: U = user) => ({ message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, ...extra } });
const cb = (data: string, from: U = user) => ({ callback_query: { id: 'c1', from, data, message: { message_id: 7, chat: { id: from.id, type: 'private' } } } });
const lastText = () => [...sent].reverse().find((s) => s.method === 'sendMessage')?.body.text as string;

beforeEach(() => {
  resetBotLang();
  sent.length = 0;
  chat.text.length = 0;
  chat.voice.length = 0;
  chat.docs.length = 0;
  chat.reset = 0;
  db.accounts.clear();
  db.payments.clear();
  db.receipts.clear();
  db.admins = [900];
  statsCalls.n = 0;
  statsCalls.fail = false;
  lawyers.clear();
  fdb.docs.clear();
  vi.mocked(store.getDb).mockResolvedValue(null);
  vi.mocked(store.recordEvent).mockClear();
  vi.mocked(flow.submitLead).mockReset().mockResolvedValue({ lead: {} as never, sent: 3, fresh: true });
  vi.mocked(flow.acceptLead).mockReset().mockResolvedValue({ result: 'ok' });
  vi.mocked(flow.resendLead).mockReset().mockResolvedValue({ lead: {} as never, sent: 3 });
  process.env.PAY_CARD = '0000 1111 2222 3333';
  process.env.PAY_OWNER = 'Test Egasi';
});

describe('sof hisob-kitob', () => {
  const DAY = 86_400_000;
  it('yangi obuna: bugundan 30 kun', () => expect(extendUntil(undefined, 1000)).toBe(1000 + 30 * DAY));
  it('amaldagi obuna ustiga qo\'shiladi', () => expect(extendUntil(5000 + 10 * DAY, 5000)).toBe(5000 + 40 * DAY));
  it("muddati o'tgan obuna bugundan hisoblanadi", () => expect(extendUntil(100, 5000)).toBe(5000 + 30 * DAY));
  it('isPro muddatga qaraydi', () => {
    expect(isPro({ plan: 'pro', proUntil: 2000 }, 1000)).toBe(true);
    expect(isPro({ plan: 'pro', proUntil: 500 }, 1000)).toBe(false);
    expect(isPro(undefined, 1000)).toBe(false);
  });
  it('chek 48 soat ichida kutiladi', () => {
    expect(awaiting(Date.now() - 3_600_000)).toBe(true);
    expect(awaiting(Date.now() - 49 * 3_600_000)).toBe(false);
    expect(awaiting(undefined)).toBe(false);
  });
  it('bir xil fayl tarkibi — bir xil kalit', () => {
    expect(contentKey(new Uint8Array([1, 2, 3]))).toBe(contentKey(new Uint8Array([1, 2, 3])));
    expect(contentKey(new Uint8Array([1, 2, 3]))).not.toBe(contentKey(new Uint8Array([1, 2, 4])));
    expect(fileKey('AQAD/../x')).toBe('f_AQADx');
  });
  it('tugma ma\'lumoti qat\'iy tekshiriladi', () => {
    expect(parseDecision('pay:ok:0123456789ab')).toEqual({ approve: true, id: '0123456789ab' });
    expect(parseDecision('pay:no:0123456789ab')).toEqual({ approve: false, id: '0123456789ab' });
    expect(parseDecision('pay:ok:../../x')).toBeNull();
    expect(parseDecision(undefined)).toBeNull();
  });
  it('matnlar: karta, narx, holat', () => {
    expect(subscriptionText('8600 0000', 'A B')).toContain('<code>8600 0000</code>');
    expect(subscriptionText('8600 0000', 'A B')).toContain("29 000 so'm");
    expect(subscriptionText('8600 0000', 'A B')).toContain('• 15 daqiqa jonli ovozli suhbat');
    expect(subscriptionText('', '')).toContain('ulanmagan');
    expect(accountText({ plan: 'pro', proUntil: Date.UTC(2027, 0, 17, 12) }, Date.UTC(2026, 11, 18))).toContain('17.01.2027');
    expect(accountText(undefined)).toContain("yo'q");
    expect(accountText(undefined)).toContain('15 daqiqa jonli suhbat');
  });
});

describe('bot oqimi', () => {
  it('/start — rasm bilan salom va tugmalar', async () => {
    await handleUpdate(msg({ text: '/start' }));
    const hello = sent.find((s) => s.method === 'sendPhoto')!;
    expect(hello.body.caption).toContain('Davo');
    expect(hello.body.caption.length).toBeLessThan(260); // salom qisqa bo'lishi kerak
    // Uch qator, ortig'i yo'q: ilovani ochish, do'stlarni taklif qilish, til
    const rows = hello.body.reply_markup.inline_keyboard;
    expect(rows).toHaveLength(3);
    expect(rows[0][0].web_app.url).toBe('https://example.test/?v=test');
    expect(rows[1][0].callback_data).toBe('ref');
    expect(rows[2].map((b: any) => b.callback_data)).toEqual(['lang:uz', 'lang:ru', 'lang:en']);
    // Kimligi noma'lum — bitta savol
    expect(sent.some((s) => s.method === 'sendMessage' && JSON.stringify(s.body.reply_markup || '').includes('role:lawyer'))).toBe(true);
  });

  it('bot doim o‘zbekcha boshlaydi: Telegram ilovasining tili hisobga olinmaydi', async () => {
    await handleUpdate(msg({ text: '/start' }, { ...user, language_code: 'en' } as U));
    const hello = sent.find((s) => s.method === 'sendPhoto')!.body;
    expect(hello.caption).toContain('Assalomu alaykum');
    expect(JSON.stringify(hello.reply_markup)).toContain('lang:ru'); // salomlashuv ostida til tugmalari bor
  });

  it('til tanlansa, keyingi xabarlar shu tilda; /til tugmalarni ko‘rsatadi', async () => {
    await handleUpdate(msg({ text: '/til' }));
    expect(sent[sent.length - 1].body.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data)).toEqual(['lang:uz', 'lang:ru', 'lang:en']);
    await handleUpdate(cb('lang:ru'));
    expect(lastText()).toContain('Язык: русский');
    expect(lastText()).toContain('Здравствуйте');
    sent.length = 0;
    await handleUpdate(msg({ text: '/start' }));
    expect(sent.find((s) => s.method === 'sendPhoto')!.body.caption).toContain('Здравствуйте');
    // Boshqa foydalanuvchiga ta'sir qilmaydi
    sent.length = 0;
    await handleUpdate(msg({ text: '/start' }, { id: 4242, first_name: 'Boshqa' }));
    expect(sent.find((s) => s.method === 'sendPhoto')!.body.caption).toContain('Assalomu alaykum');
    await handleUpdate(cb('lang:uz'));
    expect(lastText()).toContain("Til: o'zbekcha");
  });

  it('"Siz kimsiz?" javobi saqlanadi va qayta so\'ralmaydi', async () => {
    await handleUpdate(cb('role:lawyer'));
    expect(db.accounts.get(user.id)?.role).toBe('lawyer');
    expect(sent.some((s) => s.method === 'editMessageText' && String(s.body.text).includes('Advokat'))).toBe(true);
    sent.length = 0;
    await handleUpdate(msg({ text: '/start' }));
    expect(sent.some((s) => JSON.stringify(s.body.reply_markup || '').includes('role:'))).toBe(false);
  });

  it('tayyor savol tugmasi savolni Davoga yuboradi', async () => {
    await handleUpdate(cb('ex:wage'));
    expect(chat.text).toContain('Ikki oydan beri oyligimni berishmayapti');
  });

  it('oddiy matn va ovozli xabar savol sifatida Davoga boradi', async () => {
    await handleUpdate(msg({ text: 'Ikki oydan beri oyligimni berishmayapti' }));
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 7 } }));
    expect(chat.text).toEqual(['Ikki oydan beri oyligimni berishmayapti']);
    expect(chat.voice).toEqual(['V1']);
  });

  it("noma'lum buyruq savol sifatida yuborilmaydi; /yangi suhbatni tozalaydi", async () => {
    await handleUpdate(msg({ text: '/nimadir' }));
    expect(chat.text.length).toBe(0);
    await handleUpdate(msg({ text: '/yangi' }));
    expect(chat.reset).toBe(1);
  });

  it("Obuna → karta ko'rsatiladi va chek kutiladi", async () => {
    await handleUpdate(cb('sub'));
    expect(lastText()).toContain('0000 1111 2222 3333');
    expect(awaiting(db.accounts.get(101)?.awaitingReceipt)).toBe(true);
  });

  it("Obuna bosilmagan bo'lsa, rasm chek emas — tahlil uchun hujjat", async () => {
    await handleUpdate(msg({ photo: [{ file_id: 'small', file_unique_id: 'Us' }, { file_id: 'F1', file_unique_id: 'U1' }] }));
    expect(chat.docs).toEqual(['F1']); // eng katta o'lchamdagi rasm
    expect(db.payments.size).toBe(0);
  });

  it("to'lov kutilayotganda kelgan fayl: so'raladi, 'hujjat' tanlansa chek bo'lmaydi", async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'D1', file_unique_id: 'UD1' }] }));
    expect(JSON.stringify([...sent].reverse().find((s) => s.method === 'sendMessage')!.body.reply_markup)).toContain('file:doc');
    expect(db.payments.size).toBe(0);
    await handleUpdate(cb('file:doc'));
    expect(chat.docs).toEqual(['D1']);
    expect(db.payments.size).toBe(0);
  });

  it("taklif: 3 ta yangi odam havola bilan kirsa — 50% chegirma, to'lov yarim narxda", async () => {
    db.accounts.set(user.id, { refChecked: true, lang: 'uz' });
    await handleUpdate(msg({ text: `/start ref_${user.id}` })); // o'zini taklif qila olmaydi
    expect(db.accounts.get(user.id)?.refCount).toBeUndefined();
    for (const id of [201, 202, 203]) await handleUpdate(msg({ text: `/start ref_${user.id}` }, { id, first_name: 'D' + id }));
    expect(db.accounts.get(user.id)?.refCount).toBe(3);
    expect(sent.some((s) => s.body.chat_id === user.id && String(s.body.text).includes('1 / 3'))).toBe(true);
    expect(sent.some((s) => s.body.chat_id === user.id && String(s.body.text).includes('50% chegirma'))).toBe(true);
    await handleUpdate(msg({ text: `/start ref_${user.id}` }, { id: 201, first_name: 'D201' })); // ikkinchi marta hisoblanmaydi
    expect(db.accounts.get(user.id)?.refCount).toBe(3);
    sent.length = 0;
    await handleUpdate(cb('sub'));
    expect(lastText()).toContain("14 500 so'm");
    await handleUpdate(msg({ photo: [{ file_id: 'R1', file_unique_id: 'UR1' }] }));
    await handleUpdate(cb('file:pay'));
    const p = [...db.payments.values()].pop()!;
    expect(p.amount).toBe(14_500);
    expect(p.discount).toBe(true);
  });

  it('taklif oynasi: shaxsiy havola va ulashish tugmasi', async () => {
    await handleUpdate(msg({ text: '/taklif' }));
    expect(lastText()).toContain(`start=ref_${user.id}`);
    expect(JSON.stringify([...sent].reverse().find((s) => s.method === 'sendMessage')!.body.reply_markup)).toContain('t.me/share/url');
  });

  const admin = { id: 900, first_name: 'Admin' };
  const applications = () => sent.filter((s) => s.method === 'sendMessage' && s.body.chat_id === 900 && String(s.body.text).includes('Advokat arizasi'));
  const toldLawyer = (part: string) => sent.filter((s) => s.body.chat_id === user.id && String(s.body.text).includes(part)).length;

  it("advokat ro'yxati: yo'nalish → hudud → darhol ro'yxatda va PRO sovg'a; adminga faqat xabar", async () => {
    await handleUpdate(cb('lawyer:join'));
    expect(JSON.stringify([...sent].reverse().find((s) => s.method === 'sendMessage')!.body.reply_markup)).toContain('la:mehnat');
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    // Admin tasdig'i kutilmaydi
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', area: 'mehnat' });
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(1);
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    // Advokatga: so'rovlar qayerga kelishi aytiladi va kabinet tugmasi bor
    const welcome = sent.find((s) => s.body.chat_id === user.id && String(s.body.text).includes("ro'yxatiga qo'shildingiz"))!;
    expect(welcome.body.text).toContain('shu botga va kabinetingizga keladi');
    expect(welcome.body.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://example.test/?v=test&open=cabinet');
    // Adminga: kim qo'shilgani va ro'yxatdan chiqarish tugmasi (tasdiqlash tugmasi emas)
    expect(applications()).toHaveLength(1);
    expect(applications()[0].body.text).toContain(`tg://user?id=${user.id}`);
    expect(applications()[0].body.text).toContain("o'zi qo'shildi");
    const keys = JSON.stringify(applications()[0].body.reply_markup);
    expect(keys).toMatch(/law:off:101:[0-9a-z]+/);
    expect(keys).not.toContain('law:ok');
    await handleUpdate(cb('lr:0')); // tugmani qayta bosish: ikkinchi xabar ham, ikkinchi sovg'a ham yo'q
    await handleUpdate(cb('la:oila'));
    expect(applications()).toHaveLength(1);
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(1);
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', area: 'mehnat' });
  });

  it("ro'yxatdagi advokat /advokat ni qayta bossa ro'yxatdan tushmaydi; admin chiqara oladi va xatoni tuzata oladi", async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    const off = JSON.stringify(applications()[0].body.reply_markup).match(/law:off:101:[0-9a-z]+/)![0];
    await handleUpdate(msg({ text: '/advokat' }));
    expect(lastText()).toContain('allaqachon');
    expect(JSON.stringify(sent[sent.length - 1].body.reply_markup)).toContain('open=cabinet'); // kabinet tugmasi shu yerda ham bor
    await handleUpdate(cb('la:oila')); // eski xabardagi yo'nalish tugmasi
    await handleUpdate(cb('lr:3'));
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', area: 'mehnat', region: 'R0' });
    expect(applications()).toHaveLength(1);
    await handleUpdate(cb(off)); // admin emas
    expect(lawyers.get(user.id)?.status).toBe('approved');
    await handleUpdate(cb(off, admin));
    expect(lawyers.get(user.id)?.status).toBe('rejected');
    expect(toldLawyer("ro'yxatidan chiqarildingiz")).toBe(1);
    expect(sent.find((s) => String(s.body.text).includes("ro'yxatidan chiqarildingiz"))!.body.reply_markup).toBeUndefined(); // chiqarilganga kabinet tugmasi yo'q
    const rejected = [...sent].reverse().find((s) => s.method === 'editMessageText')!;
    expect(JSON.stringify(rejected.body.reply_markup)).toContain('law:re:101');
    await handleUpdate(cb(off.replace('law:off', 'law:ok'), admin)); // oddiy "Tasdiqlash" chiqarilgan advokatni qaytarmaydi
    expect(lawyers.get(user.id)?.status).toBe('rejected');
    await handleUpdate(cb(off.replace('law:off', 'law:re'), admin)); // xatoni tuzatish: qayta tasdiqlash — sovg'a ikkinchi marta aytilmaydi
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(2);
  });

  it("ro'yxatdan chiqarilgan advokat o'zi qaytib qo'shila olmaydi: qayta arizasi admin tasdig'ini kutadi", async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    const off = JSON.stringify(applications()[0].body.reply_markup).match(/law:off:101:[0-9a-z]+/)![0];
    await handleUpdate(cb(off, admin));
    await handleUpdate(cb('la:oila')); // hali kutish muddati o'tmagan
    expect(lastText()).toContain('Bir sutkadan keyin');
    lawyers.get(user.id)!.canReapply = true; // sutka o'tdi
    await handleUpdate(cb('la:oila'));
    await handleUpdate(cb('lr:1'));
    expect(lawyers.get(user.id)).toMatchObject({ status: 'pending', area: 'oila' });
    expect(lastText()).toContain('Tekshirilgach');
    expect(applications()).toHaveLength(2);
    const ok = JSON.stringify(applications()[1].body.reply_markup).match(/law:ok:101:[0-9a-z]+/)![0];
    await handleUpdate(cb(ok)); // admin emas — o'zini tasdiqlay olmaydi
    expect(lawyers.get(user.id)?.status).toBe('pending');
    await handleUpdate(cb(ok, admin));
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1); // sovg'a bir marta
    await handleUpdate(cb(ok, admin)); // ikkinchi bosish: advokatga yana xabar bormaydi
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(2);
  });

  it('eski xabardagi tugma hozirgi arizaga ta’sir qilmaydi', async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    await handleUpdate(cb(`law:off:${user.id}:zz`, admin));
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(lastText()).toContain('eski ariza');
    await handleUpdate(cb(`law:off:${user.id}`, admin)); // oldingi versiyadagi belgisiz tugma
    expect(lawyers.get(user.id)?.status).toBe('approved');
  });

  it("admin: /admin → Advokatlar ro'yxati va /advokat <id> — advokatlar tugmalari bilan qayta chiqadi", async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    sent.length = 0;
    await handleUpdate(cb('adm:law')); // admin emas
    expect(sent.filter((s) => s.method === 'sendMessage')).toHaveLength(0);
    await handleUpdate(cb('adm:law', admin));
    expect(applications()).toHaveLength(1);
    expect(JSON.stringify(applications()[0].body.reply_markup)).toMatch(/law:off:101:[0-9a-z]+/);
    sent.length = 0;
    await handleUpdate(msg({ text: `/advokat ${user.id}` }, admin));
    expect(applications()).toHaveLength(1);
    await handleUpdate(msg({ text: '/advokat 555' }, admin));
    expect(lastText()).toContain('topilmadi');
    sent.length = 0;
    await handleUpdate(msg({ text: `/advokat ${user.id}` })); // admin emas: o'z holati, boshqa hech narsa
    expect(applications()).toHaveLength(0);
    expect(lastText()).toContain('allaqachon');
  });

  it("/murojaat: matn adminga boradi (teglar zararsizlantirilgan), kunlik chegara bor", async () => {
    await handleUpdate(msg({ text: '/murojaat' }));
    expect(lastText()).toContain('/murojaat');
    expect(sent.some((s) => s.body.chat_id === 900)).toBe(false);
    await handleUpdate(msg({ text: "/murojaat To'lov qildim, <b>obuna</b> yoqilmadi" }));
    const toAdmin = sent.find((s) => s.body.chat_id === 900)!;
    expect(toAdmin.body.text).toContain('Murojaat');
    expect(toAdmin.body.text).toContain('&lt;b&gt;obuna');
    expect(toAdmin.body.text).toContain(`tg://user?id=${user.id}`);
    expect(lastText()).toContain('adminga yuborildi');
    expect(chat.text).toHaveLength(0); // murojaat AI'ga savol bo'lib ketmaydi
    vi.mocked(store.incrementWindow).mockResolvedValueOnce(4);
    await handleUpdate(msg({ text: '/murojaat yana bir xabar' }));
    expect(lastText()).toContain('tugadi');
    expect(sent.filter((s) => s.body.chat_id === 900)).toHaveLength(1);
  });

  it('advokat toifasi: ro\'yxatga yozilish taklifi va rozilik saqlanadi', async () => {
    await handleUpdate(cb('role:lawyer'));
    expect(sent.some((s) => JSON.stringify(s.body.reply_markup || '').includes('lawyer:join'))).toBe(true);
    await handleUpdate(cb('lawyer:join'));
    expect(db.accounts.get(user.id)?.lawyerLead).toBe(true);
    expect(lastText()).toContain("yo'nalish");
  });

  it('chek → adminga tugmalar bilan boradi → tasdiqlansa obuna yoqiladi', async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'small', file_unique_id: 'Us' }, { file_id: 'F1', file_unique_id: 'U1' }] }));
    await handleUpdate(cb('file:pay'));
    const toAdmin = sent.find((s) => s.method === 'sendPhoto')!;
    expect(toAdmin.body.chat_id).toBe(900);
    expect(toAdmin.body.photo).toBe('F1'); // eng katta o'lcham
    expect(lastText()).toContain('qabul qilindi');
    const id = [...db.payments.keys()][0];

    sent.length = 0;
    await handleUpdate(cb(`pay:ok:${id}`, { id: 900, first_name: 'Admin', username: 'admin' }));
    expect(db.accounts.get(101)?.plan).toBe('pro');
    expect(sent.some((s) => s.method === 'editMessageCaption' && String(s.body.caption).includes('Tasdiqlandi'))).toBe(true);
    const toUser = sent.find((s) => s.method === 'sendMessage' && s.body.chat_id === 101)!;
    expect(toUser.body.text).toContain('tasdiqlandi');
  });

  it('bir xil chek ikkinchi marta qabul qilinmaydi (boshqa odam yuborsa ham)', async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1' }] }));
    await handleUpdate(cb('file:pay'));
    const other = { id: 202, first_name: 'Boshqa', username: 'b' };
    await handleUpdate(cb('sub', other));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1-forwarded' }] }, other)); // ID boshqa, tarkib bir xil
    await handleUpdate(cb('file:pay', other));
    expect(lastText()).toContain('oldin yuborilgan');
    expect(db.payments.size).toBe(1);
  });

  it("admin bo'lmagan odam to'lovni tasdiqlay olmaydi", async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1' }] }));
    await handleUpdate(cb('file:pay'));
    const id = [...db.payments.keys()][0];
    sent.length = 0;
    await handleUpdate(cb(`pay:ok:${id}`)); // foydalanuvchining o'zi bosmoqchi
    expect(db.payments.get(id)!.status).toBe('pending');
    expect(sent[0].body.text).toContain("Ruxsat yo'q");
  });

  it('rad etilsa foydalanuvchiga xabar boradi, ikkinchi bosish hech narsani o\'zgartirmaydi', async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1' }] }));
    await handleUpdate(cb('file:pay'));
    const id = [...db.payments.keys()][0];
    const admin = { id: 900, first_name: 'Admin' };
    await handleUpdate(cb(`pay:no:${id}`, admin));
    expect(db.payments.get(id)!.status).toBe('rejected');
    expect(db.accounts.get(101)?.plan).toBeUndefined();
    sent.length = 0;
    await handleUpdate(cb(`pay:ok:${id}`, admin));
    expect(db.payments.get(id)!.status).toBe('rejected');
    expect(sent.some((s) => s.method === 'answerCallbackQuery' && String(s.body.text).includes('Oldin rad'))).toBe(true);
  });

  it('/admin faqat adminga ochiladi; bir martalik havola admin qiladi', async () => {
    await handleUpdate(msg({ text: '/admin' }));
    expect(lastText()).toContain('faqat admin');
    await handleUpdate(msg({ text: '/start adm_' + 'a'.repeat(24) }));
    expect(lastText()).toContain('adminisiz');
    await handleUpdate(msg({ text: '/admin' }));
    expect(lastText()).toContain('Kutayotgan');
  });

  it('statistika: admin menyusida tugma bor, faqat admin ko‘radi, «Yangilash» o‘sha xabarni yangilaydi', async () => {
    const admin: U = { id: 900, first_name: 'Admin' };
    await handleUpdate(msg({ text: '/admin' }, admin));
    const menu = sent[sent.length - 1].body.reply_markup.inline_keyboard.flat();
    expect(menu.some((b: any) => b.callback_data === 'adm:stats')).toBe(true);
    expect(menu.find((b: any) => b.web_app)?.web_app.url).toBe('https://example.test/admin?v=test'); // to'liq panel Mini App ichida ochiladi

    // Oddiy foydalanuvchi: tugma ham, buyruq ham hech narsa ko'rsatmaydi
    sent.length = 0;
    await handleUpdate(cb('adm:stats'));
    await handleUpdate(cb('adm:stats:r'));
    expect(sent.some((x) => x.method === 'sendMessage' || x.method === 'editMessageText')).toBe(false);
    await handleUpdate(msg({ text: '/stat' }));
    expect(lastText()).toContain('faqat admin');
    expect(statsCalls.n).toBe(0);

    await handleUpdate(cb('adm:stats', admin));
    expect(lastText()).toContain('Davo statistikasi</b> #1');
    await handleUpdate(msg({ text: '/stat' }, admin));
    expect(lastText()).toContain('#2');

    sent.length = 0;
    await handleUpdate(cb('adm:stats:r', admin));
    const edit = sent.find((x) => x.method === 'editMessageText')!;
    expect(edit.body).toMatchObject({ chat_id: 900, message_id: 7, parse_mode: 'HTML' });
    expect(edit.body.text).toContain('#3');
    expect(sent.some((x) => x.method === 'sendMessage')).toBe(false);
  });

  it('statistika: sonlar o‘zgarmagan bo‘lsa «Yangilash» ikkinchi xabar yubormaydi', async () => {
    const { tg } = await import('../src/server/telegram');
    vi.mocked(tg).mockImplementation(async (method: string, body: any) => {
      sent.push({ method, body });
      return method === 'editMessageText' ? { ok: false, description: 'Bad Request: message is not modified' } : { ok: true };
    });
    try {
      await handleUpdate(cb('adm:stats:r', { id: 900, first_name: 'Admin' }));
      expect(sent.some((x) => x.method === 'editMessageText')).toBe(true);
      expect(sent.some((x) => x.method === 'sendMessage')).toBe(false);
    } finally {
      vi.mocked(tg).mockImplementation(async (method: string, body: any) => (sent.push({ method, body }), { ok: true }));
    }
  });

  it('statistika: baza javob bermasa tushunarli xabar chiqadi', async () => {
    statsCalls.fail = true;
    await handleUpdate(msg({ text: '/statistika' }, { id: 900, first_name: 'Admin' }));
    expect(lastText()).toContain("Statistikani o'qib bo'lmadi");
  });

  it("guruhdagi xabarlarga javob bermaydi", async () => {
    await handleUpdate({ message: { message_id: 1, chat: { id: -5, type: 'group' }, from: user, text: '/start' } });
    expect(sent.length).toBe(0);
  });
});

describe("advokat so'rovi va kabinet", () => {
  const admin: U = { id: 900, first_name: 'Admin' };
  const lawyer: U = { id: 303, first_name: 'Aziz', username: 'aziz_adv' };
  /** Foydalanuvchi botda rus tilini tanlagan (til tugmasi): Telegram ilovasining tili endi hisobga olinmaydi */
  const ru = async (u: U) => (await pickLang(u.id, 'ru'), u);
  const LEAD = 'abc123def4';
  const draft = (id = user.id) => fdb.docs.get(`accounts/${id}`)?.leadDraft;
  const submits = () => vi.mocked(flow.submitLead).mock.calls.map((c) => c[0]);
  const last = () => [...sent].reverse().find((s) => s.method === 'sendMessage')!;
  const buttons = (m: { body: Record<string, any> } | undefined) => (m?.body.reply_markup?.inline_keyboard ?? []).flat() as Record<string, any>[];
  const answers = () => sent.filter((s) => s.method === 'answerCallbackQuery');
  const edits = () => sent.filter((s) => s.method === 'editMessageReplyMarkup');
  const QUESTION = 'Ikki oydan beri oyligimni berishmayapti';

  beforeEach(() => void vi.mocked(store.getDb).mockResolvedValue(fdb as never));

  it("so'rov darhol ketmaydi: avval muammoni yozish so'raladi; bot adminlarga o'zi yozmaydi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    expect(lastText()).toContain("Advokat so'rovi</b> · Mehnat");
    expect(lastText()).toContain('1–3 gap');
    expect(lastText()).toContain('3 tagacha mos advokatga');
    expect(lastText()).toContain("faqat so'rovni qabul qilgan advokat ko'radi");
    expect(lastText()).toContain('Pasport yoki JShShIR raqamini yozmang');
    expect(buttons(last())).toEqual([{ text: '➡️ Yozmasdan yuborish', callback_data: 'lead:skip:mehnat' }]);
    expect(draft()).toMatchObject({ area: 'mehnat' });
    expect(submits()).toHaveLength(0);

    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(1);
    // Adminlarga xabarni lead-flow yuboradi (bu yerda u soxta) — bot o'zi ikkinchi marta yozmaydi
    expect(sent.filter((s) => s.body.chat_id === 900)).toHaveLength(0);
  });

  it("suhbatdagi tugma ham so'raydi; muammo sohasi advokat yo'nalishiga aylanadi", async () => {
    await handleUpdate(cb('need:qarz'));
    expect(draft()).toMatchObject({ area: 'fuqarolik' });
    expect(lastText()).toContain('Qarz va shartnoma');
    expect(buttons(last())[0].callback_data).toBe('lead:skip:fuqarolik');
    await handleUpdate(cb('need'));
    expect(draft()).toMatchObject({ area: null });
    expect(buttons(last())[0].callback_data).toBe('lead:skip');
    expect(submits()).toHaveLength(0);
  });

  it("keyingi matn — tavsif: submitLead shu matn, yo'nalish va til bilan chaqiriladi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }, await ru(user)));
    expect(lastText()).toContain('1–3 предложениях');
    expect(buttons(last())[0].text).toContain('без описания');
    await handleUpdate(msg({ text: '  Мне два месяца не платят зарплату ' }, await ru(user)));
    expect(submits()).toEqual([{ tgId: 101, name: 'Nodira', username: 'nodira', area: 'mehnat', text: 'Мне два месяца не платят зарплату', lang: 'ru' }]);
    expect(lastText()).toContain('Запрос отправлен 3 адвокатам');
    expect(chat.text).toHaveLength(0); // tavsif Davoga savol bo'lib ketmaydi
    // Holat bir marta ishlatiladi: undan keyingi matn — oddiy savol
    expect(draft()).toBeNull();
    await handleUpdate(msg({ text: 'Спасибо' }, await ru(user)));
    expect(submits()).toHaveLength(1);
    expect(chat.text).toEqual(['Спасибо']);
  });

  it("tavsifdagi pasport va JShShIR raqamlari yuborilishidan oldin yashiriladi", async () => {
    await handleUpdate(cb('need'));
    await handleUpdate(msg({ text: 'Pasportim AB1234567, JShShIR 12345678901234' }, { id: 101, first_name: 'Nodira' }));
    expect(submits()).toEqual([{ tgId: 101, name: 'Nodira', username: null, area: null, text: 'Pasportim [PASPORT], JShShIR [JSHSHIR]', lang: 'uz' }]);
  });

  it("«Yozmasdan yuborish»: so'rov bo'sh matn bilan ketadi va tugma olib tashlanadi", async () => {
    await handleUpdate(msg({ text: '/start need_oila' }));
    sent.length = 0;
    await handleUpdate(cb('lead:skip:oila'));
    expect(submits()).toEqual([{ tgId: 101, name: 'Nodira', username: 'nodira', area: 'oila', text: '', lang: 'uz' }]);
    expect(lastText()).toContain('3 ta advokatga yuborildi');
    expect(edits().map((e) => e.body)).toEqual([{ chat_id: 101, message_id: 7, reply_markup: { inline_keyboard: [] } }]);
    expect(draft()).toBeNull();
    await handleUpdate(msg({ text: QUESTION })); // endi tavsif kutilmaydi
    expect(submits()).toHaveLength(1);
    expect(chat.text).toEqual([QUESTION]);
  });

  it("fuqaroga javob: N ta advokatga yuborildi / hozircha mos advokat yo'q / so'rov allaqachon bor", async () => {
    const ask = async (r: { sent: number; fresh: boolean }) => {
      vi.mocked(flow.submitLead).mockResolvedValueOnce({ lead: {} as never, ...r });
      await handleUpdate(cb('need:mehnat'));
      await handleUpdate(msg({ text: QUESTION }));
      return lastText();
    };
    expect(await ask({ sent: 2, fresh: true })).toBe("So'rovingiz 2 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat sizga Telegram orqali yozadi.");
    expect(await ask({ sent: 0, fresh: true })).toBe("So'rovingiz qabul qilindi ✅ Hozircha mos advokat yo'q — topilishi bilan xabar beramiz.");
    expect(await ask({ sent: 0, fresh: false })).toBe("So'rovingiz bizda bor ✅ Mos advokat topilganda xabar beramiz.");
    expect(buttons(last())[0].web_app.url).toBe('https://example.test/?v=test');
    // Statistikada faqat yangi so'rovlar sanaladi
    expect(vi.mocked(store.recordEvent).mock.calls.filter((c) => c[0] === 'lawyer_request')).toEqual([['lawyer_request', { detail: 'mehnat' }], ['lawyer_request', { detail: 'mehnat' }]]);
  });

  it("yuborib bo'lmasa: fuqaroga tushunarli xabar va «Qayta urinish» tugmasi, xato yoziladi", async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(flow.submitLead).mockRejectedValueOnce(new Error('db down'));
      await handleUpdate(cb('need:uy-joy'));
      await handleUpdate(msg({ text: 'Ijara puli qaytmayapti' }));
      expect(lastText()).toContain("yuborib bo'lmadi");
      expect(buttons(last())).toEqual([{ text: '🔁 Qayta urinish', callback_data: 'need:uy' }]);
      expect(err).toHaveBeenCalled();
      expect(vi.mocked(store.recordEvent).mock.calls.some((c) => c[0] === 'lawyer_request')).toBe(false);
      await handleUpdate(cb('need:uy')); // «Qayta urinish» yana tavsif so'raydi
      expect(draft()).toMatchObject({ area: 'uy' });
    } finally {
      err.mockRestore();
    }
  });

  it('buyruq kutishni bekor qiladi: keyingi matn — oddiy savol', async () => {
    await handleUpdate(cb('need:mehnat'));
    await handleUpdate(msg({ text: '/hisob' }));
    expect(lastText()).toContain('Hisobingiz'); // buyruqning o'zi odatdagidek ishlaydi
    expect(draft()).toBeNull();
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(0);
    expect(chat.text).toEqual([QUESTION]);
  });

  it("«Yangi savol» va tayyor savol tugmasi ham kutishni bekor qiladi", async () => {
    await handleUpdate(cb('need:mehnat'));
    await handleUpdate(cb('new'));
    expect(draft()).toBeNull();
    await handleUpdate(cb('need:mehnat'));
    await handleUpdate(cb('ex:debt'));
    expect(draft()).toBeNull();
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(0);
    expect(chat.text).toEqual(['Qarz berdim, qaytarmayapti. Nima qilay?', QUESTION]);
  });

  it('30 daqiqadan eski kutish hisobga olinmaydi', async () => {
    await handleUpdate(cb('need:mehnat'));
    fdb.docs.get('accounts/101')!.leadDraft.at -= 29 * 60_000;
    await handleUpdate(msg({ text: QUESTION })); // 29 daqiqa — hali tavsif
    expect(submits()).toHaveLength(1);
    await handleUpdate(cb('need:mehnat'));
    fdb.docs.get('accounts/101')!.leadDraft.at -= 31 * 60_000;
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(1);
    expect(chat.text).toEqual([QUESTION]);
  });

  it('ovozli xabar va rasm odatdagidek ishlanadi va kutishni buzmaydi', async () => {
    await handleUpdate(cb('need:mehnat'));
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1' }] }));
    expect(chat.voice).toEqual(['V1']);
    expect(chat.docs).toEqual(['F1']);
    expect(submits()).toHaveLength(0);
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([expect.objectContaining({ area: 'mehnat', text: QUESTION })]);
  });

  it("baza ulanmagan bo'lsa kutishni eslab bo'lmaydi: so'rov tavsifsiz darhol yuboriladi", async () => {
    vi.mocked(store.getDb).mockResolvedValue(null);
    await handleUpdate(msg({ text: '/start need_jinoyat' }));
    expect(submits()).toEqual([expect.objectContaining({ tgId: 101, area: 'jinoyat', text: '' })]);
    expect(lastText()).toContain('3 ta advokatga yuborildi');
  });

  it("«Qabul qilaman»: har bir natijaga o'z javobi; qabul qilingan yoki yo'q so'rov ostidan tugma olinadi", async () => {
    const tap = async (result: 'ok' | 'taken' | 'not_yours' | 'not_lawyer' | 'gone', from: U = lawyer) => {
      sent.length = 0;
      vi.mocked(flow.acceptLead).mockResolvedValueOnce({ result });
      await handleUpdate(cb(`ld:t:${LEAD}`, from));
      expect(answers()).toHaveLength(1); // bitta javob: natija matni (umumiy bo'sh javob yuborilmaydi)
      expect(sent.some((s) => s.method === 'sendMessage')).toBe(false); // kontaktni lead-flow yuboradi, bot emas
      return { text: answers()[0].body.text as string, keyboard: edits()[0]?.body };
    };
    const ok = await tap('ok');
    expect(vi.mocked(flow.acceptLead)).toHaveBeenLastCalledWith(LEAD, 303);
    expect(ok.text).toBe('Qabul qilindi ✅ Mijoz kontakti sizga yuborildi.');
    expect(ok.keyboard).toEqual({ chat_id: 303, message_id: 7, reply_markup: { inline_keyboard: [[{ text: '🗂 Kabinet', web_app: { url: 'https://example.test/?v=test&open=cabinet' } }]] } });
    const taken = await tap('taken');
    expect(taken.text).toContain("boshqa advokat qabul qilib bo'ldi");
    expect(taken.keyboard.reply_markup).toEqual({ inline_keyboard: [] });
    const gone = await tap('gone');
    expect(gone.text).toContain('topilmadi');
    expect(gone.keyboard.reply_markup).toEqual({ inline_keyboard: [] });
    const notYours = await tap('not_yours');
    expect(notYours.text).toContain('sizga yuborilmagan');
    expect(notYours.keyboard).toBeUndefined();
    const notLawyer = await tap('not_lawyer');
    expect(notLawyer.text).toContain("ro'yxatdagi advokat");
    expect(notLawyer.keyboard).toBeUndefined();
    // Javob tugmani bosgan odam tilida
    expect((await tap('taken', await ru(lawyer))).text).toBe('Этот запрос уже принял другой адвокат.');
    expect((await tap('ok', (await pickLang(lawyer.id, 'en'), lawyer))).text).toContain("client's contact was sent to you");
  });

  it("qabul qilishda xato bo'lsa ham tugma javobsiz qolmaydi", async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.mocked(flow.acceptLead).mockRejectedValueOnce(new Error('db down'));
      await handleUpdate(cb(`ld:t:${LEAD}`, lawyer));
      expect(answers().map((a) => a.body.text)).toEqual(["Hozir bajarib bo'lmadi. Birozdan keyin qayta bosing."]);
      expect(edits()).toHaveLength(0);
    } finally {
      err.mockRestore();
    }
  });

  it('«Yana 3 tasiga yuborish» faqat adminda ishlaydi', async () => {
    await handleUpdate(cb(`ld:m:${LEAD}`, lawyer));
    expect(flow.resendLead).not.toHaveBeenCalled();
    expect(sent.map((s) => [s.method, s.body.text])).toEqual([['answerCallbackQuery', 'Bu tugma faqat admin uchun.']]); // boshqa hech narsa

    const tap = async (r: { sent: number } | null) => {
      sent.length = 0;
      vi.mocked(flow.resendLead).mockResolvedValueOnce(r && { lead: {} as never, sent: r.sent });
      await handleUpdate(cb(`ld:m:${LEAD}`, admin));
      expect(sent).toHaveLength(1);
      return answers()[0].body.text as string;
    };
    expect(await tap({ sent: 3 })).toBe('Yana 3 ta advokatga yuborildi');
    expect(flow.resendLead).toHaveBeenLastCalledWith(LEAD);
    expect(await tap({ sent: 0 })).toBe('Mos advokat qolmadi');
    expect(await tap(null)).toBe("So'rov allaqachon qabul qilingan yoki topilmadi");
  });

  it("noto'g'ri ko'rinishdagi tugma so'rov amali sifatida ishlanmaydi", async () => {
    await handleUpdate(cb('ld:t:../../x', lawyer));
    await handleUpdate(cb('ld:x:abc123def4', lawyer));
    await handleUpdate(cb('lead:skip:../x'));
    expect(flow.acceptLead).not.toHaveBeenCalled();
    expect(flow.resendLead).not.toHaveBeenCalled();
    expect(flow.submitLead).not.toHaveBeenCalled();
  });

  it("to'liq oqim (haqiqiy lead-flow va ma'lumot qatlami bilan): so'rov advokatlarga kimligisiz boradi, kontaktni faqat qabul qilgan oladi", async () => {
    // Bu sinovda soxta emas, haqiqiy modullar ishlaydi: bot ↔ lead-flow ↔ leads birga to'g'ri ulanganini ko'rsatadi
    const real = await vi.importActual<typeof import('../src/server/lead-flow')>('../src/server/lead-flow.js');
    vi.mocked(flow.submitLead).mockImplementation(real.submitLead);
    vi.mocked(flow.acceptLead).mockImplementation(real.acceptLead);
    vi.mocked(flow.resendLead).mockImplementation(real.resendLead);
    const team = [301, 302, 303, 304];
    for (const id of team) fdb.docs.set(`lawyers/${id}`, { tgId: id, name: `Advokat ${id}`, username: `adv_${id}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1 });
    const to = (id: number) => sent.filter((s) => s.method === 'sendMessage' && s.body.chat_id === id);
    const knowsClient = (m: { body: Record<string, any> }) => /Nodira|nodira|\b101\b/.test(JSON.stringify(m.body));
    const tapAs = async (data: string, id: number) => {
      sent.length = 0;
      await handleUpdate(cb(data, { id, first_name: `Advokat ${id}`, username: `adv_${id}` }));
      return answers()[0].body.text as string;
    };

    await handleUpdate(msg({ text: '/start need_mehnat' }));
    sent.length = 0;
    await handleUpdate(msg({ text: `${QUESTION}. Pasportim AB1234567` }));
    expect(to(user.id).map((m) => m.body.text)).toEqual(["So'rovingiz 3 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat sizga Telegram orqali yozadi."]);
    const offers = sent.filter((s) => team.includes(s.body.chat_id));
    expect(offers).toHaveLength(3);
    const id = /ld:t:([a-z0-9]{10})/.exec(JSON.stringify(offers[0].body.reply_markup))![1];
    for (const o of offers) {
      expect(o.body.text).toContain(QUESTION);
      expect(o.body.text).toContain('[PASPORT]'); // shaxsiy raqam yashirilgan
      expect(knowsClient(o)).toBe(false); // ism, username va Telegram ID yo'q
      expect(JSON.stringify(o.body.reply_markup)).toContain(`ld:t:${id}`);
    }
    // Adminlarga bitta xabar: uni lead-flow yuboradi, «Yana 3 tasiga yuborish» tugmasi bilan
    expect(to(900)).toHaveLength(1);
    expect(JSON.stringify(to(900)[0].body.reply_markup)).toContain(`ld:m:${id}`);

    const [first, second] = offers.map((o) => o.body.chat_id as number);
    const fourth = team.find((x) => !offers.some((o) => o.body.chat_id === x))!;
    expect(await tapAs(`ld:t:${id}`, fourth)).toBe("Bu so'rov sizga yuborilmagan.");
    expect(await tapAs(`ld:t:${id}`, 777)).toContain("ro'yxatdagi advokat"); // advokat emas
    expect(sent.some(knowsClient)).toBe(false);

    sent.length = 0;
    await handleUpdate(cb(`ld:m:${id}`, admin)); // admin navbatdagi advokatga yuboradi
    expect(answers()[0].body.text).toBe('Yana 1 ta advokatga yuborildi');
    expect(to(fourth)).toHaveLength(1);
    expect(knowsClient(to(fourth)[0])).toBe(false);
    await handleUpdate(cb(`ld:m:${id}`, admin));
    expect(answers()[1].body.text).toBe('Mos advokat qolmadi');

    expect(await tapAs(`ld:t:${id}`, first)).toBe('Qabul qilindi ✅ Mijoz kontakti sizga yuborildi.');
    expect(to(first).some(knowsClient)).toBe(true); // qabul qilgan advokat mijozni ko'radi
    expect(to(user.id).some((m) => String(m.body.text).includes(`adv_${first}`))).toBe(true); // mijoz advokatni ko'radi
    expect(edits()[0].body.reply_markup.inline_keyboard.flat()).toEqual([{ text: '🗂 Kabinet', web_app: { url: 'https://example.test/?v=test&open=cabinet' } }]);

    expect(await tapAs(`ld:t:${id}`, second)).toContain("boshqa advokat qabul qilib bo'ldi");
    expect(sent.some(knowsClient)).toBe(false); // kechikkan advokat mijoz haqida hech narsa olmaydi
    expect(edits()[0].body.reply_markup).toEqual({ inline_keyboard: [] });
    expect(await tapAs(`ld:t:${id}`, first)).toContain('Qabul qilindi'); // qayta bossa ham o'ziniki; xabarlar takrorlanmaydi
    expect(sent.some((s) => s.method === 'sendMessage')).toBe(false);
    sent.length = 0;
    await handleUpdate(cb(`ld:m:${id}`, admin));
    expect(answers()[0].body.text).toBe("So'rov allaqachon qabul qilingan yoki topilmadi");
  });

  it("/kabinet: tasdiqlangan advokatga kabinet tugmasi; arizasi ko'rilayotganga va boshqalarga — nima qilish kerakligi", async () => {
    lawyers.set(lawyer.id, { tgId: lawyer.id, status: 'approved' });
    await handleUpdate(msg({ text: '/kabinet' }, lawyer));
    expect(lastText()).toContain('kabinetingiz');
    expect(buttons(last())).toEqual([{ text: '🗂 Kabinet', web_app: { url: 'https://example.test/?v=test&open=cabinet' } }]);
    await handleUpdate(msg({ text: '/cabinet' }, await ru(lawyer)));
    expect(buttons(last())[0].text).toBe('🗂 Кабинет');

    await pickLang(lawyer.id, 'uz'); // tanlangan til saqlanib qoladi: o'zbekchaga qaytariladi
    lawyers.get(lawyer.id)!.status = 'pending';
    await handleUpdate(msg({ text: '/kabinet' }, lawyer));
    expect(lastText()).toContain("ko'rib chiqilmoqda");
    expect(buttons(last())).toEqual([]);

    await handleUpdate(msg({ text: '/kabinet' })); // advokat emas
    expect(lastText()).toContain("Ro'yxatga qo'shilish: /advokat");
    expect(buttons(last())).toEqual([]);
    lawyers.get(lawyer.id)!.status = 'rejected';
    await handleUpdate(msg({ text: '/kabinet' }, lawyer));
    expect(lastText()).toContain('/advokat');
    expect(chat.text).toHaveLength(0);
  });
});
