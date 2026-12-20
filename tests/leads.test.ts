// Fuqaro so'rovlari: ma'lumot qatlami va to'liq oqim — xotiradagi baza va soxta Telegram bilan.
// Advokat tanlash (sof funksiya pickLawyers) va so'rov matni niqobi — tests/server-logic.test.ts da.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import type { LawyerDoc } from '../src/server/lawyers';

const h = vi.hoisted(() => ({
  db: null as any,
  down: false,
  sent: [] as { method: string; body: Record<string, any> }[],
  /** Botni to'xtatib qo'yganlar (Telegram `ok: false` qaytaradi) va tarmoq xatosi beradiganlar */
  blocked: new Set<number>(),
  broken: new Set<number>(),
}));
vi.mock('../src/server/store.js', () => ({
  getDb: async () => {
    if (h.down) throw new Error('db down');
    return h.db;
  },
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
}));
vi.mock('../src/server/telegram.js', () => ({
  APP_URL: 'https://example.test',
  BUILD_TAG: 'test',
  BOT_USERNAME: 'mydavo_bot',
  tg: async (method: string, body: Record<string, any>) => {
    h.sent.push({ method, body });
    if (h.broken.has(body.chat_id)) throw new Error('timeout');
    return h.blocked.has(body.chat_id) ? { ok: false, description: 'Forbidden: bot was blocked by the user' } : { ok: true };
  },
}));

const L = await import('../src/server/leads');
const F = await import('../src/server/lead-flow');

/**
 * helpers/fake-db tartibni (`orderBy`) va `array-contains` ni bilmaydi; kabinet va kutib turgan so'rovlar ularni ishlatadi — shu yerda qo'shiladi.
 * Bazada murakkab indeks yo'q: ikki shartli yoki shartdan boshqa maydon bo'yicha tartiblangan so'rov haqiqiy bazada ishlamaydi — bu yerda ham xato beradi.
 */
function leadsDb() {
  const base = fakeDb();
  const noIndex = (): never => {
    throw new Error('murakkab indeks kerak');
  };
  const ops: Record<string, (v: any, want: any) => boolean> = { '==': (v, want) => v === want, '>': (v, want) => v > want, 'array-contains': (v, want) => Array.isArray(v) && v.includes(want) };
  const query = (col: string, filter?: [string, string, unknown], max = Infinity, order?: [string, number]): any => ({
    where: (field: string, op: string, value: unknown) => (filter ? noIndex() : query(col, [field, op, value], max, order)),
    orderBy: (field: string, dir = 'asc') => (filter && filter[0] !== field ? noIndex() : query(col, filter, max, [field, dir === 'desc' ? -1 : 1])),
    limit: (n: number) => query(col, filter, n, order),
    get: async () => {
      const found = [...base.docs].filter(([p, d]) => p.startsWith(`${col}/`) && p.split('/').length === 2 && (!filter || ops[filter[1]](d[filter[0]], filter[2])));
      const docs = (order ? found.sort(([, a], [, b]) => (a[order[0]] - b[order[0]]) * order[1]) : found).slice(0, max);
      return { empty: !docs.length, size: docs.length, docs: docs.map(([, d]) => ({ data: () => ({ ...d }) })) };
    },
  });
  return { ...base, collection: (name: string) => query(name) };
}

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 19, 6);
const doc = (path: string) => h.db.docs.get(path);
const nameOf = (tgId: number) => `Advokat ${String(tgId).replace(/\d/g, (d) => 'JABCDEFGHI'[Number(d)])}`; // raqamsiz: «Advokat 1» ro'yxatda yashirin (showable)
const lawyer = (tgId: number, extra: Partial<LawyerDoc> = {}): LawyerDoc => ({ tgId, name: nameOf(tgId), username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra });
const addLawyers = async (...list: LawyerDoc[]) => void (await Promise.all(list.map((l) => h.db.doc(`lawyers/${l.tgId}`).set(l))));
const ids = (list: { tgId: number }[]) => list.map((l) => l.tgId);
const ask = (extra: Record<string, unknown> = {}) => ({ tgId: 5001, name: 'Nodira Karimova', username: 'nodira_k' as string | null, lang: 'uz' as const, area: 'mehnat', text: 'Ikki oydan beri oylik berishmayapti', ...extra });
const leadCount = () => [...h.db.docs.keys()].filter((p: string) => p.startsWith('leads/')).length;
/** Shu chatga yuborilgan xabarlar */
const to = (chatId: number) => h.sent.filter((m) => m.body.chat_id === chatId).map((m) => m.body);
/** Matn ko'rinishi, so'rov ID'sisiz: tasodifiy ID ichida izlanayotgan raqamlar uchrab qolishi mumkin */
const flat = (value: unknown, leadId: string) => JSON.stringify(value).replaceAll(leadId, '');
/** Poyga: ro'yxat o'qilgandan keyin, tranzaksiyadan oldin boshqa so'rov ulguradi — `change` kolleksiya so'rovi javob bergach bajariladi */
const afterQuery = (change: () => Promise<unknown>) => {
  const { collection } = h.db;
  const wrap = (q: any): any => ({ where: (...a: unknown[]) => wrap(q.where(...a)), orderBy: (...a: unknown[]) => wrap(q.orderBy(...a)), limit: (n: number) => wrap(q.limit(n)), get: () => q.get().then(async (snap: unknown) => (await change(), snap)) });
  h.db.collection = (name: string) => wrap(collection(name));
};

