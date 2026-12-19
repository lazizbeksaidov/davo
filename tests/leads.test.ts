// Fuqaro so'rovlari: advokat tanlash (sof funksiya), ma'lumot qatlami va to'liq oqim — xotiradagi baza va soxta Telegram bilan.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';
import type { LawyerDoc } from '../src/server/lawyers';
import type { LeadWant } from '../src/server/leads';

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
 * helpers/fake-db faqat `==`, `<`, `>` ni biladi; kabinet so'rovi `array-contains` ishlatadi — u shu yerda qo'shiladi.
 * Bazada murakkab indeks yo'q: ikki shartli so'rov haqiqiy bazada ishlamaydi, shuning uchun bu yerda ham xato beradi.
 */
function leadsDb() {
  const base = fakeDb();
  const query = (col: string, filter?: [string, string, unknown], max = Infinity): any => ({
    where: (field: string, op: string, value: unknown) => {
      if (filter) throw new Error('murakkab indeks kerak');
      return query(col, [field, op, value], max);
    },
    limit: (n: number) => query(col, filter, n),
    get: async () => {
      const hit = (d: Record<string, any>) => !filter || (filter[1] === '==' ? d[filter[0]] === filter[2] : filter[1] === 'array-contains' && Array.isArray(d[filter[0]]) && d[filter[0]].includes(filter[2]));
      const docs = [...base.docs].filter(([p, d]) => p.startsWith(`${col}/`) && p.split('/').length === 2 && hit(d)).slice(0, max);
      return { empty: !docs.length, size: docs.length, docs: docs.map(([, d]) => ({ data: () => ({ ...d }) })) };
    },
  });
  return { ...base, collection: (name: string) => query(name) };
}

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 19, 6);
const doc = (path: string) => h.db.docs.get(path);
const lawyer = (tgId: number, extra: Partial<LawyerDoc> = {}): LawyerDoc => ({ tgId, name: `Advokat ${tgId}`, username: `adv_${tgId}`, area: 'mehnat', region: 'Toshkent shahri', status: 'approved', createdAt: 1, ...extra });
const addLawyers = async (...list: LawyerDoc[]) => {
  for (const l of list) await h.db.doc(`lawyers/${l.tgId}`).set(l);
};
const ids = (list: { tgId: number }[]) => list.map((l) => l.tgId);
const ask = (extra: Record<string, unknown> = {}) => ({ tgId: 5001, name: 'Nodira Karimova', username: 'nodira_k' as string | null, lang: 'uz' as const, area: 'mehnat', text: 'Ikki oydan beri oylik berishmayapti', ...extra });
const leadCount = () => [...h.db.docs.keys()].filter((p: string) => p.startsWith('leads/')).length;
/** Shu chatga yuborilgan xabarlar */
const to = (chatId: number) => h.sent.filter((m) => m.body.chat_id === chatId).map((m) => m.body);
/** Matn ko'rinishi, so'rov ID'sisiz: tasodifiy ID ichida izlanayotgan raqamlar uchrab qolishi mumkin */
const flat = (value: unknown, leadId: string) => JSON.stringify(value).replaceAll(leadId, '');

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

