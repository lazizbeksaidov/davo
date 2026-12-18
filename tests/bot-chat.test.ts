import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/server/store.js', () => ({ getDb: async () => null, incrementWindow: async () => null, recordEvent: async () => {}, toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10) }));
vi.mock('../src/server/guide.js', () => ({ researchGuide: async () => null }));
vi.mock('../src/server/telegram.js', () => ({ APP_URL: 'https://example.test', MINI_APP_URL: 'https://example.test/?v=test', tg: async () => ({ ok: true }), tgDownload: async () => null }));

const { applyActions, normalize, quotaLeft, readyDocument, BOT_LIMITS } = await import('../src/server/bot-chat');

const NOW = Date.UTC(2026, 11, 18, 12);
const base = { messages: [{ role: 'user' as const, text: 'a' }], updated: NOW, day: '2026-12-18', text: 3, voice: 1 };

describe('botdagi suhbat holati', () => {
  it('yangi foydalanuvchi — bo\'sh holat', () => expect(normalize(undefined, NOW)).toMatchObject({ messages: [], text: 0, voice: 0 }));
  it('shu kuni hisoblagich va suhbat saqlanadi', () => expect(normalize(base, NOW + 3_600_000)).toMatchObject({ text: 3, voice: 1, messages: base.messages }));
  it('ertasi kuni hisoblagich nolga tushadi', () => expect(normalize(base, NOW + 20 * 3_600_000)).toMatchObject({ text: 0, voice: 0, messages: base.messages }));
  it('bir sutkadan keyin suhbat unutiladi', () => expect(normalize({ ...base, ws: { kind: 'document', id: 'x' } }, NOW + 25 * 3_600_000)).toMatchObject({ messages: [], ws: undefined }));
  it('limit: bepul va obuna', () => {
    expect(quotaLeft({ ...base, text: BOT_LIMITS.free.text }, 'text', false)).toBe(0);
    expect(quotaLeft({ ...base, text: BOT_LIMITS.free.text }, 'text', true)).toBeGreaterThan(100);
    expect(quotaLeft(base, 'voice', false)).toBe(BOT_LIMITS.free.voice - 1);
  });
});

describe('vosita holati', () => {
  it('bir xil hujjat uchun qiymatlar ustma-ust qo\'shiladi', () => {
    const a = applyActions(undefined, [{ type: 'draft_document', id: 'ish_haqi_talab', values: { debt: '5500000' } }]);
    const b = applyActions(a, [{ type: 'draft_document', id: 'ish_haqi_talab', values: { employer: 'Namuna MChJ' } }]);
    expect(b).toEqual({ kind: 'document', id: 'ish_haqi_talab', values: { debt: '5500000', employer: 'Namuna MChJ' } });
  });
  it('boshqa vosita ochilsa eski qiymatlar o\'tmaydi', () => {
    const a = applyActions({ kind: 'calculator', id: 'aliment', values: { income: '5' } }, [{ type: 'open_calculator', id: 'tatil', values: { days: '21' } }]);
    expect(a).toEqual({ kind: 'calculator', id: 'tatil', values: { days: '21' } });
  });
  it('xizmat va advokat ochilishi vositani o\'zgartirmaydi', () => {
    const ws = { kind: 'document', id: 'qarz_davo', values: {} };
    expect(applyActions(ws, [{ type: 'open_service', id: 'e_sud' }])).toBe(ws);
  });
  it('ariza faqat barcha majburiy maydonlar to\'lganda tayyor', () => {
    const full = { employer: 'Namuna MChJ', plaintiff: 'A B', plaintiff_address: 'Toshkent', position: 'Ishchi', months: 'oktabr–noyabr 2026', debt: '5500000' };
    expect(readyDocument({ kind: 'document', id: 'ish_haqi_talab', values: full })?.id).toBe('ish_haqi_talab');
    expect(readyDocument({ kind: 'document', id: 'ish_haqi_talab', values: { ...full, employer: '' } })).toBeNull();
    expect(readyDocument({ kind: 'calculator', id: 'aliment', values: {} })).toBeNull();
  });
});

describe('qaytarib o\'qish va chatga moslash', async () => {
  const { executeTool, readBack } = await import('../src/agent/tools');
  const { forChat } = await import('../src/server/bot-chat');
  it('tuzatilgan summa qaytarib aytiladi', () => {
    const r = executeTool('draft_document', { id: 'ish_haqi_talab', values: { debt: '5500000', months: 'oktabr–noyabr' } }, { openId: 'ish_haqi_talab', prev: { debt: '6000000', months: 'oktabr–noyabr' } });
    expect(r.say).toContain("Yozib qo'ydim: to'lanmagan summa — 5 500 000 so'm.");
    expect(r.say).toContain('Endi ayting');
  });
  it("o'zgarmagan maydon takrorlanmaydi, sana KK.OO.YYYY ko'rinishida", () => {
    const fields = [
      { key: 'debt', label: 'Qarz summasi', type: 'money' },
      { key: 'from', label: 'Qaytarish sanasi', type: 'date' },
    ];
    expect(readBack(fields, { debt: '100' }, { debt: '100', from: '2026-09-01' })).toBe('qaytarish sanasi — 01.09.2026');
  });
  it('botda "ekran" so\'zi ishlatilmaydi', () => {
    expect(forChat('"Ariza" qoralamasini ekranda ochdim. Avval ayting: sud nomi.')).toBe('"Ariza" tayyorlashni boshladim. Avval ayting: sud nomi.');
    expect(forChat("Ariza tayyor. Ekranda tekshirib ko'ring: yuklab olishingiz yoki Telegram'ga yuborishingiz mumkin.")).toBe('Ariza tayyor. Faylni hozir yuboraman.');
  });
});