beforeEach(() => {
  h.db = leadsDb();
  h.down = false;
  h.sent.length = 0;
  h.blocked.clear();
  h.broken.clear();
  process.env.ADMIN_TG_ID = '900';
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("so'rov yaratish (createLead)", () => {
  it("ma'lumot tozalanadi: teglar, shaxsiy raqamlar, uzunlik; noma'lum yo'nalish, hudud va til", async () => {
    const r = await L.createLead({ tgId: 5001, name: `  <b>Nodira</b> ${'x'.repeat(80)}`, username: 'bad name!', area: 'kosmos', region: 'Mars', text: `<i>Karta 8600 1234 5678 9012</i>, pasport AB1234567>8, yana 8600<>1111 2222 3333 ${'a'.repeat(900)}`, lang: 'de' as never });
    const { lead } = r;
    expect(r).toMatchObject({ fresh: true, lawyers: [] });
    expect(lead.id).toMatch(/^[a-z0-9]{10}$/);
    expect(lead.name).toHaveLength(60);
    expect(lead.name.startsWith('bNodira/b xxx')).toBe(true);
    expect(lead).toMatchObject({ tgId: 5001, username: null, area: null, region: null, lang: 'uz', status: 'open', sentTo: [], rounds: 1, createdAt: T0 });
    expect(lead.text.startsWith('iKarta [KARTA]/i, pasport [PASPORT]8, yana [KARTA] aaa')).toBe(true); // raqam yoniga yoki orasiga belgi qo'yilgan bo'lsa ham yashiriladi
    expect(lead.text).toHaveLength(L.LEAD_TEXT_MAX);
    expect(doc(`leads/${lead.id}`)).toEqual(lead);
    expect(doc('lawyerRequests/5001')).toEqual({ tgId: 5001, name: lead.name, username: null, area: null, at: T0, leadId: lead.id });
  });

  it("emoji o'rtasidan kesilmaydi, yaroqli yo'nalish va hudud saqlanadi", async () => {
    const { lead } = await L.createLead(ask({ name: '😀'.repeat(70), text: `${'a'.repeat(699)}😀😀`, region: 'Buxoro', lang: 'ru' }));
    expect(Array.from(lead.name)).toHaveLength(60);
    expect(lead.text.endsWith('a😀')).toBe(true);
    expect(Array.from(lead.text)).toHaveLength(700);
    expect(lead).toMatchObject({ area: 'mehnat', region: 'Buxoro', lang: 'ru', username: 'nodira_k' });
  });

  it("so'rov yo'nalishdagi 3 ta advokatga boradi; keyingi so'rov navbat bo'yicha boshqalarga", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4), lawyer(5), lawyer(6, { area: 'oila' }), lawyer(7, { status: 'pending' }));
    const first = await L.createLead(ask());
    expect(first.lawyers).toHaveLength(3);
    expect(first.lawyers.every((l) => l.area === 'mehnat' && l.status === 'approved')).toBe(true);
    expect(first.lead).toMatchObject({ sentTo: ids(first.lawyers), rounds: 1 });
    for (const id of first.lead.sentTo) expect(doc(`lawyers/${id}`)).toMatchObject({ lastLeadAt: T0, leadsSent: 1, status: 'approved', username: `adv_${id}` });
    const waiting = [1, 2, 3, 4, 5].filter((id) => !first.lead.sentTo.includes(id));
    for (const id of waiting) expect(doc(`lawyers/${id}`).lastLeadAt).toBeUndefined();

    vi.setSystemTime(T0 + HOUR);
    const second = await L.createLead(ask({ tgId: 5002 }));
    expect(second.lead.sentTo).toHaveLength(3);
    expect(second.lead.sentTo.slice(0, 2).sort()).toEqual(waiting); // hali so'rov olmagan ikkitasi oldinda
    expect(doc(`lawyers/${second.lead.sentTo[2]}`)).toMatchObject({ lastLeadAt: T0 + HOUR, leadsSent: 2 });
    expect(doc('lawyers/6').leadsSent).toBeUndefined();
  });

  it("hudud: shu hududdagi advokatlar oldin oladi (keyingi tarqatishda ham); hududda advokat bo'lmasa ham so'rov yetib boradi; ro'yxatda yo'q hudud tashlab yuboriladi", async () => {
    // Toshkentdagi uch advokat hali so'rov olmagan (navbatda oldinda); Buxorodagi to'rttasi yaqinda olgan
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), ...[4, 5, 6, 7].map((id) => lawyer(id, { region: 'Buxoro', lastLeadAt: T0 - (8 - id) * HOUR })));
    const local = await L.createLead(ask({ region: 'Buxoro' }));
    expect(local.lead).toMatchObject({ region: 'Buxoro', sentTo: [4, 5, 6], rounds: 1 }); // hudud navbatdan ustun; ular ichida — uzoqroq kutgani
    expect(doc(`leads/${local.lead.id}`).region).toBe('Buxoro');
    const more = (await L.dispatchLead(local.lead.id))!;
    expect(more.lawyers[0].tgId).toBe(7); // «yana yuborish» ham avval shu hududga
    expect(ids(more.lawyers.slice(1)).every((id) => [1, 2, 3].includes(id))).toBe(true); // joy qolsa — boshqa hududdan

    // Xorazmda advokat yo'q: so'rov baribir uchta advokatga boradi va hududi saqlanadi
    vi.setSystemTime(T0 + HOUR);
    const far = await F.submitLead(ask({ tgId: 5002, region: 'Xorazm' }));
    expect(far).toMatchObject({ fresh: true, sent: 3, lead: { region: 'Xorazm' } });
    expect(far.lead.sentTo).toHaveLength(3);
    expect(to(far.lead.sentTo[0])[0].text).toContain('Hudud: Xorazm');

    // Ro'yxatda yo'q hudud: so'rovga yozilmaydi, advokatga ko'rsatilmaydi, tanlashga ta'sir qilmaydi
    vi.setSystemTime(T0 + 2 * HOUR);
    h.sent.length = 0;
    const junk = await F.submitLead(ask({ tgId: 5003, region: 'Mars' }));
    expect(junk).toMatchObject({ fresh: true, sent: 3, lead: { region: null } });
    expect(doc(`leads/${junk.lead.id}`).region).toBeNull();
    expect(JSON.stringify(h.sent)).not.toMatch(/Mars|Hudud:/);
  });

  it("advokatning o'z so'rovi o'ziga bormaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(6, { area: 'oila' }));
    expect((await L.createLead(ask({ tgId: 1 }))).lead.sentTo).toEqual([2]);
    // Yo'nalishdagi yagona advokat — so'rovchining o'zi: so'rov egasiz qolmaydi, boshqalarga boradi
    expect([...(await L.createLead(ask({ tgId: 6, area: 'oila' }))).lead.sentTo].sort()).toEqual([1, 2]);
  });

  it("sutkasiga bitta ochiq so'rov: qayta bosish yangisini yaratmaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2));
    expect(await L.openLeadOf(5001)).toBeUndefined();
    const first = await L.createLead(ask());
    vi.setSystemTime(T0 + 23 * HOUR);
    expect([await L.openLeadOf(5001), await L.openLeadOf(5002), await L.openLeadOf(NaN)]).toEqual([first.lead, undefined, undefined]); // bot tavsif so'rashdan oldin shuni tekshiradi
    const again = await L.createLead(ask({ area: 'oila', text: 'Boshqa savol' }));
    expect(again).toMatchObject({ fresh: false, lawyers: [], lead: { id: first.lead.id, area: 'mehnat' } });
    expect(leadCount()).toBe(1);
    expect(doc('lawyers/1')).toMatchObject({ leadsSent: 1, lastLeadAt: T0 });
    vi.setSystemTime(T0 + 25 * HOUR);
    expect(await L.openLeadOf(5001)).toBeUndefined(); // sutka o'tdi
    const next = await L.createLead(ask());
    expect(next.fresh).toBe(true);
    expect(next.lead.id).not.toBe(first.lead.id);
    expect(doc('lawyerRequests/5001')).toMatchObject({ at: T0 + 25 * HOUR, leadId: next.lead.id });
  });

  it("advokat qabul qilgach yangi so'rov yuborish mumkin; eski tartibdagi yozuv to'sqinlik qilmaydi", async () => {
    await addLawyers(lawyer(1));
    const first = await L.createLead(ask());
    expect((await L.takeLead(first.lead.id, 1)).result).toBe('ok');
    expect(await L.openLeadOf(5001)).toBeUndefined();
    expect((await L.createLead(ask())).fresh).toBe(true);
    await h.db.doc('lawyerRequests/5003').set({ tgId: 5003, name: 'Eski', username: null, area: null, at: T0 - HOUR }); // leadId yo'q
    expect((await L.createLead(ask({ tgId: 5003 }))).fresh).toBe(true);
  });

  it("ikki so'rov bir vaqtda kelsa ham bittasi yaratiladi", async () => {
    await addLawyers(lawyer(1), lawyer(2));
    const [a, b] = await Promise.all([L.createLead(ask()), L.createLead(ask())]);
    expect([a.fresh, b.fresh].sort()).toEqual([false, true]);
    expect(a.lead.id).toBe(b.lead.id);
    expect(leadCount()).toBe(1);
    expect(doc('lawyers/1').leadsSent).toBe(1);
  });

  it("baza ulanmagan: so'rov obyekti qaytadi, yuborilmagan deb belgilanadi", async () => {
    h.db = null;
    expect(await L.createLead(ask())).toMatchObject({ fresh: true, lawyers: [], lead: { tgId: 5001, rounds: 0, sentTo: [], status: 'open' } });
    expect(await L.getLead('abcdefghij')).toBeUndefined();
    expect(await L.openLeadOf(5001)).toBeUndefined();
    expect(await L.dispatchLead('abcdefghij')).toBeNull();
    expect(await L.cabinetOf(1)).toBeNull();
    expect(await L.takeLead('abcdefghij', 1)).toEqual({ result: 'not_lawyer' });
    expect(await L.claimWaiting(1)).toEqual([]);
  });
});

