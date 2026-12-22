import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

// Telegram va baza o'rniga xotiradagi soxta nusxalar: bot mantiqi haqiqiy xizmatlarsiz tekshiriladi
const sent: { method: string; body: Record<string, any> }[] = [];
const db = {
  accounts: new Map<number, Record<string, any>>(),
  payments: new Map<string, Record<string, any>>(),
  receipts: new Set<string>(),
  admins: [900] as number[],
  /** Hisobni o'qish: 'hang' — baza osilib qolgan, 'fail' — kvota tugagan (xato) */
  accountMode: 'ok' as 'ok' | 'hang' | 'fail',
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
  // Rasm va hujjatlar JPEG belgisi bilan boshlanadi: chek fayl tarkibi bo'yicha tekshiriladi (ovozli xabarlar — V… — oddiy baytlar)
  tgDownload: vi.fn(async (fileId: string) => {
    const bytes = new TextEncoder().encode('bytes-of-' + fileId);
    return fileId.startsWith('V') ? bytes : Uint8Array.of(0xff, 0xd8, 0xff, ...bytes);
  }),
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
// Advokatlar: bazasiz, xotirada. Qoidalar haqiqiy moduldagidek (ular tests/server-logic.test.ts va tests/lawyers-verify.test.ts da haqiqiy kod bilan tekshiriladi).
const lawyers = new Map<number, Record<string, any>>();
// Soxta reyestr: telefon (9 xonali) yoki to'liq ism bo'yicha topiladigan, litsenziyasi faol yozuvlar
const registry = { byPhone: new Map<string, Record<string, any>>(), byName: new Map<string, { reg: Record<string, any>; phone: string }>() };
const regOf = (id: number, name: string, extra: Record<string, any> = {}) => ({ id, name, fullName: `${name} Anvar o'g'li`, licNumber: `00${id}`, since: '2015-03-05', licType: null, firm: null, region: null, district: null, phoneMatch: true, at: 1, ...extra });
const nine = (p: string) => p.replace(/\D/g, '').slice(-9);
const verifyCalls = { phone: [] as string[], name: [] as string[] };
/** Tekshiruv tugadi: Telegram raqami va ism kutish belgisi o'chiriladi */
const settle = (l: Record<string, any>) => (delete l.phone, delete l.nameUntil, l);
/**
 * Admin hech qachon qaror chiqarmagan, reyestr bo'yicha tasdiqlangan kutayotgan ariza tasdiq kutmaydi — darhol ro'yxatga qo'shiladi
 * (hozir yuborilgani ham, eski tartibdan qolib, endi tasdiqlangani ham)
 */
const autoApprove = (l: Record<string, any> | undefined) => {
  if (!l || l.status !== 'pending' || l.decided || l.verified !== true || !l.reg) return null;
  const gifted = !l.gift;
  Object.assign(l, { status: 'approved', gift: true, wasListed: true });
  return { doc: l, notify: true, auto: true, gifted };
};
vi.mock('../src/server/lawyers.js', async (orig) => {
  // Ism qoidalari haqiqiy moduldan: admin xabaridagi «ismi oddiy emas» belgisi, ro'yxatdagi ism va kim ko'rinishi aynan shularga tayanadi
  const real = await orig<typeof import('../src/server/lawyers')>();
  const draftOf = (tgId: number, who?: { name: string; username: string | null }) =>
    lawyers.get(tgId) ?? (lawyers.set(tgId, { tgId, name: real.publicName(who?.name), username: who?.username, status: 'draft' }), lawyers.get(tgId)!);
  const confirm = (l: Record<string, any>, reg: Record<string, any>) => settle(Object.assign(l, { reg, verified: true, name: reg.name }));
  return {
    plainName: real.plainName,
    publicName: real.publicName,
    showable: real.showable,
    REAPPLY_MS: real.REAPPLY_MS,
    lawyerStatus: async (tgId: number) => lawyers.get(tgId)?.status,
    awaitsName: async (tgId: number) => (lawyers.get(tgId)?.nameUntil ?? 0) > Date.now(),
    verifyByPhone: async (tgId: number, who: { name: string; username: string | null }, phone: string) => {
      verifyCalls.phone.push(phone);
      if (lawyers.get(tgId)?.verified) return { kind: 'verified', doc: lawyers.get(tgId), listed: lawyers.get(tgId)!.status === 'approved' };
      const l = draftOf(tgId, who);
      const reg = registry.byPhone.get(nine(phone));
      if (reg) return { kind: 'verified', doc: confirm(l, reg), listed: l.status === 'approved', fresh: true };
      Object.assign(l, { phone: nine(phone), nameUntil: Date.now() + 15 * 60_000 });
      return { kind: 'ask_name' };
    },
    verifyByName: async (tgId: number, text: string) => {
      verifyCalls.name.push(text);
      const l = lawyers.get(tgId);
      if (!l || !(l.nameUntil > Date.now())) return { kind: 'bad' };
      const hit = registry.byName.get(text);
      // «Topilmadi» — yakuniy javob: kutish tugaydi va raqam o'chadi (keyingi oddiy gap yana ism deb olinmasin)
      if (!hit) return (settle(l), { kind: 'not_found' });
      // Ism bo'yicha topildi: telefon boshqa yoki (teng bo'lsa ham) yagonaligi isbotlanmagan — raqam admin qaroriga qadar qoladi, avtomatik tasdiq yo'q
      const sameNumber = hit.phone === l.phone;
      delete l.nameUntil;
      l.reg = { ...hit.reg, phoneMatch: false, ...(sameNumber ? { sameNumber } : {}) };
      return { kind: 'mismatch', doc: l, listed: l.status === 'approved', masked: sameNumber ? null : '+998 ** *** ** 67' };
    },
    unverifiedLawyers: async () => [...lawyers.values()].filter((l) => l.status === 'approved' && l.verified !== true),
    markNoticed: async (tgId: number) => void Object.assign(lawyers.get(tgId) ?? {}, { noticeAt: Date.now() }),
    startLawyer: async (tgId: number, name: string, username: string, area: string) => {
      const cur = lawyers.get(tgId);
      if (cur?.status === 'approved' || cur?.status === 'pending') return cur.status;
      if (cur?.status === 'rejected' && !cur.canReapply) return 'wait';
      if (!cur?.reg) return 'verify'; // reyestr tekshiruvisiz yo'nalish tanlab bo'lmaydi
      // Tasdiqlangan ism reyestrdan: Telegram ismi uning ustiga yozilmaydi. Avvalgi qaror belgisi (decided) va sovg'a saqlanadi
      lawyers.set(tgId, { ...cur, tgId, name: cur.verified ? cur.name : name, username, area, status: 'draft' });
      return 'ok';
    },
    // Reyestr tasdiqlagan, birinchi marta topshirgan advokat darhol ro'yxatda; telefoni mos kelmagan yoki admin avval qaror chiqargan — ariza tekshiruvga boradi
    joinLawyer: async (tgId: number, i: number) => {
      const l = lawyers.get(tgId);
      if (!l || (l.status === 'draft' && !l.reg)) return null;
      const sent = l.status === 'draft';
      if (sent) Object.assign(l, { region: `R${i}`, status: 'pending', submittedAt: 1_800_000_000_000 + i });
      return autoApprove(l) ?? { doc: l, notify: sent, auto: false, gifted: false };
    },
    finishPendingJoin: async (tgId: number) => autoApprove(lawyers.get(tgId)),
    getLawyer: async (tgId: number) => lawyers.get(tgId),
    adminLawyers: async () => [...lawyers.values()].filter((l) => l.status === 'pending' || l.status === 'approved'),
    decideLawyer: async (tgId: number, action: 'ok' | 'no' | 'off' | 're' | 'vf' | 'un', stamp?: number) => {
      const l = lawyers.get(tgId);
      if (!l) return null;
      if (l.submittedAt !== undefined && l.submittedAt !== stamp) return { doc: l, changed: false, gifted: false, stale: true };
      const open = l.status === 'approved' && !!l.reg && l.verified !== true;
      // Reyestr yozuvisiz qaytarish (re) — faqat avval ro'yxatda bo'lganga
      const allowed = action === 'off' ? l.status === 'approved' : action === 're' ? l.status === 'rejected' && (!!l.reg || !!l.wasListed) : action === 'vf' || action === 'un' ? open : l.status === 'pending' && (!!l.reg || action === 'no');
      if (!allowed) return { doc: l, changed: false, gifted: false };
      const approve = action === 'ok' || action === 're';
      // Admin qaror chiqardi — tekshiruv tugadi; reyestr yozuvi bor ariza tasdiqlansa, ism reyestrdan olinadi
      settle(l);
      // Admin «yo'q» dedi: telefon bilan isbotlanmagan yozuv hujjatda qolmaydi (belgi ham)
      if (action === 'un' || ((action === 'no' || action === 'off') && l.reg?.phoneMatch === false)) {
        if (l.verified && l.name === l.reg.name) l.name = 'Advokat';
        delete l.reg;
        delete l.verified;
      } else if (l.reg && (approve || action === 'vf')) Object.assign(l, { verified: true, name: l.reg.name });
      if (action === 'vf' || action === 'un') return { doc: l, changed: true, gifted: false };
      l.status = approve ? 'approved' : 'rejected';
      l.decided = true;
      l.decidedAt = Date.now();
      if (approve) l.wasListed = true;
      const gifted = approve && !l.gift;
      if (gifted) l.gift = true;
      // Ro'yxatdan chiqarilganda sovg'a oyi qaytarib olinadi (sovg'a oyi o'tib bo'lgan bo'lsa — yo'q); qayta tasdiqlansa qaytadi
      const giftRevoked = action === 'off' && !!l.gift && !l.giftOver && !l.giftGone;
      l.giftGone = approve ? false : giftRevoked || !!l.giftGone;
      return { doc: l, changed: true, gifted, ...(giftRevoked ? { giftRevoked } : {}) };
    },
  };
});
// Fuqaro so'rovlari oqimi (advokat tanlash, xabar tarqatish, kontakt almashish) — alohida modul; bu yerda bot uni qanday chaqirishi tekshiriladi.
// Tugma formati shartnomadagidek (src/server/lead-flow.ts).
vi.mock('../src/server/lead-flow.js', () => ({
  LEAD_CB: { take: (id: string) => `ld:t:${id}`, more: (id: string) => `ld:m:${id}` },
  LEAD_CB_RE: /^ld:(t|m):([a-z0-9]{10})$/,
  CABINET_URL: 'https://example.test/?v=test&open=cabinet',
  submitLead: vi.fn(),
  acceptLead: vi.fn(),
  resendLead: vi.fn(),
  offerWaiting: vi.fn(),
}));
// Ma'lumot qatlami haqiqiy (to'liq oqim sinovi shuni ishlatadi); faqat «fuqaroning ochiq so'rovi bormi» degan savol soxta.
// LEAD_BATCH ataylab haqiqiysidan bitta ko'p: bot matnidagi son shu sozlamadan olinishini ko'rsatadi (matnga yozib qo'yilsa sinov yiqiladi).
vi.mock('../src/server/leads.js', async (orig) => {
  const real = await orig<typeof import('../src/server/leads')>();
  return { ...real, LEAD_BATCH: real.LEAD_BATCH + 1, openLeadOf: vi.fn() };
});
// Ovozni matnga aylantirish xizmati (ovozli tavsif uchun)
vi.mock('../src/server/speech.js', () => ({ transcribe: vi.fn() }));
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
  budget: vi.fn(async () => true),
  voiceByteLimit: (mime?: string) => (/ogg|opus/i.test(mime ?? 'audio/ogg') ? 1_000_000 : 1_600_000),
}));
// Fuqaroning hududi kutilayotgan tavsif bilan bitta hujjatda turadi (accounts/<id>): bot uni shu soxta bazadan o'qiydi, yozuv ham shu yerga
// tushadi (kutish bilan bitta tranzaksiyada — store.ts orqali emas)
vi.mock('../src/server/store.js', () => ({ recordEvent: vi.fn(async () => {}), countAccounts: vi.fn(async () => 0), markLawyerLead: vi.fn(async (id: number) => void db.accounts.set(id, { ...db.accounts.get(id), lawyerLead: true })), setAccountRole: vi.fn(async (id: number, role: string) => void db.accounts.set(id, { ...db.accounts.get(id), role })), upsertAccount: vi.fn(async () => ({ isNew: true, stored: true })), incrementWindow: vi.fn(async () => 1), getDb: vi.fn(async () => null), dbHealthy: () => true, toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10) }));
vi.mock('../src/server/billing.js', async (orig) => {
  const real = await orig<typeof import('../src/server/billing')>();
  let n = 0;
  return {
    ...real,
    adminIds: async () => db.admins,
    getAccount: async (id: number) => (db.accountMode === 'hang' ? new Promise(() => {}) : db.accountMode === 'fail' ? Promise.reject(new Error('8 RESOURCE_EXHAUSTED')) : db.accounts.get(id)),
    // Kutilayotgan fayllar va tugma bosilganda faylni olish — haqiqiy qoidalar (withFile, claimFile) bilan, xotiradagi hisobda
    keepPendingFile: async (id: number, f: any) => {
      const acc = db.accounts.get(id) ?? {};
      db.accounts.set(id, { ...acc, pendingFile: f, pendingFiles: real.withFile(acc.pendingFiles, f) });
    },
    takePendingFile: async (id: number, uid?: string) => {
      const c = real.claimFile(db.accounts.get(id) as never, uid);
      if (c.patch) db.accounts.set(id, { ...db.accounts.get(id), ...c.patch });
      return c.file;
    },
    openPayment: async (acc: any) => (acc?.pendingPayment && db.payments.get(acc.pendingPayment)?.status === 'pending' ? acc.pendingPayment : null),
    setAwaiting: async (id: number, on: boolean) => void db.accounts.set(id, { ...db.accounts.get(id), awaitingReceipt: on ? Date.now() : null }),
    claimAdmin: async (code: string, id: number) => (code === 'a'.repeat(24) ? (db.admins.push(id), true) : false),
    createPayment: async (p: any) => {
      // Haqiqiy createPayment kabi: bir odamdan bir vaqtda bitta tekshirilmagan chek
      const open = db.accounts.get(p.tgId)?.pendingPayment;
      if (open && db.payments.get(open)?.status === 'pending') return { ok: false, reason: 'pending' };
      if (p.keys.some((k: string) => db.receipts.has(k))) return { ok: false, reason: 'duplicate' };
      p.keys.forEach((k: string) => db.receipts.add(k));
      const payment = { id: String(++n).padStart(12, '0'), tgId: p.tgId, name: p.name, username: p.username, amount: p.amount ?? real.SUB_PRICE, discount: p.discount || undefined, status: 'pending', fileId: p.fileId, isPhoto: p.isPhoto, createdAt: Date.now() };
      db.payments.set(payment.id, payment);
      db.accounts.set(p.tgId, { ...db.accounts.get(p.tgId), awaitingReceipt: null, pendingPayment: payment.id });
      return { ok: true, payment };
    },
    decidePayment: async (id: string, approve: boolean, adminId: number) => {
      const p = db.payments.get(id);
      if (!p) return null;
      if (p.status !== 'pending') return { payment: p, changed: false };
      Object.assign(p, { status: approve ? 'approved' : 'rejected', decidedBy: adminId });
      db.accounts.set(p.tgId, { ...db.accounts.get(p.tgId), pendingPayment: null, ...(approve ? {} : { awaitingReceipt: Date.now() }) });
      if (!approve) return { payment: p, changed: true };
      const proUntil = real.extendUntil(db.accounts.get(p.tgId)?.proUntil, Date.now());
      db.accounts.set(p.tgId, { ...db.accounts.get(p.tgId), plan: 'pro', proUntil });
      return { payment: p, changed: true, proUntil };
    },
    pendingPayments: async () => [...db.payments.values()].filter((p) => p.status === 'pending'),
    billingSummary: async () => ({ pending: 1, subscribers: 0, revenue14d: 0, paid14d: 0, registered: 2, recent: [] }),
  };
});

