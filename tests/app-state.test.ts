// Ilova holati (store): yopilgan hujjat tashlab yuborilmaydi, kech kelgan tahlil bosh sahifani suhbatga aylantirmaydi,
// qo'llanma chegarasi sababi bilan ko'rsatiladi, til almashganda xato tozalanadi; tahlil matnlarida son shakllari to'g'ri.
import { describe, expect, it, vi } from 'vitest';
import { reducer, type State } from '../src/store';
import { ANALYSIS_LABELS } from '../src/domain/analysis';

const h = vi.hoisted(() => ({ reply: null as null | (() => Response) }));
vi.mock('../src/analytics', () => ({ api: async () => h.reply!() }));
const { loadGuide } = await import('../src/agent/guide');

const empty: State = { messages: [], history: [], status: 'idle', level: 0 };
const run = (s: State, ...acts: Parameters<typeof reducer>[1][]) => acts.reduce(reducer, s);
const doc = { kind: 'document' as const, id: 'zakalat', values: {} };

describe('hujjatni yopish', () => {
  it('suhbat ichida yozilgan hujjat yopilsa qoralama bo‘lib qoladi va qayta ochilganda qiymatlari qaytadi', () => {
    let s = run(empty, { t: 'msg', role: 'user', text: 'Zakalat' }, { t: 'open', ws: doc }, { t: 'set', key: 'egasi', value: 'Karimov A.' });
    s = reducer(s, { t: 'close' });
    expect(s.workspace).toBeUndefined();
    expect(s.history[0]).toMatchObject({ kind: 'document', id: 'zakalat', closed: true, values: { egasi: 'Karimov A.' } });
    // Agent hujjatni qayta ochadi (bo'sh qiymatlar bilan) — yozilgan F.I.Sh. joyida, agent bergan yangi qiymat ham qo'shiladi
    s = reducer(s, { t: 'open', ws: { ...doc, values: { summa: 3_000_000 } } });
    expect(s.workspace?.values).toEqual({ egasi: 'Karimov A.', summa: 3_000_000 });
    expect('closed' in s.workspace!).toBe(false);
    expect(s.history.some((w) => w.closed)).toBe(false);
  });

  it('yopilganda oldingi vosita ochiladi, qoralama esa "orqaga" zanjiriga kirmaydi', () => {
    const calc = { kind: 'calculator' as const, id: 'aliment', values: {} };
    let s = run(empty, { t: 'msg', role: 'user', text: 'x' }, { t: 'open', ws: calc }, { t: 'open', ws: doc }, { t: 'set', key: 'egasi', value: 'A' });
    s = reducer(s, { t: 'close' });
    expect(s.workspace).toMatchObject({ kind: 'calculator', id: 'aliment' });
    expect(s.history).toEqual([expect.objectContaining({ id: 'zakalat', closed: true })]);
    s = reducer(s, { t: 'close' });
    expect(s.workspace).toBeUndefined();
    expect(s.history).toHaveLength(1);
  });

  it("bo'sh hujjat suhbat ichida yopilsa saqlanmaydi (avvalgidek)", () => {
    const s = run(empty, { t: 'msg', role: 'user', text: 'x' }, { t: 'open', ws: doc }, { t: 'close' });
    expect(s.workspace).toBeUndefined();
    expect(s.history).toEqual([]);
  });
});

describe('kech kelgan hujjat tahlili', () => {
  const ready = { t: 'analysis' as const, patch: { status: 'ready' as const }, said: 'Hujjatni ko‘rib chiqdim' };
  it('tahlil oynasi ochiq bo‘lsa natija va xulosa yoziladi', () => {
    const s = run(empty, { t: 'open', ws: { kind: 'analysis', id: 'analysis', values: {} } }, ready);
    expect(s.workspace?.analysis?.status).toBe('ready');
    expect(s.messages.map((m) => m.text)).toEqual(['Hujjatni ko‘rib chiqdim']);
  });
  it('odam "Yangi savol" bosib ketgan bo‘lsa bosh sahifa bo‘sh qoladi', () => {
    const s = run(empty, { t: 'open', ws: { kind: 'analysis', id: 'analysis', values: {} } }, { t: 'reset' }, ready);
    expect(s.messages).toEqual([]);
    expect(s.workspace).toBeUndefined();
  });
});

describe('til almashganda xato tozalanadi', () => {
  it('xato olib tashlanadi, ovoz holatiga tegilmaydi', () => {
    const s = run(empty, { t: 'error', error: 'Слишком много запросов' }, { t: 'status', status: 'listening' }, { t: 'error' });
    expect(s.error).toBeUndefined();
    expect(s.status).toBe('listening');
    expect(reducer(empty, { t: 'error' })).toBe(empty);
  });
});

describe("qo'llanma chegarasi", () => {
  const q = 'Ishdan bo‘shatishdi, nima qilaman?';
  const guideWs = { kind: 'guide' as const, id: 'guide', values: {}, guide: { title: 'Ish', question: q, lang: 'uz' as const, status: 'loading' as const } };
  const load = async (res: () => Response) => {
    h.reply = res;
    let s = reducer(empty, { t: 'open', ws: guideWs });
    await loadGuide((a) => void (s = reducer(s, a)), q, 'uz');
    return s.workspace!.guide!;
  };
  it('kunlik va «kirmaganlar» chegarasida serverning o‘z matni saqlanadi', async () => {
    expect(await load(() => Response.json({ error: 'daily', message: 'Ertaga yana ishlaydi.' }, { status: 429 }))).toMatchObject({ status: 'error', limit: 'daily', message: 'Ertaga yana ishlaydi.' });
    expect(await load(() => Response.json({ error: 'address', message: 'Telegram orqali kiring.' }, { status: 429 }))).toMatchObject({ limit: 'address', message: 'Telegram orqali kiring.' });
  });
  it('oddiy tezlik chegarasi — «rate», boshqa xato — sababsiz', async () => {
    expect(await load(() => Response.json({ error: "Juda ko'p so'rov" }, { status: 429 }))).toMatchObject({ status: 'error', limit: 'rate', message: undefined });
    expect(await load(() => Response.json({ error: 'unavailable' }, { status: 502 }))).toMatchObject({ status: 'error', limit: undefined });
  });
});

describe('tahlil matnlari', () => {
  it('ruscha va inglizcha son shakllari', () => {
    expect(ANALYSIS_LABELS.ru.lockedHint(1)).toMatch(/^Ещё 1 пункт закрыт:/);
    expect(ANALYSIS_LABELS.ru.lockedHint(3)).toMatch(/^Ещё 3 пункта закрыто:/);
    expect(ANALYSIS_LABELS.ru.lockedHint(5)).toMatch(/^Ещё 5 пунктов закрыто:/);
    expect(ANALYSIS_LABELS.ru.lockedHint(11)).toMatch(/^Ещё 11 пунктов закрыто:/);
    expect(ANALYSIS_LABELS.ru.lockedHint(22)).toMatch(/^Ещё 22 пункта закрыто:/);
    expect(ANALYSIS_LABELS.en.lockedHint(1)).toMatch(/^1 more item is locked:/);
    expect(ANALYSIS_LABELS.en.lockedHint(3)).toMatch(/^3 more items are locked:/);
  });
  it('10 daqiqalik chegara «bugungi tahlillar tugadi» demaydi', () => {
    expect(ANALYSIS_LABELS.uz.errors.rate).toMatch(/daqiqadan keyin/);
    expect(ANALYSIS_LABELS.ru.errors.rate).toMatch(/несколько минут/);
    expect(ANALYSIS_LABELS.en.errors.rate).toMatch(/few minutes/);
  });
});