describe("pickLawyers: so'rov kimlarga boradi", () => {
  const pick = (list: LawyerDoc[], want: Partial<LeadWant> = {}, n?: number, rnd: () => number = () => 0.5) => ids(L.pickLawyers(list, { area: null, region: null, exclude: [], ...want }, n, rnd));
  /** Oldindan ma'lum "tasodif": har chaqiruvda navbatdagi qiymat */
  const dice = (...values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length];
  };

  it('faqat tasdiqlangan advokatlar', () => {
    const list = [lawyer(1, { status: 'pending' }), lawyer(2, { status: 'rejected' }), lawyer(3, { status: 'draft' }), lawyer(4)];
    expect(pick(list, { area: 'mehnat' })).toEqual([4]);
  });

  it("yo'nalish bo'yicha tanlanadi; kam bo'lsa boshqa yo'nalishdan to'ldirilmaydi", () => {
    const list = [lawyer(1, { area: 'oila' }), lawyer(2), lawyer(3, { area: 'oila' }), lawyer(4), lawyer(5, { area: 'uy' })];
    expect(pick(list, { area: 'mehnat' })).toEqual([2, 4]);
  });

  it("yo'nalishda advokat umuman bo'lmasa yoki yo'nalish noma'lum bo'lsa — qolganlar", () => {
    const list = [lawyer(1, { area: 'oila' }), lawyer(2), lawyer(3, { area: 'uy' }), lawyer(4, { area: 'jinoyat', status: 'pending' })];
    expect(pick(list, { area: 'jinoyat' })).toEqual([1, 2, 3]); // jinoyat bo'yicha yagona advokat hali tasdiqlanmagan
    expect(pick(list, { area: null })).toEqual([1, 2, 3]);
  });

  it("yo'nalishdagi hamma advokat so'rovni olib bo'lgan bo'lsa — boshqa yo'nalishdagilarga o'tadi", () => {
    const list = [lawyer(1), lawyer(2), lawyer(3, { area: 'oila' })];
    expect(pick(list, { area: 'mehnat', exclude: [1] })).toEqual([2]);
    expect(pick(list, { area: 'mehnat', exclude: [1, 2] })).toEqual([3]);
    expect(pick(list, { area: 'mehnat', exclude: [1, 2, 3] })).toEqual([]);
  });

  it('avval shu hududdagilar — boshqa hududdagi uzoqroq kutgan bo‘lsa ham', () => {
    const list = [lawyer(1), lawyer(2, { region: 'Buxoro', lastLeadAt: 900 }), lawyer(3, { region: 'Buxoro', lastLeadAt: 100 }), lawyer(4, { lastLeadAt: 50 })];
    expect(pick(list, { region: 'Buxoro' })).toEqual([3, 2, 1]);
    expect(pick(list, { region: 'Buxoro' }, 2)).toEqual([3, 2]);
    expect(pick(list, { region: null })).toEqual([1, 4, 3]); // hudud tanlanmagan — faqat navbat
  });

  it("navbat: hech so'rov olmagan eng oldinda, keyin eng uzoq kutgan", () => {
    const list = [lawyer(1, { lastLeadAt: 300 }), lawyer(2), lawyer(3, { lastLeadAt: 100 }), lawyer(4, { lastLeadAt: 200 })];
    expect(pick(list)).toEqual([2, 3, 4]);
    expect(pick(list, { exclude: [2, 3] })).toEqual([4, 1]); // yuborilganlar qayta tanlanmaydi
  });

  it('teng bo‘lganda tartibni rnd hal qiladi; rnd navbat va hududdan ustun emas', () => {
    const same = [lawyer(1), lawyer(2), lawyer(3)];
    expect(pick(same, {}, 3, dice(0.9, 0.1, 0.5))).toEqual([2, 3, 1]);
    expect(pick(same, {}, 2, dice(0.2, 0.9, 0.1))).toEqual([3, 1]);
    expect(pick([lawyer(1, { lastLeadAt: 100 }), lawyer(2, { lastLeadAt: 200 })], {}, 3, dice(0.99, 0.01))).toEqual([1, 2]);
    expect(pick([lawyer(1), lawyer(2, { region: 'Buxoro' })], { region: 'Buxoro' }, 3, dice(0.01, 0.99))).toEqual([2, 1]);
  });

  it("soni: odatda 3 ta; kam bo'lsa — borini; 0 yoki manfiy — hech kim", () => {
    const list = [1, 2, 3, 4, 5].map((id) => lawyer(id, { lastLeadAt: id }));
    expect(pick(list)).toEqual([1, 2, 3]);
    expect(pick(list, {}, 10)).toEqual([1, 2, 3, 4, 5]);
    expect(pick(list.slice(0, 2))).toEqual([1, 2]);
    expect(pick(list, {}, 0)).toEqual([]);
    expect(pick(list, {}, -2)).toEqual([]);
    expect(pick([], { area: 'mehnat' })).toEqual([]);
  });

  it("kirish ro'yxati o'zgarmaydi", () => {
    const list = [lawyer(1, { lastLeadAt: 5 }), lawyer(2)];
    const before = JSON.stringify(list);
    expect(pick(list)).toEqual([2, 1]);
    expect(JSON.stringify(list)).toBe(before);
  });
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

  it("advokatning o'z so'rovi o'ziga bormaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(6, { area: 'oila' }));
    expect((await L.createLead(ask({ tgId: 1 }))).lead.sentTo).toEqual([2]);
    // Yo'nalishdagi yagona advokat — so'rovchining o'zi: so'rov egasiz qolmaydi, boshqalarga boradi
    expect([...(await L.createLead(ask({ tgId: 6, area: 'oila' }))).lead.sentTo].sort()).toEqual([1, 2]);
  });

  it("sutkasiga bitta ochiq so'rov: qayta bosish yangisini yaratmaydi", async () => {
    await addLawyers(lawyer(1), lawyer(2));
    const first = await L.createLead(ask());
    vi.setSystemTime(T0 + 23 * HOUR);
    const again = await L.createLead(ask({ area: 'oila', text: 'Boshqa savol' }));
    expect(again).toMatchObject({ fresh: false, lawyers: [], lead: { id: first.lead.id, area: 'mehnat' } });
    expect(leadCount()).toBe(1);
    expect(doc('lawyers/1')).toMatchObject({ leadsSent: 1, lastLeadAt: T0 });
    vi.setSystemTime(T0 + 25 * HOUR);
    const next = await L.createLead(ask());
    expect(next.fresh).toBe(true);
    expect(next.lead.id).not.toBe(first.lead.id);
    expect(doc('lawyerRequests/5001')).toMatchObject({ at: T0 + 25 * HOUR, leadId: next.lead.id });
  });

  it("advokat qabul qilgach yangi so'rov yuborish mumkin; eski tartibdagi yozuv to'sqinlik qilmaydi", async () => {
    await addLawyers(lawyer(1));
    const first = await L.createLead(ask());
    expect((await L.takeLead(first.lead.id, 1)).result).toBe('ok');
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
    expect(await L.dispatchLead('abcdefghij')).toBeNull();
    expect(await L.cabinetOf(1)).toBeNull();
    expect(await L.takeLead('abcdefghij', 1)).toEqual({ result: 'not_lawyer' });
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

    const cab = (await L.cabinetOf(1))!;
    expect(cab.profile).toEqual({ name: 'Advokat 1', username: 'adv_1', area: 'mehnat', region: 'Toshkent shahri' });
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

  it("kabinetda eng ko'pi 40 ta so'rov ko'rinadi", async () => {
    await addLawyers(lawyer(1));
    const base = L.draftLead(ask(), T0);
    for (let i = 0; i < 45; i++) await h.db.doc(`leads/seed${String(i).padStart(6, '0')}`).set({ ...base, id: `seed${String(i).padStart(6, '0')}`, createdAt: T0 + i, sentTo: [1], rounds: 1 });
    const cab = (await L.cabinetOf(1))!;
    expect(cab.stats).toEqual({ received: 45, taken: 0, open: 45 });
    expect(cab.leads).toHaveLength(40);
    expect(cab.leads[0].createdAt).toBe(T0 + 44);
  });
});