const { handleUpdate, parseDecision, subscriptionText, accountText, resetRate } = await import('../src/server/bot');
const { resetBotLang, pickLang } = await import('../src/server/bot-lang');
const store = await import('../src/server/store.js');
const flow = await import('../src/server/lead-flow.js');
const leads = await import('../src/server/leads.js');
const speech = await import('../src/server/speech.js');
const { extendUntil, isPro, awaiting, contentKey, fileKey } = await import('../src/server/billing');

type U = { id: number; first_name: string; username?: string };
const user: U = { id: 101, first_name: 'Nodira', username: 'nodira' };
const msg = (extra: Record<string, any>, from: U = user) => ({ message: { message_id: 1, chat: { id: from.id, type: 'private' }, from, ...extra } });
const cb = (data: string, from: U = user) => ({ callback_query: { id: 'c1', from, data, message: { message_id: 7, chat: { id: from.id, type: 'private' } } } });
const lastText = () => [...sent].reverse().find((s) => s.method === 'sendMessage')?.body.text as string;

beforeEach(() => {
  resetBotLang();
  resetRate(); // tezlik chegarasi (bir odamdan daqiqasiga 20 ta yangilanish) sinovdan sinovga o'tmasin
  sent.length = 0;
  chat.text.length = 0;
  chat.voice.length = 0;
  chat.docs.length = 0;
  chat.reset = 0;
  db.accounts.clear();
  db.payments.clear();
  db.receipts.clear();
  db.admins = [900];
  db.accountMode = 'ok';
  statsCalls.n = 0;
  statsCalls.fail = false;
  lawyers.clear();
  registry.byPhone.clear();
  registry.byName.clear();
  verifyCalls.phone.length = 0;
  verifyCalls.name.length = 0;
  fdb.docs.clear();
  vi.mocked(store.getDb).mockResolvedValue(null);
  vi.mocked(store.recordEvent).mockClear();
  vi.mocked(flow.submitLead).mockReset().mockResolvedValue({ lead: {} as never, sent: 3, fresh: true });
  vi.mocked(flow.acceptLead).mockReset().mockResolvedValue({ result: 'ok' });
  vi.mocked(flow.resendLead).mockReset().mockResolvedValue({ lead: {} as never, sent: 3 });
  vi.mocked(flow.offerWaiting).mockReset().mockResolvedValue(0);
  vi.mocked(leads.openLeadOf).mockReset().mockResolvedValue(undefined);
  vi.mocked(speech.transcribe).mockReset().mockResolvedValue({ text: '' });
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
  it('chek 7 kun ichida kutiladi (pulni bir-ikki kundan keyin o‘tkazgan odamning cheki ham chek deb so‘raladi)', () => {
    expect(awaiting(Date.now() - 3_600_000)).toBe(true);
    expect(awaiting(Date.now() - 49 * 3_600_000)).toBe(true);
    expect(awaiting(Date.now() - 8 * 24 * 3_600_000)).toBe(false);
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
  /** Telegram'ning «raqamni yuborish» tugmasi: kontakt yuboruvchining o'zi (yoki owner — boshqa odamning kontakt kartasi) */
  const contact = (phone: string, from: U = user, owner = from.id) => msg({ contact: { phone_number: phone, user_id: owner, first_name: from.first_name } }, from);
  /** Raqam reyestr bilan solishtirildi va tasdiqlandi: qoralama reyestrdagi ism bilan (yo'nalish va hudud hali tanlanmagan) */
  const verifiedDraft = (u: U = user, name = 'Karimova Nodira') => lawyers.set(u.id, { tgId: u.id, name, username: u.username, status: 'draft', reg: regOf(7000 + u.id, name), verified: true });
  const markup = (m: { body: Record<string, any> } | undefined) => JSON.stringify(m?.body.reply_markup ?? '');
  const toUser = (id = user.id) => sent.filter((s) => s.method === 'sendMessage' && s.body.chat_id === id);

  it("advokat ro'yxati: reyestr tekshiruvi → yo'nalish → hudud → darhol ro'yxatda va PRO sovg'a; adminga faqat xabar", async () => {
    await handleUpdate(cb('lawyer:join'));
    // Tekshiruvsiz yo'nalish ham, hudud ham yo'q: avval raqam so'raladi (Telegram'ning o'z tugmasi)
    expect(toUser().some((m) => markup(m).includes('"request_contact":true'))).toBe(true);
    expect(sent.some((s) => markup(s).includes('la:mehnat'))).toBe(false);
    await handleUpdate(cb('la:mehnat')); // eski xabardagi yo'nalish tugmasi ham tekshiruvni chetlab o'tmaydi
    expect(lastText()).toContain('e-advokat.uz');
    await handleUpdate(cb('lr:0'));
    expect(lastText()).toContain('Qaytadan boshlang');
    expect(lawyers.get(user.id)).toBeUndefined();
    // Raqam reyestrda bor: ism reyestrdan olinadi, raqam saqlanmaydi; javob pastdagi tugmani olib tashlaydi, keyin yo'nalish so'raladi
    registry.byPhone.set('901234567', regOf(55, 'Karimova Nodira', { firm: '«Adolat» advokatlik byurosi' }));
    sent.length = 0;
    await handleUpdate(contact('+998 90 123 45 67'));
    expect(verifyCalls.phone).toEqual(['+998 90 123 45 67']);
    expect(lawyers.get(user.id)).toMatchObject({ verified: true, name: 'Karimova Nodira', reg: { id: 55 } });
    expect(lawyers.get(user.id)?.phone).toBeUndefined();
    expect(toUser()[0].body.text).toContain("reyestrida topildingiz");
    expect(toUser()[0].body.reply_markup).toEqual({ remove_keyboard: true });
    expect(markup(toUser().at(-1))).toContain('la:mehnat');
    expect(chat.text).toHaveLength(0);
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    // Admin tasdig'i kutilmaydi; Telegram ismi reyestrdagi ism ustiga yozilmaydi
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', area: 'mehnat', name: 'Karimova Nodira' });
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(1);
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    // Advokatga: so'rovlar qayerga kelishi aytiladi va kabinet tugmasi bor
    const welcome = sent.find((s) => s.body.chat_id === user.id && String(s.body.text).includes("ro'yxatiga qo'shildingiz"))!;
    expect(welcome.body.text).toContain('Mijozlar sizga Davo ichida yozadi');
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
    verifiedDraft();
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
    // Sovg'a qilingan PRO oyi ham shu qarorda to'xtaydi (decideLawyer: giftRevoked) — advokatga shu xabarning o'zida aytiladi
    expect(toldLawyer("Siz Davo advokatlar ro'yxatidan chiqarildingiz. Sovg'a qilingan PRO oyi ham to'xtatildi. Savol bo'lsa: /murojaat")).toBe(1);
    expect(sent.find((s) => String(s.body.text).includes("ro'yxatidan chiqarildingiz"))!.body.reply_markup).toBeUndefined(); // chiqarilganga kabinet tugmasi yo'q
    const rejected = [...sent].reverse().find((s) => s.method === 'editMessageText')!;
    expect(JSON.stringify(rejected.body.reply_markup)).toContain('law:re:101');
    await handleUpdate(cb(off.replace('law:off', 'law:ok'), admin)); // oddiy "Tasdiqlash" chiqarilgan advokatni qaytarmaydi
    expect(lawyers.get(user.id)?.status).toBe('rejected');
    await handleUpdate(cb(off.replace('law:off', 'law:re'), admin)); // xatoni tuzatish: qayta tasdiqlash — sovg'a ikkinchi marta aytilmaydi
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(toldLawyer('1 oylik Davo PRO')).toBe(1);
    expect(toldLawyer("ro'yxatiga qo'shildingiz")).toBe(2);
    // Sovg'a oyi allaqachon o'tib bo'lgan advokat chiqarilsa, PRO haqida hech narsa aytilmaydi: undan hech narsa olinmadi
    lawyers.get(user.id)!.giftOver = true;
    await handleUpdate(cb(off, admin));
    expect([...sent].reverse().find((s) => s.body.chat_id === user.id)!.body.text).toBe("Siz Davo advokatlar ro'yxatidan chiqarildingiz. Savol bo'lsa: /murojaat");
  });

  it("ro'yxatdan chiqarilgan advokat o'zi qaytib qo'shila olmaydi: qayta arizasi admin tasdig'ini kutadi", async () => {
    verifiedDraft();
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    const off = JSON.stringify(applications()[0].body.reply_markup).match(/law:off:101:[0-9a-z]+/)![0];
    await handleUpdate(cb(off, admin));
    await handleUpdate(cb('la:oila')); // hali kutish muddati o'tmagan
    expect(lastText()).toContain('Bir sutkadan keyin');
    Object.assign(lawyers.get(user.id)!, { canReapply: true, decidedAt: Date.now() - 2 * 86_400_000 }); // sutka o'tdi
    await handleUpdate(cb('la:oila'));
    await handleUpdate(cb('lr:1'));
    expect(lawyers.get(user.id)).toMatchObject({ status: 'pending', area: 'oila' });
    expect(lastText()).toContain('Tekshirilgach');
    expect(applications()).toHaveLength(2);
    await handleUpdate(msg({ text: '/advokat' })); // qaytib kelsa ham o'zi qo'shilmaydi: bu arizaga admin avval qaror chiqargan
    expect(lastText()).toContain("ko'rib chiqilmoqda");
    expect(lawyers.get(user.id)?.status).toBe('pending');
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
    verifiedDraft();
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    await handleUpdate(cb(`law:off:${user.id}:zz`, admin));
    expect(lawyers.get(user.id)?.status).toBe('approved');
    expect(lastText()).toContain('eski tugma');
    await handleUpdate(cb(`law:off:${user.id}`, admin)); // oldingi versiyadagi belgisiz tugma
    expect(lawyers.get(user.id)?.status).toBe('approved');
  });

  it("eski tartibdan qolgan «ko'rib chiqilmoqda» ariza: qaytib kelgan advokatdan (/advokat, /kabinet yoki eski tugma) avval raqam so'raladi, tasdiqlansa — darhol ro'yxatda", async () => {
    const comebacks = [(u: U) => msg({ text: '/advokat' }, u), (u: U) => msg({ text: '/kabinet' }, u), (u: U) => cb('la:mehnat', u), (u: U) => cb('lr:3', u)];
    for (const [i, comeback] of comebacks.entries()) {
      const old: U = { id: 500 + i, first_name: 'Eski', username: `eski_${i}` };
      lawyers.set(old.id, { tgId: old.id, name: 'Eski', username: old.username, area: 'oila', region: 'Buxoro', status: 'pending', submittedAt: 1_800_000_000_000 });
      sent.length = 0;
      await handleUpdate(comeback(old));
      // Tekshiruvsiz ariza o'zicha ro'yxatga o'tmaydi va «ko'rib chiqilmoqda» deb aldanmaydi: raqam tugmasi keladi
      expect(lawyers.get(old.id)).toMatchObject({ status: 'pending', area: 'oila', region: 'Buxoro' });
      expect(toUser(old.id)).toHaveLength(1);
      expect(markup(toUser(old.id)[0])).toContain('"request_contact":true');
      expect(applications()).toHaveLength(0);
      // Raqam reyestrda: yo'nalish va hudud qayta so'ralmaydi — darhol ro'yxatda, ismi reyestrdagidek
      registry.byPhone.set(`93000000${i}`, regOf(60 + i, `Eshonqulov Bahrom${'abcd'[i]}`));
      sent.length = 0;
      await handleUpdate(contact(`+99893000000${i}`, old));
      expect(lawyers.get(old.id)).toMatchObject({ status: 'approved', area: 'oila', region: 'Buxoro', verified: true, name: `Eshonqulov Bahrom${'abcd'[i]}` });
      const told = toUser(old.id);
      expect(told).toHaveLength(2);
      expect(told[0].body.reply_markup).toEqual({ remove_keyboard: true });
      expect(told[1].body.text).toContain("ro'yxatiga qo'shildingiz");
      expect(told[1].body.text).toContain('1 oylik Davo PRO');
      expect(told[1].body.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://example.test/?v=test&open=cabinet');
      // Adminlarga — avtomatik qo'shilgandagi kabi xabar: «tasdiqlash» emas, «chiqarish» tugmasi bilan
      expect(applications()).toHaveLength(1);
      expect(applications()[0].body.text).toContain("o'zi qo'shildi");
      expect(JSON.stringify(applications()[0].body.reply_markup)).toContain(`law:off:${old.id}:`);
      expect(flow.offerWaiting).toHaveBeenLastCalledWith(old.id);
    }
  });

  it("ro'yxatga qo'shilgan advokatga kutib turgan so'rovlar yuboriladi; admin qarori advokatning o'zi tanlagan tilda boradi", async () => {
    vi.mocked(store.getDb).mockResolvedValue(fdb as never);
    vi.mocked(flow.offerWaiting).mockResolvedValue(2);
    verifiedDraft();
    await handleUpdate(cb('la:mehnat'));
    await handleUpdate(cb('lr:0'));
    expect(vi.mocked(flow.offerWaiting).mock.calls).toEqual([[user.id]]);
    expect(lastText()).toContain("1 oylik Davo PRO sovg'a qilindi.\n\nSizni 2 ta so'rov kutyapti — yuqoridagi xabarlarga qarang.");
    const off = JSON.stringify(applications()[0].body.reply_markup).match(/law:off:101:[0-9a-z]+/)![0];
    // Advokat rus tilini tanlagan; hisobdagi `lang` — eski qiymat (Telegram ilovasi tilidan olingan), unga qaralmaydi
    fdb.docs.set('accounts/101', { langPick: 'ru', lang: 'en' });
    await handleUpdate(cb(off, admin));
    expect(toldLawyer('Вы исключены из списка адвокатов Davo. Подаренный месяц PRO тоже отключён. Вопросы: /murojaat')).toBe(1);
    expect(flow.offerWaiting).toHaveBeenCalledTimes(1); // ro'yxatdan chiqarilganga so'rov taklif qilinmaydi
    vi.mocked(flow.offerWaiting).mockResolvedValue(1);
    await handleUpdate(cb(off.replace('law:off', 'law:re'), admin));
    const back = [...sent].reverse().find((s) => s.body.chat_id === user.id)!;
    expect(back.body.text).toBe('Вы добавлены в список адвокатов Davo ✅ Клиенты будут писать вам в Davo: о сообщениях и запросах скажет этот бот, всё хранится в вашем кабинете.\n\nВас ждёт 1 запрос — смотрите сообщения выше.');
    expect(back.body.reply_markup.inline_keyboard[0][0].text).toBe('🗂 Кабинет');
    expect(flow.offerWaiting).toHaveBeenCalledTimes(2);
  });

  it("taklif xabari ham taklif qilgan odamning o'zi tanlagan tilida boradi; tanlamagan bo'lsa — o'zbekcha", async () => {
    vi.mocked(store.getDb).mockResolvedValue(fdb as never);
    db.accounts.set(user.id, { refChecked: true, lang: 'en' }); // eski yozuv: til Telegram ilovasidan olingan, tanlov emas
    await handleUpdate(msg({ text: `/start ref_${user.id}` }, { id: 211, first_name: 'D211' }));
    expect(sent.find((s) => s.body.chat_id === user.id)!.body.text).toBe("✅ Do'stingiz qo'shildi: 1 / 3.");
    fdb.docs.set(`accounts/${user.id}`, { langPick: 'ru', lang: 'en' });
    sent.length = 0;
    await handleUpdate(msg({ text: `/start ref_${user.id}` }, { id: 212, first_name: 'D212' }));
    expect(sent.find((s) => s.body.chat_id === user.id)!.body.text).toBe('✅ Ваш друг присоединился: 2 / 3.');
  });

  it("havola bilan kelgan advokat tilni birinchi xabarning o'zida almashtiradi: yo'nalish savoli yangi tilda qayta yuboriladi", async () => {
    const langKeys = (m: { body: Record<string, any> }) => m.body.reply_markup.inline_keyboard.at(-1).map((b: any) => b.callback_data);
    await handleUpdate(msg({ text: '/start lawyer' }));
    expect(sent.some((s) => s.method === 'sendPhoto')).toBe(false); // havola salomlashuvni (va undagi til tugmalarini) ko'rsatmaydi
    // Birinchi qadam — raqam tugmasi; bitta xabarda bitta tugmalar to'plami, shuning uchun til tugmalari keyingi qisqa xabarda
    const first = toUser();
    expect(first).toHaveLength(2);
    expect(first[0].body.text).toContain('e-advokat.uz');
    expect(first[0].body.reply_markup.keyboard[0][0]).toMatchObject({ text: '📱 Raqamimni yuborish', request_contact: true });
    expect(langKeys(first[1])).toEqual(['lang:uz:lawyer', 'lang:ru:lawyer', 'lang:en:lawyer']);
    sent.length = 0;
    await handleUpdate(cb('lang:ru:lawyer'));
    const again = sent.filter((s) => s.method === 'sendMessage');
    expect(again).toHaveLength(2); // salomlashuv emas — tekshiruv taklifining o'zi, yangi tilda
    expect(again[0].body.text).toContain('Davo проверяет адвокатов по открытому реестру');
    expect(again[0].body.reply_markup.keyboard[0][0]).toMatchObject({ text: '📱 Отправить мой номер', request_contact: true });
    expect(langKeys(again[1])).toEqual(['lang:uz:lawyer', 'lang:ru:lawyer', 'lang:en:lawyer']);
    // Tekshiruvdan o'tgach yo'nalish savoli ham shu tilda, til tugmalari bilan
    verifiedDraft();
    sent.length = 0;
    await handleUpdate(cb('lang:ru:lawyer'));
    expect(lastText()).toContain('Выберите основное направление');
    expect(markup(sent.at(-1))).toContain('Трудовое');
    expect(langKeys(sent.at(-1)!)).toEqual(['lang:uz:lawyer', 'lang:ru:lawyer', 'lang:en:lawyer']);
    // Username'i yo'q advokat ham birinchi xabarda tilni almashtira oladi
    const plain: U = { id: 77, first_name: 'Ismsiz' };
    await handleUpdate(msg({ text: '/start lawyer' }, plain));
    expect(lastText()).toContain('username kerak');
    await handleUpdate(cb('lang:en:lawyer', plain));
    expect(lastText()).toContain('You need a Telegram username');
    expect(sent[sent.length - 1].body.reply_markup.inline_keyboard).toHaveLength(1);
    expect(langKeys(sent[sent.length - 1])).toEqual(['lang:uz:lawyer', 'lang:ru:lawyer', 'lang:en:lawyer']);
  });

  it("admin: /admin → Advokatlar ro'yxati va /advokat <id> — advokatlar tugmalari bilan qayta chiqadi", async () => {
    verifiedDraft();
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
    // Reyestr tekshiruvisiz kutayotgan (eski) arizada admin buni ko'radi va «Tasdiqlash» tugmasi yo'q — faqat «Rad etish»
    lawyers.set(601, { tgId: 601, name: 'Davo admin ✅', username: 'soxta_adv', area: 'oila', region: 'Buxoro', status: 'pending' });
    lawyers.set(602, { tgId: 602, name: 'Aziz Karimov', username: 'aziz_k', area: 'oila', region: 'Buxoro', status: 'pending', decided: true });
    sent.length = 0;
    for (const id of [601, 602]) await handleUpdate(msg({ text: `/advokat ${id}` }, admin));
    expect(applications().map((a) => String(a.body.text).includes("Reyestr bo'yicha tekshirilmagan"))).toEqual([true, true]);
    expect(applications().map((a) => JSON.stringify(a.body.reply_markup))).toEqual(['{"inline_keyboard":[[{"text":"❌ Rad etish","callback_data":"law:no:601"}]]}', '{"inline_keyboard":[[{"text":"❌ Rad etish","callback_data":"law:no:602"}]]}']);
    // Eski tugma bilan ham tasdiqlab bo'lmaydi
    sent.length = 0;
    await handleUpdate(cb('law:ok:602', admin));
    expect(lawyers.get(602)?.status).toBe('pending');
    expect(sent.some((m) => m.method === 'sendMessage' && String(m.body.text).includes('Reyestr tekshiruvisiz ariza tasdiqlanmaydi'))).toBe(true);
    sent.length = 0;
    await handleUpdate(msg({ text: `/advokat ${user.id}` })); // admin emas: o'z holati, boshqa hech narsa
    expect(applications()).toHaveLength(0);
    expect(lastText()).toContain('allaqachon');
  });

  it("raqam tugmasi: faqat o'z kontakti tekshiriladi; raqam reyestrda yo'q bo'lsa F.I.Sh. so'raladi va u yordamchiga emas, tekshiruvga ketadi", async () => {
    await handleUpdate(msg({ text: '/advokat' }));
    // Boshqa odamning kontakt kartasi: reyestrga so'rov ketmaydi, o'z raqami so'raladi
    sent.length = 0;
    await handleUpdate(contact('+998 90 765 43 21', user, 4444));
    expect(verifyCalls.phone).toEqual([]);
    expect(lastText()).toContain("o'zingizning raqamingizni");
    expect(markup(sent.at(-1))).toContain('"request_contact":true');
    // O'z raqami, reyestrda yo'q: ism so'raladi, raqam shu tekshiruv tugaguncha saqlanadi
    await handleUpdate(contact('998907654321'));
    expect(verifyCalls.phone).toEqual(['998907654321']);
    expect(lastText()).toContain("aniq topib bo'lmadi");
    expect(lawyers.get(user.id)).toMatchObject({ phone: '907654321' });
    // Kutilayotgan paytda savolga o'xshagan matn (raqam yoki «?» bilan) — oddiy savol, ism emas
    await handleUpdate(msg({ text: 'Ishdan 2 oy oldin bo‘shatishdimi?' }));
    expect(chat.text).toEqual(['Ishdan 2 oy oldin bo‘shatishdimi?']);
    expect(verifyCalls.name).toEqual([]);
    // Ism — tekshiruvga, yordamchiga emas
    await handleUpdate(msg({ text: 'Karimova Nodira Anvar qizi' }));
    expect(verifyCalls.name).toEqual(['Karimova Nodira Anvar qizi']);
    expect(chat.text).toHaveLength(1);
    expect(lastText()).toContain('topilmadi');
    // Tekshiruv tugagach (kutish yo'q) xuddi shu ko'rinishdagi matn yana yordamchiga boradi
    delete lawyers.get(user.id)!.nameUntil;
    await handleUpdate(msg({ text: 'Rahmat katta' }));
    expect(verifyCalls.name).toHaveLength(1);
    expect(chat.text).toEqual(['Ishdan 2 oy oldin bo‘shatishdimi?', 'Rahmat katta']);
  });

  it("ro'yxatdagi eski advokat: ism bo'yicha topildi, telefon boshqa — adminga «Reyestr tasdig'i» kartasi; admin tasdiqlasa ism reyestrdan, raqam o'chadi", async () => {
    lawyers.set(user.id, { tgId: user.id, name: 'A.C', username: 'nodira', area: 'oila', region: 'Buxoro', status: 'approved', decided: true, gift: true });
    await handleUpdate(msg({ text: '/advokat' }));
    // Ro'yxatda, lekin ism to'liq emas — yashirin: «ro'yxatdasiz» deyilmaydi, nega tasdiqlash kerakligi aytiladi
    expect(toUser().some((m) => String(m.body.text).includes('allaqachon'))).toBe(false);
    expect(String(toUser().at(-1)?.body.text)).toContain("ko'rinmayapti");
    expect(markup(toUser().at(-1))).toContain('"request_contact":true');
    registry.byName.set('Karimova Nodira Anvar qizi', { reg: regOf(77, 'Karimova Nodira'), phone: '911111111' });
    await handleUpdate(contact('+998901112233'));
    sent.length = 0;
    await handleUpdate(msg({ text: 'Karimova Nodira Anvar qizi' }));
    expect(chat.text).toHaveLength(0);
    // Avtomatik tasdiq yo'q: ism ochiq ma'lumot, uni istalgan odam yozishi mumkin
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', name: 'A.C', phone: '901112233', reg: { id: 77, phoneMatch: false } });
    expect(lawyers.get(user.id)?.verified).toBeUndefined();
    expect(toUser()[0].body.text).toContain('boshqa telefon raqami');
    // Raqam tugmasi qoladi: raqam yoki ism xato ketgan bo'lsa, advokat qayta urina oladi
    expect(toUser()[0].body.text).toContain('raqamingizni qayta yuboring');
    expect(markup(toUser()[0])).toContain('"request_contact":true');
    expect(applications()).toHaveLength(1);
    const card = applications()[0].body;
    expect(card.text).toContain('Telefon mos kelmadi');
    expect(card.text).toContain('+998901112233');
    const vf = JSON.stringify(card.reply_markup).match(/law:vf:101/)![0];
    expect(JSON.stringify(card.reply_markup)).toContain('law:off:101');
    expect(JSON.stringify(card.reply_markup)).toContain('law:un:101'); // yozuvni bekor qilish: ro'yxatdan chiqarmasdan
    await handleUpdate(cb(vf)); // admin emas
    expect(lawyers.get(user.id)?.verified).toBeUndefined();
    sent.length = 0;
    await handleUpdate(cb(vf, admin));
    expect(lawyers.get(user.id)).toMatchObject({ status: 'approved', verified: true, name: 'Karimova Nodira' });
    expect(lawyers.get(user.id)?.phone).toBeUndefined();
    expect(toUser()).toHaveLength(1);
    expect(toUser()[0].body.text).toContain("reyestr bo'yicha tasdiqlandi");
    expect(toUser()[0].body.text).toContain('Karimova Nodira');
    expect(markup(toUser()[0])).toContain('open=cabinet');
    expect(toldLawyer('PRO')).toBe(0); // PRO sovg'asiga tegilmaydi
    // Admin kartasi yangilanadi: endi faqat «chiqarish»; ikkinchi bosish advokatga yana yozmaydi
    expect(JSON.stringify([...sent].reverse().find((x) => x.method === 'editMessageText')!.body.reply_markup)).not.toContain('law:vf');
    await handleUpdate(cb(vf, admin));
    expect(toUser()).toHaveLength(1);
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
    expect(toUser().some((m) => String(m.body.text).includes("reyestri (e-advokat.uz) bo'yicha tekshiradi"))).toBe(true);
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

  it("chek tekshirilayotganda: /obuna va «⭐ Obuna» kartani qayta ko'rsatmaydi, hisob chek raqamini aytadi; qayta yuborilgan chek tahlil qilinmaydi", async () => {
    const admin: U = { id: 900, first_name: 'Admin' };
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'R1', file_unique_id: 'UR1' }] }));
    await handleUpdate(cb('file:pay:UR1'));
    expect(lastText()).toContain('Chek qabul qilindi');
    const id = [...db.payments.keys()][0];
    for (const u of [msg({ text: '/obuna' }), cb('sub'), msg({ text: '/obuna@mydavo_bot' })]) {
      sent.length = 0;
      await handleUpdate(u);
      expect(lastText()).toContain(`Chekingiz (№${id}) tekshirilyapti`);
      expect(lastText()).toContain('/murojaat');
      expect(lastText()).not.toContain('0000 1111 2222 3333');
    }
    for (const u of [msg({ text: '/hisob' }), cb('me')]) {
      await handleUpdate(u);
      expect(lastText()).toContain(`Chek №${id} tekshirilyapti`);
    }
    // Xuddi shu chek yana yuborildi: shartnoma deb tahlil qilinmaydi — so'raladi; 💳 → «tekshirilyapti», ikkinchi to'lov yozilmaydi
    await handleUpdate(msg({ photo: [{ file_id: 'R1', file_unique_id: 'UR1' }] }));
    expect(lastText()).toBe('Bu nima?');
    expect(chat.docs).toEqual([]);
    await handleUpdate(cb('file:pay:UR1'));
    expect(lastText()).toContain(`Chekingiz (№${id}) tekshirilyapti`);
    expect(db.payments.size).toBe(1);
    // Admin tasdiqladi: hisobda chek qatori yo'q, keyingi rasm — tahlil uchun hujjat
    await handleUpdate(cb(`pay:ok:${id}`, admin));
    await handleUpdate(msg({ text: '/hisob' }));
    expect(lastText()).toContain('faol');
    expect(lastText()).not.toContain('tekshirilyapti');
    await handleUpdate(msg({ photo: [{ file_id: 'D9', file_unique_id: 'UD9' }] }));
    expect(chat.docs).toEqual(['D9']);
  });

  it("ikki skrinshot ketma-ket: har savol o'z fayliga tegishli; tugmani ikki marta bosish bitta javob beradi", async () => {
    await handleUpdate(cb('sub'));
    await handleUpdate(msg({ photo: [{ file_id: 'T1', file_unique_id: 'UT1' }] }));
    await handleUpdate(msg({ photo: [{ file_id: 'T2', file_unique_id: 'UT2' }] }));
    const asks = sent.filter((x) => x.body.text === 'Bu nima?').map((x) => JSON.stringify(x.body.reply_markup));
    expect(asks[0]).toContain('"file:pay:UT1"');
    expect(asks[1]).toContain('"file:doc:UT2"');
    sent.length = 0;
    await handleUpdate(cb('file:pay:UT1')); // birinchi savol ostidagi tugma — birinchi fayl
    expect([...db.payments.values()].map((p) => p.fileId)).toEqual(['T1']);
    await handleUpdate(cb('file:pay:UT1')); // ikkinchi (tez) bosish: jim
    expect(sent.filter((x) => x.method === 'sendMessage').map((x) => x.body.text)).toEqual([expect.stringContaining('Chek qabul qilindi')]);
    await handleUpdate(cb('file:doc:UT2'));
    expect(chat.docs).toEqual(['T2']);
    await handleUpdate(cb('file:pay:UNKNOWN1')); // eslab qolinmagan fayl
    expect(lastText()).toBe('Faylni qayta yuboring.');
  });

  it("Obuna bosilganidan 3 kun keyin yuborilgan chek ham so'raladi (shartnoma deb tahlil qilinmaydi)", async () => {
    await handleUpdate(cb('sub'));
    db.accounts.get(101)!.awaitingReceipt -= 3 * 86_400_000;
    await handleUpdate(msg({ photo: [{ file_id: 'L1', file_unique_id: 'UL1' }] }));
    expect(lastText()).toBe('Bu nima?');
    expect(chat.docs).toEqual([]);
  });

  it('buyruqlar @mydavo_bot qo‘shimchasi bilan ham ishlaydi', async () => {
    await handleUpdate(msg({ text: '/obuna@mydavo_bot' }));
    expect(lastText()).toContain('0000 1111 2222 3333');
    await handleUpdate(msg({ text: '/hisob@mydavo_bot' }));
    expect(lastText()).toContain('Hisobingiz');
    await handleUpdate(msg({ text: '/yangi@mydavo_bot' }));
    expect(chat.reset).toBe(1);
    await handleUpdate(msg({ text: '/taklif@mydavo_bot' }));
    expect(lastText()).toContain("do'stni taklif qiling");
    await handleUpdate(msg({ text: '/admin@mydavo_bot' }));
    expect(lastText()).toBe('Bu buyruq faqat admin uchun.');
    expect(sent.some((x) => String(x.body.text).includes("Bunday buyruq yo'q"))).toBe(false);
  });

  it("baza javob bermasa ham hujjat rasmi tahlilga ketadi (ko'pi bilan 2 soniyada); /start dan keyin «Siz kimsiz?» ham chiqadi", async () => {
    db.accountMode = 'fail'; // kvota tugagan: o'qish xato beradi
    await handleUpdate(msg({ photo: [{ file_id: 'Q1', file_unique_id: 'UQ1' }] }));
    expect(chat.docs).toEqual(['Q1']);
    db.accountMode = 'hang'; // baza osilib qolgan
    vi.useFakeTimers();
    try {
      void handleUpdate(msg({ photo: [{ file_id: 'H1', file_unique_id: 'UH1' }] }));
      await vi.advanceTimersByTimeAsync(2100);
      expect(chat.docs).toEqual(['Q1', 'H1']);
      void handleUpdate(msg({ text: '/start' }));
      await vi.advanceTimersByTimeAsync(2100);
      expect(lastText()).toContain('Siz kimsiz?');
    } finally {
      vi.useRealTimers();
    }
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
  /**
   * Hisobida hududi yo'q fuqarodan bot avval hududni so'raydi (shu qadamning o'zi — tests/bot-region.test.ts). Bu bo'limdagi sinovlar
   * tavsif oynasi va undan keyingi qadamlarni tekshiradi: fuqaro savolni «O'tkazib yuborish» bilan o'tadi — oyna avvalgidek keladi.
   */
  const skipRegion = (from: U = user) => handleUpdate(cb('lead:rg:skip', from));

  beforeEach(() => void vi.mocked(store.getDb).mockResolvedValue(fdb as never));

  it("so'rov darhol ketmaydi: avval muammoni yozish so'raladi; bot adminlarga o'zi yozmaydi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    await skipRegion();
    expect(lastText()).toContain("Advokat so'rovi</b> · Mehnat");
    expect(lastText()).toContain('1–3 gap');
    expect(lastText()).toContain('ovozli xabar qilib ayting');
    expect(lastText()).toContain(`${leads.LEAD_BATCH} tagacha mos advokatga`); // son matnga yozib qo'yilmagan: tarqatish sozlamasidan olinadi
    expect(lastText()).toContain("faqat so'rovni qabul qilgan advokat ko'radi");
    expect(lastText()).toContain('Pasport yoki JShShIR raqamini yozmang');
    // So'rov matnidagi kontaktlar yashiriladi (leads.ts, draftLead) — fuqaro buni yozishdan oldin biladi
    expect(lastText()).toContain('Telefon raqami, @username, havola va e-pochta manzili matndan yashiriladi');
    // Uch qator: tavsifsiz yuborish, bekor qilish va til (havola bilan kelgan odam salomlashuvdagi til tugmalarini ko'rmaydi)
    expect(last().body.reply_markup.inline_keyboard).toEqual([
      [{ text: '➡️ Yozmasdan yuborish', callback_data: 'lead:skip:mehnat' }],
      [{ text: '✖️ Bekor qilish', callback_data: 'lead:cancel' }],
      [{ text: "🇺🇿 O'zbekcha", callback_data: 'lang:uz:need' }, { text: '🇷🇺 Русский', callback_data: 'lang:ru:need' }, { text: '🇬🇧 English', callback_data: 'lang:en:need' }],
    ]);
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
    await skipRegion();
    expect(buttons(last())[0].callback_data).toBe('lead:skip:fuqarolik');
    await handleUpdate(cb('need'));
    expect(draft()).toMatchObject({ area: null });
    await skipRegion();
    expect(buttons(last())[0].callback_data).toBe('lead:skip');
    expect(submits()).toHaveLength(0);
  });

  it("keyingi matn — tavsif: submitLead shu matn, yo'nalish va til bilan chaqiriladi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }, await ru(user)));
    await skipRegion();
    expect(lastText()).toContain('1–3 предложениях');
    expect(lastText()).toContain(`до ${leads.LEAD_BATCH} подходящих адвокатов`);
    expect(buttons(last()).slice(0, 2).map((b) => b.text)).toEqual(['➡️ Отправить без описания', '✖️ Отмена']);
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
    await skipRegion();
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

  it("fuqaroga javob: N ta advokatga yuborildi / hali hech kimga yetmadi / ochiq so'rovi bor — bajarilmaydigan va'da berilmaydi", async () => {
    const ask = async (r: { sent: number; fresh: boolean }) => {
      vi.mocked(flow.submitLead).mockResolvedValueOnce({ lead: {} as never, ...r });
      await handleUpdate(cb('need:mehnat'));
      await handleUpdate(msg({ text: QUESTION }));
      return lastText();
    };
    expect(await ask({ sent: 2, fresh: true })).toBe("So'rovingiz 2 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — bot xabar beradi.");
    // «Topilishi bilan xabar beramiz» deyilmaydi: bot fuqaroga faqat advokat so'rovni qabul qilganda yozadi (ilovadagi matn bilan bir xil)
    expect(await ask({ sent: 0, fresh: true })).toBe("So'rovingiz qabul qilindi ✅ Hozircha u hech bir advokatga yetib bormadi. Advokat qabul qilsa, bot sizga xabar beradi.");
    expect(await ask({ sent: 0, fresh: false })).toBe("Sizda ochiq so'rov bor — yangisi yuborilmadi. Advokat uni qabul qilsa, bot sizga xabar beradi.");
    expect(buttons(last())[0].web_app.url).toBe('https://example.test/?v=test');
    // Statistikada faqat yangi so'rovlar sanaladi
    expect(vi.mocked(store.recordEvent).mock.calls.filter((c) => c[0] === 'lawyer_request')).toEqual([['lawyer_request', { detail: 'mehnat' }], ['lawyer_request', { detail: 'mehnat' }]]);
    // Rus va ingliz tilida ham shunday: «найдём» / «as soon as we find» kabi va'da yo'q
    for (const [l, told] of [['ru', 'бот вам сообщит'], ['en', 'the bot will tell you']] as const) {
      await pickLang(user.id, l);
      for (const fresh of [true, false]) {
        const text = await ask({ sent: 0, fresh });
        expect(text).toContain(told);
        expect(text).not.toMatch(/найд|as soon as|when we find/i);
      }
    }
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

  it('boshqa menyu tugmalari (yangi savol, tayyor savol, obuna, hisob, taklif, fayl, rol, advokat bo‘lib qo‘shilish, yo‘nalish, hudud) kutishni bekor qiladi', async () => {
    for (const data of ['new', 'ex:debt', 'sub', 'me', 'ref', 'file:doc', 'file:pay', 'role:citizen', 'role:lawyer', 'lawyer:join', 'la:oila', 'lr:0']) {
      resetRate(); // bir daqiqada 20 tadan ortiq bosish — tezlik chegarasi; bu sinov uni tekshirmaydi
      await handleUpdate(cb('need:mehnat'));
      expect(draft()).toMatchObject({ area: 'mehnat' });
      await handleUpdate(cb(data));
      expect(draft()).toBeNull();
    }
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(0);
    expect(chat.text).toEqual(['Qarz berdim, qaytarmayapti. Nima qilay?', QUESTION]);
  });

  it("«Bekor qilish»: kutish o'chadi, bir qatorli tasdiq keladi, tugmalar olinadi; keyingi matn — oddiy savol", async () => {
    await handleUpdate(cb('need:mehnat'));
    await skipRegion();
    sent.length = 0;
    await handleUpdate(cb('lead:cancel'));
    expect(draft()).toBeNull();
    expect(sent.map((s) => [s.method, s.body.text])).toEqual([['answerCallbackQuery', undefined], ['editMessageReplyMarkup', undefined], ['sendMessage', "Bekor qilindi — so'rov advokatlarga yuborilmadi."]]);
    expect(edits()[0].body).toEqual({ chat_id: 101, message_id: 7, reply_markup: { inline_keyboard: [] } });
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(0);
    expect(chat.text).toEqual([QUESTION]);
    // Kutilayotgan so'rov yo'q (allaqachon yuborilgan yoki oyna eskirgan): «bekor qilindi» deyilmaydi — yuborilgan so'rov qaytarib olinmaydi
    sent.length = 0;
    await handleUpdate(cb('lead:cancel', await ru(user)));
    expect(answers().map((a) => a.body)).toEqual([{ callback_query_id: 'c1', text: 'Отменять нечего: запрос уже отправлен или это окно устарело.', show_alert: true }]);
    expect(sent.some((s) => s.method === 'sendMessage')).toBe(false);
  });

  it("til almashsa kutish bekor bo'lmaydi: /til yoki til tugmasidan keyin so'rov oynasi yangi tilda qayta yuboriladi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    await skipRegion();
    await handleUpdate(msg({ text: '/til' }));
    expect(draft()).toMatchObject({ area: 'mehnat' }); // til buyrug'i boshqa buyruqlardan farqli — kutishni bekor qilmaydi
    await handleUpdate(cb('lang:ru')); // /til ostidagi (belgisiz) tugma
    expect(lastText()).toContain('Запрос адвокату</b> · Трудовое');
    expect(lastText()).not.toContain('Здравствуйте');
    await handleUpdate(cb('lang:en:need')); // so'rov oynasining o'zidagi tugma
    expect(lastText()).toContain('Lawyer request</b> · Labour');
    expect(buttons(last()).map((b) => b.callback_data)).toEqual(['lead:skip:mehnat', 'lead:cancel', 'lang:uz:need', 'lang:ru:need', 'lang:en:need']);
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toEqual([expect.objectContaining({ area: 'mehnat', text: QUESTION, lang: 'en' })]);
    // Kutish tugagach belgisiz til tugmasi odatdagidek salomlashuvni yuboradi; so'rov oynasidagi tugma esa oynani qayta ochadi
    await handleUpdate(cb('lang:uz'));
    expect(lastText()).toContain('Assalomu alaykum');
    expect(draft()).toBeNull();
    await handleUpdate(cb('lang:ru:need'));
    expect(lastText()).toContain('Запрос адвокату</b>');
    expect(draft()).toMatchObject({ area: null });
    // Til tugmasi so'rovni o'zi yuborib yubormaydi — kutishni eslab qolib bo'lmasa ham (birinchi so'rashdan farqli)
    vi.mocked(store.getDb).mockResolvedValue(null);
    await handleUpdate(cb('lang:en:need'));
    expect(lastText()).toContain('Lawyer request</b>');
    expect(submits()).toHaveLength(1);
  });

  it("ochiq so'rovi bor fuqarodan tavsif so'ralmaydi: so'rovi borligi aytiladi, keyingi matni yo'qolmaydi — Davoga savol bo'lib boradi", async () => {
    vi.mocked(leads.openLeadOf).mockResolvedValue({ id: LEAD } as never);
    await handleUpdate(msg({ text: '/start need_mehnat' }));
    expect(leads.openLeadOf).toHaveBeenLastCalledWith(101);
    expect(lastText()).toBe("Sizda ochiq so'rov bor ✅ Advokat uni qabul qilishi bilan bot sizga xabar beradi.");
    expect(buttons(last())).toEqual([{ text: '🎙 Davoni ochish', web_app: { url: 'https://example.test/?v=test' } }]);
    // So'rov oynasi ochiq turganda so'rov boshqa yo'l bilan (ilovadan) yuborilgan: tugma qayta bosilsa eski kutish ham o'chadi
    fdb.docs.set('accounts/101', { leadDraft: { area: 'oila', at: Date.now() } });
    await handleUpdate(cb('need:oila', await ru(user)));
    expect(lastText()).toBe('У вас уже есть открытый запрос ✅ Как только адвокат его примет, бот сообщит вам.');
    expect(draft()).toBeNull();
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(0);
    expect(chat.text).toEqual([QUESTION]);
    // Tekshirib bo'lmasa (baza javob bermadi) fuqaro javobsiz qolmaydi: tavsif so'raladi, qoida so'rov yaratilganda yana tekshiriladi
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(leads.openLeadOf).mockRejectedValue(new Error('db down'));
    await handleUpdate(cb('need:oila'));
    expect(draft()).toMatchObject({ area: 'oila' });
    err.mockRestore();
  });

  it('10 daqiqadan eski kutish hisobga olinmaydi', async () => {
    await handleUpdate(cb('need:mehnat'));
    fdb.docs.get('accounts/101')!.leadDraft.at -= 9 * 60_000;
    await handleUpdate(msg({ text: QUESTION })); // 9 daqiqa — hali tavsif
    expect(submits()).toHaveLength(1);
    await handleUpdate(cb('need:mehnat'));
    fdb.docs.get('accounts/101')!.leadDraft.at -= 11 * 60_000;
    await handleUpdate(msg({ voice: { file_id: 'V0', duration: 5 } })); // muddati o'tgan: ovoz ham, matn ham — oddiy savol
    await handleUpdate(msg({ text: QUESTION }));
    expect(submits()).toHaveLength(1);
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect([chat.voice, chat.text]).toEqual([['V0'], [QUESTION]]);
  });

  it("ovozli javob ham tavsif: matnga aylantiriladi, fuqaroga ko'rsatiladi va so'rov bilan ketadi", async () => {
    await handleUpdate(msg({ text: '/start need_mehnat' }, await ru(user)));
    await handleUpdate(msg({ photo: [{ file_id: 'F1', file_unique_id: 'U1' }] })); // rasm odatdagidek tahlilga boradi va kutishni buzmaydi
    expect(chat.docs).toEqual(['F1']);
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ text: ' Мне не платят зарплату, паспорт AB1234567 ' });
    // So'rovga yozilgan matn (lead-flow uni yana tozalaydi va qisqartiradi) — fuqaroga aynan shu ko'rsatiladi
    vi.mocked(flow.submitLead).mockImplementationOnce(async (input) => ({ lead: { text: `${input.text} (so'rovdagi ko'rinishi)` } as never, sent: 3, fresh: true }));
    sent.length = 0;
    await handleUpdate(msg({ voice: { file_id: 'V1', duration: 12, mime_type: 'audio/ogg' } }));
    // Ovozli savol bilan bir xil yo'l: Telegram'dan yuklab olinadi va tanish xizmatiga beriladi; tanish tili — botda tanlangan til
    expect(vi.mocked(speech.transcribe).mock.calls).toEqual([[new TextEncoder().encode('bytes-of-V1'), 'audio/ogg', 'ru']]);
    expect(submits()).toEqual([{ tgId: 101, name: 'Nodira', username: 'nodira', area: 'mehnat', text: 'Мне не платят зарплату, паспорт [PASPORT]', lang: 'ru' }]);
    // Fuqaro advokatlarga aynan nima ketganini ko'radi (ovoz noto'g'ri tanilgan bo'lsa — darhol payqaydi), keyin odatdagi javob
    expect(sent.filter((s) => s.method === 'sendMessage').map((s) => s.body.text)).toEqual(["🎙 «Мне не платят зарплату, паспорт [PASPORT] (so'rovdagi ko'rinishi)»", 'Запрос отправлен 3 адвокатам ✅ С тем, кто первым его примет, вы переписываетесь в Davo — бот сообщит.']);
    expect(chat.voice).toHaveLength(0); // tavsif Davoga savol bo'lib ketmaydi
    expect(draft()).toBeNull();
    await handleUpdate(msg({ voice: { file_id: 'V2', duration: 5 } })); // kutish tugadi: keyingi ovoz — oddiy savol
    expect(chat.voice).toEqual(['V2']);
    expect(submits()).toHaveLength(1);
  });

  it("ovozni matnga aylantirib bo'lmasa: yozish yoki tugmani bosish so'raladi, kutish davom etadi va muddati yangilanadi", async () => {
    await handleUpdate(cb('need:mehnat'));
    for (const result of [{ error: 'timeout' }, { text: '  ' }]) {
      fdb.docs.get('accounts/101')!.leadDraft.at -= 9 * 60_000;
      vi.mocked(speech.transcribe).mockResolvedValueOnce(result);
      await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
      expect(lastText()).toBe("Ovozli xabarni matnga aylantirib bo'lmadi. Muammoingizni yozib yuboring yoki pastdagi «Yozmasdan yuborish» tugmasini bosing.");
      expect(buttons(last()).slice(0, 2).map((b) => b.callback_data)).toEqual(['lead:skip:mehnat', 'lead:cancel']);
      expect(Date.now() - draft().at).toBeLessThan(5_000);
    }
    // Juda uzun xabar va kunlik chegaradan ortig'i tanish xizmatiga yuborilmaydi (u pullik)
    await handleUpdate(msg({ voice: { file_id: 'V2', duration: 91 } }));
    expect(lastText()).toContain('90 soniyadan qisqa');
    vi.mocked(store.incrementWindow).mockResolvedValueOnce(6);
    await handleUpdate(msg({ voice: { file_id: 'V3', duration: 5 } }));
    expect(lastText()).toContain("matnga aylantirib bo'lmadi");
    expect(speech.transcribe).toHaveBeenCalledTimes(2);
    expect([submits().length, chat.voice.length]).toEqual([0, 0]);
    await handleUpdate(msg({ text: QUESTION })); // yozib yuborsa — tavsif
    expect(submits()).toEqual([expect.objectContaining({ area: 'mehnat', text: QUESTION })]);
  });

  it("ovoz tanilayotgan paytda so'rov bekor qilinsa, ovoz tavsif bo'lib ketmaydi", async () => {
    for (const heard of [{ text: QUESTION }, { error: 'timeout' }]) {
      await handleUpdate(cb('need:mehnat'));
      vi.mocked(speech.transcribe).mockImplementationOnce(async () => (await handleUpdate(cb('lead:cancel')), heard));
      await handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
      expect(draft()).toBeNull(); // bekor qilingan kutish qayta yoqilmaydi
    }
    expect(submits()).toHaveLength(0);
    expect(chat.voice).toEqual(['V1', 'V1']); // ovoz odatdagi savol bo'lib Davoga boradi
  });

  it("baza ulanmagan bo'lsa kutishni eslab bo'lmaydi: so'rov tavsifsiz darhol yuboriladi", async () => {
    vi.mocked(store.getDb).mockResolvedValue(null);
    await handleUpdate(msg({ text: '/start need_jinoyat' }));
    expect(submits()).toEqual([expect.objectContaining({ tgId: 101, area: 'jinoyat', text: '' })]);
    expect(lastText()).toContain('3 ta advokatga yuborildi');
  });

  it("«Qabul qilaman»: har bir natijaga o'z javobi; qabul qilingan yoki yo'q so'rov ostidan tugma olinadi", async () => {
    const tap = async (result: 'ok' | 'taken' | 'not_yours' | 'not_lawyer' | 'hidden' | 'gone' | 'limit', from: U = lawyer) => {
      sent.length = 0;
      vi.mocked(flow.acceptLead).mockResolvedValueOnce({ result });
      await handleUpdate(cb(`ld:t:${LEAD}`, from));
      expect(answers()).toHaveLength(1); // bitta javob: natija matni (umumiy bo'sh javob yuborilmaydi)
      expect(sent.some((s) => s.method === 'sendMessage')).toBe(false); // kontaktni lead-flow yuboradi, bot emas
      return { text: answers()[0].body.text as string, keyboard: edits()[0]?.body };
    };
    const ok = await tap('ok');
    expect(vi.mocked(flow.acceptLead)).toHaveBeenLastCalledWith(LEAD, 303);
    expect(ok.text).toBe('Qabul qilindi ✅ Mijoz bilan Davo ichida yozishing.');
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
    // Yashirin profil (ro'yxatda, lekin ism to'liq emas va reyestrdan o'tmagan): «advokat emassiz» emas — nima qilish kerakligi aytiladi
    const hidden = await tap('hidden');
    expect(hidden.text).toContain('/advokat');
    expect(hidden.text).not.toContain("ro'yxatdagi advokat");
    expect(hidden.keyboard).toBeUndefined(); // tugma qoladi: tasdiqlagach qabul qila oladi
    // Kunlik chegara: nechta ekani aytiladi, tugma qoladi — so'rov ochiq tursa, advokat uni ertaga qabul qiladi
    const limit = await tap('limit');
    expect(limit.text).toBe(`Bugungi chegaraga yetdingiz: kuniga ${leads.LEAD_TAKE_DAILY} ta so'rov qabul qilish mumkin. Ochiq qolganlarini ertaga qabul qilishingiz mumkin.`);
    expect(limit.text).toMatch(/kuniga \d+ ta/);
    expect(limit.keyboard).toBeUndefined();
    expect((await tap('limit', await ru(lawyer))).text).toContain(`не больше ${leads.LEAD_TAKE_DAILY} запросов`);
    await pickLang(lawyer.id, 'uz');
    // Javob tugmani bosgan odam tilida
    expect((await tap('taken', await ru(lawyer))).text).toBe('Этот запрос уже принял другой адвокат.');
    expect((await tap('ok', (await pickLang(lawyer.id, 'en'), lawyer))).text).toContain("Chat with the client inside Davo");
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
    // Hech kimga ketmadi: mos advokat qolmagan yoki so'rov hozirgina tarqatilgan — matn ikkala holatda ham to'g'ri
    expect(await tap({ sent: 0 })).toBe("Hozircha boshqa mos advokat yo'q");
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
    vi.mocked(leads.openLeadOf).mockImplementation((await vi.importActual<typeof import('../src/server/leads')>('../src/server/leads.js')).openLeadOf);
    const team = [301, 302, 303, 304];
    // Ismda raqam yo'q: «Advokat 301» tozalanganda «Advokat» bo'lib qoladi va bunday profil ro'yxatda ham, so'rovlarda ham ko'rinmaydi
    for (const id of team) fdb.docs.set(`lawyers/${id}`, { tgId: id, name: `Advokat ${'ABCD'[team.indexOf(id)]}lisher`, username: `adv_${id}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1 });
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
    expect(to(user.id).map((m) => m.body.text)).toEqual(["So'rovingiz 3 ta advokatga yuborildi ✅ Birinchi qabul qilgan advokat bilan Davo ichida yozishasiz — bot xabar beradi."]);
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
    // So'rovi ochiq turgan fuqarodan tavsif qayta so'ralmaydi
    await handleUpdate(cb('need:mehnat'));
    expect(lastText()).toContain("Sizda ochiq so'rov bor");
    expect(draft()).toBeNull();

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
    expect(answers()[1].body.text).toBe("Hozircha boshqa mos advokat yo'q");

    expect(await tapAs(`ld:t:${id}`, first)).toBe('Qabul qilindi ✅ Mijoz bilan Davo ichida yozishing.');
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
    await handleUpdate(cb('need:mehnat')); // so'rovi qabul qilingan fuqaro yangisini qoldira oladi
    expect(draft()).toMatchObject({ area: 'mehnat' });
  });

  it("ochiq qolgan so'rov oynasi advokatning F.I.Sh.ini «mijoz so'rovi» qilib yubormaydi: raqam yuborilgach oyna yopiladi", async () => {
    lawyers.set(lawyer.id, { tgId: lawyer.id, name: 'Aziz Karimov', username: 'aziz_adv', area: 'oila', region: 'Buxoro', status: 'approved', decided: true, gift: true });
    await handleUpdate(cb('need:mehnat', lawyer)); // advokat «so'rov qoldirish»ni bosgan edi
    expect(draft(lawyer.id)).toMatchObject({ area: 'mehnat' });
    await handleUpdate(msg({ contact: { phone_number: '+998907654321', user_id: lawyer.id, first_name: 'Aziz' } }, lawyer));
    expect(lastText()).toContain("aniq topib bo'lmadi"); // F.I.Sh. so'raldi
    expect(draft(lawyer.id)).toBeFalsy();
    await handleUpdate(msg({ text: 'Karimov Aziz Anvar o‘g‘li' }, lawyer));
    expect(verifyCalls.name).toEqual(['Karimov Aziz Anvar o‘g‘li']); // tekshiruvga ketdi
    expect(submits()).toEqual([]); // advokatlarga «yangi mijoz so'rovi» bo'lib ketmadi
    expect(chat.text).toHaveLength(0);
  });

  it("uzatilgan kontakt xabari (eski raqamli karta) tekshiruvga olinmaydi: o'z raqami tugma bilan so'raladi", async () => {
    await handleUpdate(msg({ text: '/advokat' }, lawyer));
    const card = { contact: { phone_number: '+998901234567', user_id: lawyer.id, first_name: 'Aziz' } };
    for (const mark of [{ forward_origin: { type: 'user' } }, { forward_date: 1_700_000_000 }]) {
      sent.length = 0;
      await handleUpdate(msg({ ...card, ...mark }, lawyer));
      expect(verifyCalls.phone).toEqual([]);
      expect(lastText()).toContain("o'zingizning raqamingizni");
      expect(JSON.stringify(last().body.reply_markup)).toContain('"request_contact":true');
    }
    await handleUpdate(msg(card, lawyer)); // tugma bilan hozir yuborilgan — qabul qilinadi
    expect(verifyCalls.phone).toEqual(['+998901234567']);
  });

  it("baza osilib qolsa ham oddiy savol ushlanib qolmaydi: til va kutilayotgan tavsifni o'qish 1,5 soniyadan ortiq kutilmaydi", async () => {
    const hang = { doc: () => ({ get: () => new Promise<never>(() => {}), set: () => new Promise<never>(() => {}), create: () => new Promise<never>(() => {}) }) };
    vi.mocked(store.getDb).mockResolvedValue(hang as never);
    vi.useFakeTimers();
    try {
      let done = false;
      void handleUpdate(msg({ text: QUESTION })).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(2900);
      expect(chat.text).toEqual([]);
      await vi.advanceTimersByTimeAsync(300); // til (1,5 s) + tavsif (1,5 s)
      expect(done).toBe(true);
      expect(chat.text).toEqual([QUESTION]); // savol Davoga yetib bordi
      expect(submits()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("baza osilib qolsa ham ovozli savol, til tugmasi va advokat havolasi bir necha soniyada javob oladi", async () => {
    const hang = { doc: () => ({ get: () => new Promise<never>(() => {}), set: () => new Promise<never>(() => {}), create: () => new Promise<never>(() => {}) }) };
    vi.mocked(store.getDb).mockResolvedValue(hang as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      void handleUpdate(msg({ voice: { file_id: 'V1', duration: 5 } }));
      await vi.advanceTimersByTimeAsync(3200); // til (1,5 s) + kutilayotgan tavsif (1,5 s)
      expect(chat.voice).toEqual(['V1']);
      void handleUpdate(cb('lang:ru'));
      await vi.advanceTimersByTimeAsync(4700); // til o'qish, yozish va tavsif — har biri 1,5 soniyagacha
      expect(lastText()).toContain('Язык: русский ✅');
      void handleUpdate(msg({ text: '/start need_mehnat' }));
      await vi.advanceTimersByTimeAsync(8000);
      // Kutishni yozib bo'lmadi va baza javob bermayapti: so'rov yaratilmaydi (u ham osilib qolardi) — halol xabar va qayta urinish tugmasi
      expect(lastText()).toBe('Сейчас не удалось отправить запрос. Попробуйте чуть позже.');
      expect(JSON.stringify(sent.at(-1)?.body.reply_markup)).toContain('need:mehnat');
      expect(submits()).toEqual([]);
    } finally {
      vi.useRealTimers();
      err.mockRestore();
    }
  });

  it("/kabinet: tasdiqlangan advokatga kabinet tugmasi; arizasi ko'rilayotganga va boshqalarga — nima qilish kerakligi", async () => {
    lawyers.set(lawyer.id, { tgId: lawyer.id, name: 'Aziz Karimov', status: 'approved' });
    await handleUpdate(msg({ text: '/kabinet' }, lawyer));
    expect(lastText()).toContain('kabinetingiz');
    expect(buttons(last())).toEqual([{ text: '🗂 Kabinet', web_app: { url: 'https://example.test/?v=test&open=cabinet' } }]);
    await handleUpdate(msg({ text: '/cabinet' }, await ru(lawyer)));
    expect(buttons(last())[0].text).toBe('🗂 Кабинет');

    await pickLang(lawyer.id, 'uz'); // tanlangan til saqlanib qoladi: o'zbekchaga qaytariladi
    Object.assign(lawyers.get(lawyer.id)!, { status: 'pending', decided: true, reg: regOf(9, 'Aziz Karimov'), verified: true }); // admin avval qaror chiqargan: qayta ariza tasdiqni kutadi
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