describe('navbatdagi advokatlarga yuborish (dispatchLead)', () => {
  it("keyingilarga boradi, oldin yuborilganlarga qaytmaydi; yo'nalish tugasa — boshqa yo'nalishga", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4), lawyer(5), lawyer(6, { area: 'oila' }));
    const { lead } = await L.createLead(ask());
    vi.setSystemTime(T0 + HOUR);
    const more = (await L.dispatchLead(lead.id))!;
    expect(ids(more.lawyers).sort()).toEqual([1, 2, 3, 4, 5].filter((id) => !lead.sentTo.includes(id)));
    expect(more.lead).toMatchObject({ rounds: 2, sentTo: [...lead.sentTo, ...ids(more.lawyers)] });
    expect(doc(`leads/${lead.id}`)).toMatchObject({ rounds: 2, sentTo: more.lead.sentTo, status: 'open', text: lead.text });
    expect(doc(`lawyers/${more.lawyers[0].tgId}`)).toMatchObject({ lastLeadAt: T0 + HOUR, leadsSent: 1 });
    expect(ids((await L.dispatchLead(lead.id))!.lawyers)).toEqual([6]);
    const none = (await L.dispatchLead(lead.id))!;
    expect(none).toMatchObject({ lawyers: [], lead: { rounds: 3 } }); // hech kim qolmadi — sanoq ham o'zgarmaydi
    expect(new Set(none.lead.sentTo).size).toBe(6);
  });

  it("so'rov yo'q, ID buzuq yoki allaqachon qabul qilingan — null; so'ralgan sondan ko'p yuborilmaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4), lawyer(5));
    const { lead } = await L.createLead(ask());
    expect(await L.dispatchLead('zzzzzzzzzz')).toBeNull();
    expect(await L.dispatchLead('../accounts')).toBeNull();
    expect((await L.dispatchLead(lead.id, 1))!.lawyers).toHaveLength(1);
    await L.takeLead(lead.id, lead.sentTo[0]);
    expect(await L.dispatchLead(lead.id)).toBeNull();
  });

  it('tugma ikki marta bosilsa bir advokatga ikki marta yuborilmaydi', async () => {
    await addLawyers(...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => lawyer(id)));
    const { lead } = await L.createLead(ask());
    const [a, b] = await Promise.all([L.dispatchLead(lead.id), L.dispatchLead(lead.id)]);
    expect(a!.lawyers.length + b!.lawyers.length).toBe(3);
    const stored = doc(`leads/${lead.id}`);
    expect(stored).toMatchObject({ rounds: 2 });
    expect(new Set(stored.sentTo).size).toBe(6);
    expect(stored.sentTo).toHaveLength(6);
  });

  it("shu orada yangi advokatga taklif qilingan so'rov unga ikkinchi marta yuborilmaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4), lawyer(5));
    const { lead } = await L.createLead(ask());
    // Navbatdagi ikki advokat: admin tugmani bosgan paytda birinchisi so'rovni boshqa yo'l bilan olib ulgurdi (claimWaiting)
    const [late, other] = [1, 2, 3, 4, 5].filter((id) => !lead.sentTo.includes(id));
    afterQuery(() => h.db.doc(`leads/${lead.id}`).set({ sentTo: [...lead.sentTo, late] }, { merge: true }));
    expect(ids((await L.dispatchLead(lead.id))!.lawyers)).toEqual([other]);
    expect([doc(`leads/${lead.id}`).sentTo, doc(`lawyers/${late}`).leadsSent]).toEqual([[...lead.sentTo, late, other], undefined]);
  });
});

