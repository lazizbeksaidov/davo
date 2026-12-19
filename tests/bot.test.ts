import { beforeEach, describe, expect, it, vi } from 'vitest';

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
const lawyerRequests = new Set<number>();
vi.mock('../src/server/lawyers.js', () => ({
  lawyerStatus: async (tgId: number) => lawyers.get(tgId)?.status,
  startLawyer: async (tgId: number, name: string, username: string, area: string) => {
    const cur = lawyers.get(tgId);
    if (cur?.status === 'approved' || cur?.status === 'pending') return cur.status;
    if (cur?.status === 'rejected') return 'wait';
    lawyers.set(tgId, { tgId, name, username, area, status: 'draft' });
    return 'ok';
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
    const gifted = approve && !l.gift;
    if (gifted) l.gift = true;
    return { doc: l, changed: true, gifted };
  },
  requestLawyer: async (tgId: number) => (lawyerRequests.has(tgId) ? false : (lawyerRequests.add(tgId), true)),
}));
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
const store = await import('../src/server/store.js');
const { extendUntil, isPro, awaiting, contentKey, fileKey } = await import('../src/server/billing');

type U = { id: number; first_name: string; username?: string };
const user: U = { id: 101, first_name: 'Nodira', username: 'nodira' };
const msg = (extra: Record<string, any>, from: U = user) => ({ message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, ...extra } });
const cb = (data: string, from: U = user) => ({ callback_query: { id: 'c1', from, data, message: { message_id: 7, chat: { id: from.id, type: 'private' } } } });
const lastText = () => [...sent].reverse().find((s) => s.method === 'sendMessage')?.body.text as string;

beforeEach(() => {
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
  lawyerRequests.clear();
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
    expect(JSON.stringify(hello.body.reply_markup)).toContain('Obuna');
    expect(JSON.stringify(hello.body.reply_markup)).toContain('ex:wage');
    // Kimligi noma'lum — bitta savol
    expect(sent.some((s) => s.method === 'sendMessage' && JSON.stringify(s.body.reply_markup || '').includes('role:lawyer'))).toBe(true);
  });

  it('rus tilidagi Telegram — ruscha salom', async () => {
    await handleUpdate(msg({ text: '/start' }, { ...user, language_code: 'ru' } as U));
    expect(sent.find((s) => s.method === 'sendPhoto')!.body.caption).toContain('Здравствуйте');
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

  it("advokat ro'yxati: yo'nalish → hudud → adminga ariza → tasdiq", async () => {
    await handleUpdate(cb('lawyer:join'));
    expect(JSON.stringify([...sent].reverse().find((s) => s.method === 'sendMessage')!.body.reply_markup)).toContain('la:mehnat');
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    expect(applications()).toHaveLength(1);
    expect(applications()[0].body.text).toContain(`tg://user?id=${user.id}`);
    const ok = JSON.stringify(applications()[0].body.reply_markup).match(/law:ok:101:[0-9a-z]+/)![0];
    await handleUpdate(cb('lr:0')); // tugmani qayta bosish adminga ikkinchi xabar yubormaydi
    await handleUpdate(cb('la:oila'));
    expect(applications()).toHaveLength(1);
    expect(lawyers.get(user.id)).toMatchObject({ status: 'pending', area: 'mehnat' });
    await handleUpdate(cb(ok)); // admin emas — o'zini tasdiqlay olmaydi
    expect(lawyers.get(user.id)?.status).toBe('pending');
    await handleUpdate(cb(ok, admin));
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(1);
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    await handleUpdate(cb(ok, admin)); // ikkinchi bosish: advokatga yana xabar bormaydi
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(1);
  });

  it("tasdiqlangan advokat /advokat ni qayta bossa ro'yxatdan tushmaydi; admin ro'yxatdan chiqara oladi", async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    const ok = JSON.stringify(applications()[0].body.reply_markup).match(/law:ok:101:[0-9a-z]+/)![0];
    await handleUpdate(cb(ok, admin));
    const edited = [...sent].reverse().find((s) => s.method === 'editMessageText')!;
    expect(JSON.stringify(edited.body.reply_markup)).toContain('law:off:101');
    await handleUpdate(msg({ text: '/advokat' }));
    expect(lastText()).toContain("allaqachon");
    await handleUpdate(cb('la:oila')); // eski xabardagi yo'nalish tugmasi
    await handleUpdate(cb('lr:3'));
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', area: 'mehnat', region: 'R0' });
    expect(applications()).toHaveLength(1);
    await handleUpdate(cb(ok.replace('law:ok', 'law:off'))); // admin emas
    expect(lawyers.get(user.id)?.status).toBe('approved');
    await handleUpdate(cb(ok.replace('law:ok', 'law:off'), admin));
    expect(lawyers.get(user.id)?.status).toBe('rejected');
    expect(toldLawyer("ro'yxatidan chiqarildingiz")).toBe(1);
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    await handleUpdate(cb(ok, admin)); // oddiy "Tasdiqlash" rad etilgan arizani qaytarmaydi
    expect(lawyers.get(user.id)?.status).toBe('rejected');
    const rejected = [...sent].reverse().find((s) => s.method === 'editMessageText')!;
    expect(JSON.stringify(rejected.body.reply_markup)).toContain('law:re:101');
    await handleUpdate(cb(ok.replace('law:ok', 'law:re'), admin)); // xatoni tuzatish: qayta tasdiqlash — sovg'a ikkinchi marta aytilmaydi
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(2);
  });

  it('eski arizadagi tugma boshqa arizani tasdiqlamaydi', async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    await handleUpdate(cb(`law:ok:${user.id}:zz`, admin));
    expect(lawyers.get(user.id)?.status).toBe('pending');
    expect(lastText()).toContain('eski ariza');
    await handleUpdate(cb(`law:ok:${user.id}`, admin)); // oldingi versiyadagi belgisiz tugma
    expect(lawyers.get(user.id)?.status).toBe('pending');
  });

  it("admin: /admin → Advokatlar ro'yxati va /advokat <id> — arizalar tugmalari bilan qayta chiqadi", async () => {
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    sent.length = 0;
    await handleUpdate(cb('adm:law')); // admin emas
    expect(sent.filter((s) => s.method === 'sendMessage')).toHaveLength(0);
    await handleUpdate(cb('adm:law', admin));
    expect(applications()).toHaveLength(1);
    expect(JSON.stringify(applications()[0].body.reply_markup)).toMatch(/law:ok:101:[0-9a-z]+/);
    sent.length = 0;
    await handleUpdate(msg({ text: `/advokat ${user.id}` }, admin));
    expect(applications()).toHaveLength(1);
    await handleUpdate(msg({ text: '/advokat 555' }, admin));
    expect(lastText()).toContain('topilmadi');
    sent.length = 0;
    await handleUpdate(msg({ text: `/advokat ${user.id}` })); // admin emas: o'z arizasi holati, boshqa hech narsa
    expect(applications()).toHaveLength(0);
    expect(lastText()).toContain("ko'rib chiqilmoqda");
  });

  it("advokat so'rovi: yo'nalishi bilan adminga bir marta boradi", async () => {
    const requests = () => sent.filter((s) => s.body.chat_id === 900 && String(s.body.text).includes("Advokat so'rovi"));
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    expect(requests()).toHaveLength(1);
    expect(requests()[0].body.text).toContain("Yo'nalish: Mehnat");
    expect(lastText()).toContain('qabul qilindi');
    await handleUpdate(cb('need:oila'));
    await handleUpdate(cb('need'));
    expect(requests()).toHaveLength(1);
    expect(lastText()).toContain('bizda bor');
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