describe('oqim: yuborish, qabul qilish, yana yuborish', () => {
  const ADMIN = 900;
  const CABINET = 'https://example.test/?v=test&open=cabinet';
  const secrets = ['Nodira', 'Karimova', 'nodira_k', '5001'];
  const setup = async (extra: Record<string, unknown> = {}) => {
    await addLawyers(lawyer(1), lawyer(2), lawyer(3), lawyer(4, { area: 'oila' }));
    await h.db.doc('accounts/1').set({ lang: 'ru' });
    await h.db.doc('accounts/2').set({ lang: 'en' });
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
      expect(m.text).toContain('Toshkent shahri');
    }
    expect(F.LEAD_CB_RE.exec(to(1)[0].reply_markup.inline_keyboard[0][0].callback_data)?.slice(1)).toEqual(['t', r.lead.id]);
    expect(to(1)[0].text).toMatch(/Новый запрос от клиента[\s\S]*Направление: Трудовое/);
    expect(to(1)[0].reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text)).toEqual(['✅ Принимаю', '🗂 Кабинет']);
    expect(to(2)[0].text).toMatch(/New client request[\s\S]*Area: Labour/);
    expect(to(3)[0].text).toMatch(/Yangi mijoz so'rovi[\s\S]*Yo'nalish: Mehnat/);
    expect(to(4)).toEqual([]);

    const [admin] = to(ADMIN);
    expect(to(ADMIN)).toHaveLength(1);
    for (const s of ['tg://user?id=5001', 'Nodira Karimova', '@nodira_k', `№${r.lead.id}`, 'Advokat 1 (@adv_1)', '3 ta advokatga yuborildi, 3 tasiga yetib bordi']) expect(admin.text).toContain(s);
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
    expect(client.text).toMatch(/A lawyer has been found[\s\S]*<b>Advokat 1<\/b> \(@adv_1\) has accepted your request\.\nLabour · Toshkent shahri/);
    expect(client.reply_markup.inline_keyboard).toEqual([[{ text: '✍️ Message the lawyer', url: 'https://t.me/adv_1' }]]);
    const [mine] = to(1);
    expect(mine.text).toMatch(/Запрос ваш[\s\S]*Клиент: <a href="tg:\/\/user\?id=5001">Nodira Karimova<\/a> \(@nodira_k\)[\s\S]*«Oylik &amp; ta'til puli berilmadi»[\s\S]*Клиент получил ваше имя/);
    expect(mine.reply_markup.inline_keyboard).toEqual([[{ text: '✍️ Написать клиенту', url: 'https://t.me/nodira_k' }]]);
    const [note] = to(ADMIN);
    expect(note.text).toBe(`✅ So'rov №${lead.id}: <a href="tg://user?id=1">Advokat 1</a> (@adv_1) qabul qildi. Mijoz: <a href="tg://user?id=5001">Nodira Karimova</a> (@nodira_k).`);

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
    expect(mine.reply_markup).toBeUndefined();
    expect(to(ADMIN)[0].text).toContain('⚠️ Mijozga xabar yetmadi.');
  });

  it("admin «yana yuborish»ni bosadi: faqat yangi advokatlarga boradi", async () => {
    await addLawyers(lawyer(5), lawyer(6));
    const { lead } = await setup();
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
    expect(await F.resendLead(lead.id)).toBeNull();
    expect(await F.resendLead('zzzzzzzzzz')).toBeNull();
  });
});