describe('qabul qilish (takeLead) va kabinet', () => {
  const setup = async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4, { area: 'oila' }), lawyer(8, { status: 'pending' }));
    return (await L.createLead(ask())).lead;
  };

  it('birinchi bosgan oladi; qolganlar mijoz ma’lumotisiz javob oladi', async () => {
    const lead = await setup();
    expect(await L.takeLead(lead.id, 999)).toEqual({ result: 'not_lawyer' });
    expect(await L.takeLead('zzzzzzzzzz', 999)).toEqual({ result: 'not_lawyer' }); // begona odam so'rov bor-yo'qligini bila olmaydi
    expect(await L.takeLead(lead.id, 8)).toEqual({ result: 'not_lawyer' });
    expect(await L.takeLead(lead.id, 4)).toEqual({ result: 'not_yours' });
    expect(await L.takeLead('zzzzzzzzzz', 1)).toEqual({ result: 'gone' });
    expect(await L.takeLead('bad id', 1)).toEqual({ result: 'gone' });
    expect(doc(`leads/${lead.id}`).status).toBe('open');

    vi.setSystemTime(T0 + HOUR);
    const won = await L.takeLead(lead.id, 2);
    expect(won).toMatchObject({ result: 'ok', lead: { id: lead.id, tgId: 5001, name: 'Nodira Karimova', status: 'taken', takenBy: 2, takenAt: T0 + HOUR }, lawyer: { tgId: 2, username: 'adv_2' } });
    expect(won.repeat).toBeUndefined();
    expect(doc(`leads/${lead.id}`)).toMatchObject({ status: 'taken', takenBy: 2, takenAt: T0 + HOUR, sentTo: lead.sentTo });
    expect(await L.takeLead(lead.id, 1)).toEqual({ result: 'taken' });
    expect(await L.takeLead(lead.id, 2)).toMatchObject({ result: 'ok', repeat: true, lead: { takenBy: 2 } });
    expect(doc('lawyers/2')).toMatchObject({ leadsTaken: 1, leadsSent: 1 });
    expect(doc('lawyers/1').leadsTaken).toBeUndefined();
    expect(await L.getLead(lead.id)).toMatchObject({ takenBy: 2 });
    expect(await L.getLead('zzzzzzzzzz')).toBeUndefined();
  });

  it('ikki advokat bir vaqtda bossa — faqat bittasi oladi', async () => {
    const lead = await setup();
    const [a, b] = await Promise.all([L.takeLead(lead.id, 1), L.takeLead(lead.id, 3)]);
    expect([a.result, b.result].sort()).toEqual(['ok', 'taken']);
    expect([a, b].find((x) => x.result === 'taken')).toEqual({ result: 'taken' });
    expect(doc('lawyers/1').leadsTaken ?? 0).toBe(a.result === 'ok' ? 1 : 0);
  });

  it("kabinet: yangilari tepada; mijoz kontakti faqat o'zi qabul qilgan so'rovda", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(8, { status: 'pending' }));
    const a = (await L.createLead(ask({ tgId: 5001, name: 'Nodira Karimova', username: 'nodira_k' }))).lead;
    vi.setSystemTime(T0 + HOUR);
    const b = (await L.createLead(ask({ tgId: 5002, name: 'Sardor Aliyev', username: 'sardor_al', text: 'Ishdan haydashdi' }))).lead;
    vi.setSystemTime(T0 + 2 * HOUR);
    const c = (await L.createLead(ask({ tgId: 5003, name: 'Gulnora Yusupova', username: null, region: 'Buxoro' }))).lead;
    await L.takeLead(a.id, 1);
    await L.takeLead(b.id, 2);
    await h.db.doc('leads/begonaaaaa').set({ ...c, id: 'begonaaaaa', sentTo: [2] }); // 1-advokatga yuborilmagan
    await h.db.doc('lawyers/2').set({ leadsSent: 4 }, { merge: true });

    const cab = (await L.cabinetOf(1))!;
    expect(cab.profile).toEqual({ name: 'Advokat A', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri', verified: false, hidden: false, review: false });
    expect(cab.stats).toEqual({ received: 3, taken: 1, open: 1 });
    expect(cab.leads.map((l) => [l.id, l.state])).toEqual([[c.id, 'new'], [b.id, 'taken'], [a.id, 'mine']]);
    expect(cab.leads[2]).toEqual({ id: a.id, area: 'mehnat', region: null, text: a.text, createdAt: T0, state: 'mine', takenAt: T0 + 2 * HOUR, client: { name: 'Nodira Karimova', username: 'nodira_k', tgId: 5001 } });
    expect(cab.leads[1]).toEqual({ id: b.id, area: 'mehnat', region: null, text: 'Ishdan haydashdi', createdAt: T0 + HOUR, state: 'taken', takenAt: T0 + 2 * HOUR });
    expect(cab.leads[0]).toEqual({ id: c.id, area: 'mehnat', region: 'Buxoro', text: c.text, createdAt: T0 + 2 * HOUR, state: 'new' });
    const others = flat(cab.leads.slice(0, 2), b.id).replaceAll(c.id, '');
    for (const secret of ['Sardor', 'sardor_al', '5002', 'Gulnora', '5003', 'client']) expect(others).not.toContain(secret);
    expect((await L.cabinetOf(2))!.stats).toEqual({ received: 4, taken: 1, open: 2 });
    expect(await L.cabinetOf(8)).toBeNull();
    expect(await L.cabinetOf(404)).toBeNull();
  });

  it("kabinet eng ko'pi 40 ta so'rovni o'qiydi; jami sonlar advokat hujjatidagi hisoblagichdan", async () => {
    await addLawyers(lawyer(1, { leadsSent: 45, leadsTaken: 7 }), lawyer(2));
    const base = L.draftLead(ask(), T0);
    for (let i = 0; i < 45; i++) await h.db.doc(`leads/seed${String(i).padStart(6, '0')}`).set({ ...base, id: `seed${String(i).padStart(6, '0')}`, createdAt: T0 + i, sentTo: [1, 2], rounds: 1 });
    const cab = (await L.cabinetOf(1))!;
    expect(cab.stats).toEqual({ received: 45, taken: 7, open: 40 }); // jami — hisoblagichdan; ochiqlari — o'qilgan 40 ta ichida
    expect(cab.leads).toHaveLength(40);
    expect(cab.leads[0].createdAt).toBe(T0 + 39);
    expect((await L.cabinetOf(2))!.stats).toEqual({ received: 40, taken: 0, open: 40 }); // hisoblagichi yo'q (eski) yozuv: o'qilganlar sanaladi
  });
});

describe('oqim: yuborish, qabul qilish, yana yuborish', () => {
  const ADMIN = 900;
  // Kabinet tugmasi ilovaning o'z yo'lini ochadi (bosh sahifa — brauzer uchun tanishtiruv sahifasi)
  const CABINET = 'https://example.test/app?v=test&open=cabinet';
  const secrets = ['Nodira', 'Karimova', 'nodira_k', '5001'];
  const setup = async (extra: Record<string, unknown> = {}) => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4, { area: 'oila' }));
    // Xabar tili — advokatning o'zi tanlagani (langPick). `lang` da Telegram ilovasi tili qolgan bo'lishi mumkin: faqat u yozilgan 3-advokat o'zbekcha oladi
    await h.db.doc('accounts/1').set({ langPick: 'ru', lang: 'ru' });
    await h.db.doc('accounts/2').set({ langPick: 'en', lang: 'ru' });
    await h.db.doc('accounts/3').set({ lang: 'ru' });
    return F.submitLead(ask({ text: "Oylik & ta'til puli berilmadi", region: 'Toshkent shahri', ...extra }));
  };

  it("advokatlarga mijoz kimligisiz va o'z tilida; adminlarga to'liq, «yana yuborish» tugmasi bilan", async () => {
    const r = await setup();
    expect(r).toMatchObject({ fresh: true, sent: 3, lead: { sentTo: expect.any(Array), rounds: 1 } });
    for (const id of [1, 2, 3]) {
      const [m, ...rest] = to(id);
      expect(rest).toEqual([]);
      for (const s of secrets) expect(flat(m, r.lead.id)).not.toContain(s);
      expect(m).toMatchObject({ parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ callback_data: `ld:t:${r.lead.id}` }], [{ web_app: { url: CABINET } }]] } });
      expect(m.text).toContain("Oylik &amp; ta'til puli berilmadi");
    }
    // Hudud nomi har advokatning o'z tilida (ilovadagidek)
    expect(to(1)[0].text).toContain('Регион: г. Ташкент');
    expect(to(2)[0].text).toContain('Region: Tashkent city');
    expect(to(3)[0].text).toContain('Toshkent shahri');
    expect(F.LEAD_CB_RE.exec(to(1)[0].reply_markup.inline_keyboard[0][0].callback_data)?.slice(1)).toEqual(['t', r.lead.id]);
    expect(to(1)[0].text).toMatch(/Новый запрос от клиента[\s\S]*Направление: Трудовое/);
    expect(to(1)[0].reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text)).toEqual(['✅ Принимаю', '🗂 Кабинет']);
    expect(to(2)[0].text).toMatch(/New client request[\s\S]*Area: Labour/);
    expect(to(3)[0].text).toMatch(/Yangi mijoz so'rovi[\s\S]*Yo'nalish: Mehnat/);
    expect(to(4)).toEqual([]);

    const [admin] = to(ADMIN);
    expect(to(ADMIN)).toHaveLength(1);
    for (const s of ['tg://user?id=5001', 'Nodira Karimova', '@nodira_k', `№${r.lead.id}`, 'Advokat A (@adv_1)', '3 ta advokatga yuborildi, 3 tasiga yetib bordi']) expect(admin.text).toContain(s);
    expect(admin.reply_markup.inline_keyboard).toEqual([[{ text: '➡️ Yana 3 tasiga yuborish', callback_data: `ld:m:${r.lead.id}` }]]);
  });

  it("yetib bormagan xabar sanalmaydi va qolganlarga xalaqit bermaydi; takroriy so'rovda hech kimga yozilmaydi", async () => {
    h.blocked.add(1);
    h.broken.add(2);
    const r = await setup();
    expect(r).toMatchObject({ fresh: true, sent: 1 });
    expect([to(1), to(2), to(3)].map((x) => x.length)).toEqual([1, 1, 1]);
    expect(to(ADMIN)[0].text).toContain('3 ta advokatga yuborildi, 1 tasiga yetib bordi');
    expect([...r.lead.sentTo].sort()).toEqual([1, 2, 3]); // xabar yetmagan advokat ham kabinetida ko'radi
    h.sent.length = 0;
    expect(await F.submitLead(ask())).toMatchObject({ fresh: false, sent: 0, lead: { id: r.lead.id } });
    expect(h.sent).toEqual([]);
  });

  it("mos advokat yo'q yoki baza ishlamayapti: so'rov yo'qolmaydi — adminlarga boradi", async () => {
    const none = await F.submitLead(ask());
    expect(none).toMatchObject({ fresh: true, sent: 0 });
    expect(to(ADMIN)[0].text).toContain('Mos advokat topilmadi');
    expect(to(ADMIN)[0].reply_markup.inline_keyboard[0][0].callback_data).toBe(`ld:m:${none.lead.id}`);

    h.sent.length = 0;
    h.down = true;
    expect(await F.submitLead(ask({ tgId: 5002 }))).toMatchObject({ fresh: true, sent: 0, lead: { rounds: 0 } });
    expect(to(ADMIN)[0].text).toMatch(/tg:\/\/user\?id=5002[\s\S]*bazaga yozilmadi/);
    expect(to(ADMIN)[0].reply_markup).toBeUndefined(); // bazada yo'q so'rovni qayta yuborib bo'lmaydi
    h.blocked.add(ADMIN);
    await expect(F.submitLead(ask({ tgId: 5003 }))).rejects.toThrow('db down'); // adminga ham yetmadi: fuqaro «qayta urining»ni ko'radi

    h.down = false;
    h.db = null; // baza umuman ulanmagan (mahalliy ishga tushirish)
    expect(await F.submitLead(ask({ tgId: 5004 }))).toMatchObject({ fresh: true, sent: 0, lead: { rounds: 0 } });
  });

  it("qabul qilindi: advokatga kontakt va savol, mijozga advokat (o'z tilida), adminga bir qator", async () => {
    const { lead } = await setup({ lang: 'en' });
    h.sent.length = 0;
    const r = await F.acceptLead(lead.id, 1);
    expect(r).toMatchObject({ result: 'ok', lead: { id: lead.id, takenBy: 1, tgId: 5001 } });
    expect(r.repeat).toBeUndefined();
    expect(h.sent).toHaveLength(3);

    const [client] = to(5001);
    expect(client.text).toMatch(/A lawyer has been found[\s\S]*<b>Advokat A<\/b> \(@adv_1\) has accepted your request\.\nLabour · Tashkent city/);
    expect(client.text.endsWith("\n\n⚠️ Davo does not check the lawyer's licence: ask to see it before you agree, and do not pay in advance.")).toBe(true); // uz va ru — keyingi ikki sinovda
    // Birinchi qatorda — Davo ichidagi yozishma (Mini App), ikkinchisida — Telegram
    expect(client.reply_markup.inline_keyboard).toEqual([[{ text: '💬 Chat in Davo', web_app: { url: F.chatUrl(lead.id) } }], [{ text: '✍️ Message the lawyer', url: 'https://t.me/adv_1' }]]);
    expect(F.chatUrl(lead.id)).toMatch(new RegExp(`/app\\?v=.+&open=chat&lead=${lead.id}$`));
    const [mine] = to(1);
    expect(mine.text).toMatch(/Запрос ваш[\s\S]*Клиент: <a href="tg:\/\/user\?id=5001">Nodira Karimova<\/a> \(@nodira_k\)[\s\S]*«Oylik &amp; ta'til puli berilmadi»[\s\S]*Клиент получил ваше имя/);
    expect(mine.reply_markup.inline_keyboard).toEqual([[{ text: '💬 Чат в Davo', web_app: { url: F.chatUrl(lead.id) } }], [{ text: '✍️ Написать клиенту', url: 'https://t.me/nodira_k' }]]);
    const [note] = to(ADMIN);
    expect(note.text).toBe(`✅ So'rov №${lead.id}: <a href="tg://user?id=1">Advokat A</a> (@adv_1) qabul qildi. Mijoz: <a href="tg://user?id=5001">Nodira Karimova</a> (@nodira_k).`);

    h.sent.length = 0;
    expect(await F.acceptLead(lead.id, 1)).toMatchObject({ result: 'ok', repeat: true, lead: { takenBy: 1 } }); // qayta bosildi
    expect(await F.acceptLead(lead.id, 2)).toEqual({ result: 'taken' });
    expect(await F.acceptLead(lead.id, 4)).toEqual({ result: 'not_yours' });
    expect(await F.acceptLead(lead.id, 999)).toEqual({ result: 'not_lawyer' });
    expect(await F.acceptLead('zzzzzzzzzz', 2)).toEqual({ result: 'gone' });
    expect(h.sent).toEqual([]); // bu natijalarda hech kimga xabar ketmaydi
  });

  it("mijozga xabar yetmasa ham advokat kontaktni oladi; username'siz mijozga profil havolasi qoladi", async () => {
    const { lead } = await setup({ username: null });
    h.sent.length = 0;
    h.blocked.add(5001);
    expect((await F.acceptLead(lead.id, 3)).result).toBe('ok');
    const [mine] = to(3);
    expect(mine.text).toMatch(/So'rov sizniki[\s\S]*Mijoz: <a href="tg:\/\/user\?id=5001">Nodira Karimova<\/a>\n[\s\S]*Mijozga xabarimiz yetmadi/);
    expect(mine.reply_markup.inline_keyboard).toEqual([[{ text: '💬 Davo ichida yozishish', web_app: { url: F.chatUrl(lead.id) } }]]); // username yo'q: Telegram tugmasi yo'q
    expect(to(ADMIN)[0].text).toContain('⚠️ Mijozga xabar yetmadi.');
    expect(to(5001)[0].text.endsWith("\n\n⚠️ Davo advokatlik guvohnomasini tekshirmaydi: kelishishdan oldin guvohnomani so'rang, oldindan pul o'tkazmang.")).toBe(true);
  });

  it("admin «yana yuborish»ni bosadi: faqat yangi advokatlarga boradi", async () => {
    await addLawyers(lawyer(5), lawyer(6));
    const { lead } = await setup({ lang: 'ru' });
    h.sent.length = 0;
    h.blocked.add([1, 2, 3, 5, 6].find((id) => !lead.sentTo.includes(id))!);
    const more = (await F.resendLead(lead.id))!;
    const added = more.lead.sentTo.slice(3);
    expect(added).toHaveLength(2);
    expect(more.sent).toBe(1); // ikkitadan bittasi botni to'xtatib qo'ygan
    expect(h.sent.map((m) => m.body.chat_id).sort()).toEqual([...added].sort());
    for (const m of h.sent) {
      expect(m.body.reply_markup.inline_keyboard[0][0].callback_data).toBe(`ld:t:${lead.id}`);
      for (const s of secrets) expect(flat(m.body, lead.id)).not.toContain(s);
    }
    h.sent.length = 0;
    expect((await F.resendLead(lead.id))!.sent).toBe(1); // yo'nalish tugadi — boshqa yo'nalishdagi advokatga
    expect((await F.resendLead(lead.id))!.sent).toBe(0);
    await F.acceptLead(lead.id, added[0]);
    expect(to(5001)[0].text.endsWith('\n\n⚠️ Davo не проверяет адвокатское удостоверение: попросите показать его до того, как договоритесь, и не переводите деньги заранее.')).toBe(true);
    expect(await F.resendLead(lead.id)).toBeNull();
    expect(await F.resendLead('zzzzzzzzzz')).toBeNull();
  });
});

describe("kutib turgan so'rovlar yangi advokatga (offerWaiting)", () => {
  const key = (n: number) => `waiting${String(n).padStart(3, '0')}`;
  const seed = (n: number, minutesAgo: number, extra: Record<string, unknown> = {}) => h.db.doc(`leads/${key(n)}`).set({ ...L.draftLead(ask({ tgId: 6000 + n }), T0 - minutesAgo * 60_000), id: key(n), rounds: 1, ...extra });
  const offered = () => to(7).map((m) => m.reply_markup.inline_keyboard[0][0].callback_data.slice(5));
  // Yangi advokat (7, rus tilini tanlagan) va unga mos 4 ta so'rov (yangisidan eskisiga: 4, 3, 2, 1). Bazada ulardan oldin 45 ta olti kunlik, hech kim qabul qilmagan (to'lgan) so'rov turadi: ular yangilarini to'sib qo'ymasligi kerak
  beforeEach(async () => {
    await addLawyers(lawyer(7), lawyer(8, { status: 'pending' }));
    await h.db.doc('accounts/7').set({ langPick: 'ru', lang: 'en' });
    await Promise.all([...Array.from({ length: 45 }, (_, i) => seed(100 + i, 6 * 24 * 60 + i, { sentTo: [1, 2, 3] })), seed(1, 300), seed(2, 200, { area: null }), seed(3, 100, { sentTo: [1, 2] }), seed(4, 50, { sentTo: [1] })]);
  });

  it("o'z yo'nalishidagi, hali 3 ta advokatga yetmagan eng yangi 3 ta so'rov — odatdagi taklif bilan; bir so'rov bir marta", async () => {
    vi.setSystemTime(T0 + 2 * 24 * HOUR); // ikki kun o'tdi: to'lgan 45 ta so'rov 7 kundan eskirdi — endi so'nggi 7 kunda 40 tadan kam so'rov bor
    // Taklif qilinmaydiganlari: boshqa yo'nalish, 3 ta advokatga yetgan, qabul qilingan, advokatning o'z so'rovi, unga yuborilgan, 7 kundan eski
    await Promise.all([seed(5, 10, { area: 'oila' }), seed(6, 9, { sentTo: [1, 2, 3] }), seed(7, 8, { status: 'taken', takenBy: 1, sentTo: [1] }), seed(8, 7, { tgId: 7 }), seed(9, 6, { sentTo: [7] }), seed(10, 5.5 * 24 * 60)]);
    const others = () => JSON.stringify([5, 6, 7, 8, 9, 10].map((n) => doc(`leads/${key(n)}`)));
    const before = others();
    expect(await F.offerWaiting(7)).toBe(3);
    expect(offered()).toEqual([key(4), key(3), key(2)]);
    for (const m of to(7)) {
      expect(m.text).toMatch(/Новый запрос от клиента[\s\S]*Ikki oydan beri oylik berishmayapti/); // advokat tanlagan tilda
      expect(m.reply_markup.inline_keyboard[1][0].web_app.url).toContain('open=cabinet');
      for (const s of ['Nodira', 'Karimova', 'nodira_k', '600']) expect(JSON.stringify(m)).not.toContain(s); // mijoz kimligisiz
    }
    expect(h.sent).toHaveLength(3); // boshqa hech kimga yozilmaydi
    expect(doc(`leads/${key(3)}`)).toMatchObject({ sentTo: [1, 2, 7], status: 'open', rounds: 1 });
    expect(doc('lawyers/7')).toMatchObject({ leadsSent: 3, lastLeadAt: T0 + 2 * 24 * HOUR });
    expect(await F.offerWaiting(7)).toBe(1); // qolgan bittasi; taklif qilinganlar qaytarilmaydi
    expect(offered()).toEqual([key(4), key(3), key(2), key(1)]);
    expect([await F.offerWaiting(7), others()]).toEqual([0, before]);
    expect((await L.takeLead(key(4), 7)).result).toBe('ok'); // taklif qilingan so'rovni endi qabul qila oladi
  });

  it("xato chiqarmaydi; yetib bormagan taklif ham kabinetda qoladi; shu orada qabul qilingan so'rov o'tkazib yuboriladi", async () => {
    expect([await F.offerWaiting(8), await F.offerWaiting(404), await F.offerWaiting(NaN)]).toEqual([0, 0, 0]); // ro'yxatda emas
    h.down = true;
    expect([await F.offerWaiting(7), h.sent]).toEqual([0, []]); // baza javob bermadi
    h.down = false;
    afterQuery(() => h.db.doc(`leads/${key(4)}`).set({ status: 'taken', takenBy: 1, takenAt: T0 }, { merge: true }));
    h.blocked.add(7);
    expect(await F.offerWaiting(7)).toBe(0); // advokat botni to'xtatib qo'ygan: xabar yetmadi...
    expect((await L.cabinetOf(7))!.leads.map((l) => l.id)).toEqual([key(3), key(2)]); // ...lekin so'rovlar kabinetida
    expect([doc(`leads/${key(4)}`).sentTo, doc('lawyers/7').leadsSent]).toEqual([[1], 2]); // boshqa advokat ulgurgan so'rov biriktirilmadi
  });

  it("ikki marta bir vaqtda chaqirilsa ham har bir so'rov bir marta taklif qilinadi", async () => {
    const [a, b] = await Promise.all([F.offerWaiting(7), F.offerWaiting(7)]);
    expect(a + b).toBe(3);
    expect([...offered()].sort()).toEqual([key(2), key(3), key(4)]);
    expect([doc(`leads/${key(4)}`).sentTo, doc('lawyers/7').leadsSent]).toEqual([[1, 7], 3]);
  });
});
