import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './helpers/fake-db';

// Baza, Telegram, model va nutq xizmatlari o'rnida boshqariladigan soxta nusxalar: bot mantiqi haqiqiy xizmatlarsiz tekshiriladi
const h = vi.hoisted(() => ({
  sent: [] as { method: string; body: Record<string, any> }[],
  counters: new Map<string, number>(),
  /** Umumiy hisoblagich javob bermayapti (baza sekin yoki kvota tugagan) */
  countersDown: false,
  /** Kunlik umumiy chegarasi tugagan xizmatlar */
  spent: new Set<string>(),
  budgetCalls: [] as [string, number][],
  accounts: new Map<number, Record<string, any>>(),
  admins: [900] as number[],
  replyOk: true,
}));
const fdb = fakeDb();

vi.mock('../src/server/store.js', () => ({
  getDb: vi.fn(async () => null),
  dbHealthy: vi.fn(() => true),
  incrementWindow: vi.fn(async (key: string, _sec: number, by = 1) => {
    if (h.countersDown) return null;
    h.counters.set(key, (h.counters.get(key) ?? 0) + by);
    return h.counters.get(key)!;
  }),
  recordEvent: vi.fn(async () => {}),
  toshkentDay: (t = Date.now()) => new Date(t + 5 * 3600_000).toISOString().slice(0, 10),
}));
vi.mock('../src/server/guide.js', () => ({ researchGuide: vi.fn(async () => null) }));
vi.mock('../src/server/telegram.js', () => ({
  APP_URL: 'https://example.test',
  MINI_APP_URL: 'https://example.test/?v=test',
  tg: vi.fn(async (method: string, body: any) => {
    h.sent.push({ method, body: body instanceof FormData ? Object.fromEntries(body.entries()) : body });
    return method === 'sendMessage' && !h.replyOk ? { ok: false, description: 'Forbidden: bot was blocked by the user' } : { ok: true };
  }),
  tgDownload: vi.fn(async () => null),
}));
vi.mock('../src/server/ratelimit.js', () => ({
  withinBudget: vi.fn(async (name: string, amount = 1) => {
    h.budgetCalls.push([name, amount]);
    return !h.spent.has(name);
  }),
  // Obunachi va admin: sanaladi, lekin to'xtatilmaydi; obunasiz — o'z ulushi tugasa to'xtatiladi (haqiqiy hisob limits.test.ts da sinalgan)
  withinBudgetAs: vi.fn(async (name: string, who: string, amount = 1) => {
    h.budgetCalls.push([name, amount]);
    return who !== 'free' || !h.spent.has(name);
  }),
}));
vi.mock('../src/server/answer.js', async (orig) => ({ ...(await orig<typeof import('../src/server/answer')>()), answer: vi.fn() }));
vi.mock('../src/server/speech.js', () => ({ transcribe: vi.fn(), synthesize: vi.fn() }));
vi.mock('../src/server/analyze.js', async (orig) => ({ ...(await orig<typeof import('../src/server/analyze')>()), analyzeDocument: vi.fn() }));
vi.mock('../src/server/billing.js', async (orig) => {
  const real = await orig<typeof import('../src/server/billing')>();
  return {
    ...real,
    adminIds: vi.fn(async () => h.admins),
    getAccount: vi.fn(async (id: number) => h.accounts.get(id)),
    hasPro: async (id: number, acc?: { plan?: string; proUntil?: number }) => real.isPro(acc) || h.admins.includes(id),
  };
});

const { applyActions, normalize, quotaLeft, readyDocument, BOT_LIMITS, chatText, chatVoice, limitText, resetChat, resetChatMemory } = await import('../src/server/bot-chat');
const { chatDocument, DOC_LIMITS } = await import('../src/server/bot-docs');
const { pickLang, resetBotLang } = await import('../src/server/bot-lang');
const store = await import('../src/server/store.js');
const telegram = await import('../src/server/telegram.js');
const guide = await import('../src/server/guide.js');
const speech = await import('../src/server/speech.js');
const analyze = await import('../src/server/analyze.js');
const { answer } = await import('../src/server/answer.js');

const NOW = Date.UTC(2026, 11, 18, 12);
const base = { messages: [{ role: 'user' as const, text: 'a' }], updated: NOW, day: '2026-12-18', text: 3, voice: 1 };

describe('botdagi suhbat holati', () => {
  it('yangi foydalanuvchi — bo\'sh holat', () => expect(normalize(undefined, NOW)).toMatchObject({ messages: [], text: 0, voice: 0 }));
  it('shu kuni hisoblagich va suhbat saqlanadi', () => expect(normalize(base, NOW + 3_600_000)).toMatchObject({ text: 3, voice: 1, messages: base.messages }));
  it('ertasi kuni hisoblagich nolga tushadi', () => expect(normalize({ ...base, doc: 2 }, NOW + 20 * 3_600_000)).toMatchObject({ text: 0, voice: 0, doc: 0, messages: base.messages }));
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
  it("tuzatilgan sana o'qib bo'lmasa eski sana qolmaydi: hujjat eski sana bilan «tayyor» bo'lib yuborilmaydi", () => {
    const prev = { given: '2026-01-10', from: '2026-03-05' };
    const r = executeTool('draft_document', { id: 'qarz_davo', values: { from: '31.02.2026' } }, { openId: 'qarz_davo', prev });
    expect((r.action as { values: Record<string, string> }).values).toEqual({ from: '' });
    expect(r.say).toContain('Endi ayting');
    expect(r.say).not.toContain('—  '); // bo'sh qiymat qaytarib o'qilmaydi
    const ws = applyActions({ kind: 'document', id: 'qarz_davo', values: prev }, [r.action as never]);
    expect(ws?.values?.from).toBe('');
    expect(readyDocument(ws)).toBeNull();
  });
  it("o'qib bo'lmagan ixtiyoriy sana jimgina «bugun» bo'lib qolmaydi: qayta so'raladi, hech narsa yozilmagan bo'lsa «yozib qo'ydim» deyilmaydi", () => {
    const prev = { debt: '10000000', from: '2026-01-10' };
    const r = executeTool('open_calculator', { id: 'qarz_foiz', values: { to: '5-mart' } }, { openId: 'qarz_foiz', prev });
    expect(r.result).toEqual({ missing: ['Hisob sanasi'] }); // natija (bugungi kungacha hisoblangan summa) chiqmadi
    expect((r.action as { values: Record<string, string> }).values).toEqual({ to: '' });
    expect(r.say).toBe('Endi ayting: hisob sanasi.');
    // O'qiladigan sana — odatdagidek hisoblanadi; sana yozilmagan bo'lsa — bugungi kungacha
    expect(executeTool('open_calculator', { id: 'qarz_foiz', values: { to: '10.06.2026' } }, { openId: 'qarz_foiz', prev }).result).toHaveProperty('natija');
    expect(executeTool('open_calculator', { id: 'qarz_foiz', values: {} }, { openId: 'qarz_foiz', prev }).result).toHaveProperty('natija');
    // Majburiy sana o'qilmasa ham «yozib qo'ydim» yo'q
    expect(executeTool('open_calculator', { id: 'qarz_foiz', values: { from: 'kecha' } }, { openId: 'qarz_foiz', prev: { debt: '10000000' } }).say).toBe("Endi ayting: qaytarish kerak bo'lgan sana.");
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

// ---------- savol-javob oqimi: umumiy chegaralar, hisobga olish, ovoz, tillar ----------

const CHAT = 101;
const USER = 101;
const QUESTION = 'Qoʻshnim devorimni buzdi, nima qilay';
const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const texts = () => h.sent.filter((s) => s.method === 'sendMessage').map((s) => s.body.text as string);
const last = () => [...h.sent].reverse().find((s) => s.method === 'sendMessage')!;
const buttons = (m: { body: Record<string, any> } | undefined) => ((m?.body.reply_markup?.inline_keyboard ?? []) as Record<string, any>[][]).flat();
const state = (id = USER) => fdb.docs.get(`botChats/${id}`);
const budgets = (name: string) => h.budgetCalls.filter((c) => c[0] === name);
const says = (reply: string, actions: unknown[] = [], lang = 'uz') => ({ reply, actions, source: 'llm', lang }) as never;
/** Model javob bermadi va zaxira yo'l ham hech narsa ochmadi (answer.ts shartnomasi) */
const down = (lang = 'uz') => ({ reply: lang === 'ru' ? 'Сейчас я не могу ответить.' : 'Hozir javob bera olmayapman.', actions: [], source: 'fallback', lang, unavailable: true }) as never;
const VOICE = { file_id: 'V1', duration: 7, mime_type: 'audio/ogg', file_size: 40_000 };
const AUDIO = new Uint8Array([1, 2, 3, 4]);

beforeEach(() => {
  h.sent.length = 0;
  h.counters.clear();
  h.countersDown = false;
  h.spent.clear();
  h.budgetCalls.length = 0;
  h.accounts.clear();
  h.admins = [900];
  h.replyOk = true;
  fdb.docs.clear();
  resetBotLang();
  resetChatMemory();
  vi.mocked(store.getDb).mockReset().mockResolvedValue(fdb as never);
  vi.mocked(store.dbHealthy).mockReset().mockReturnValue(true);
  vi.mocked(answer).mockReset().mockResolvedValue(says('Sudga murojaat qilishingiz mumkin.'));
  vi.mocked(guide.researchGuide).mockReset().mockResolvedValue(null);
  vi.mocked(speech.transcribe).mockReset().mockResolvedValue({ text: QUESTION });
  vi.mocked(speech.synthesize).mockReset().mockResolvedValue(new Response(new Uint8Array([9, 9])));
  vi.mocked(telegram.tgDownload).mockReset().mockResolvedValue(AUDIO);
  vi.mocked(analyze.analyzeDocument).mockReset();
});
afterEach(() => void vi.useRealTimers());

describe('bot: kunlik umumiy chegaralar (sayt bilan bitta hisob)', () => {
  it('javob oldidan «agent» chegarasi sanaladi; javob yetgach savol limitga yoziladi', async () => {
    await chatText(CHAT, USER, QUESTION);
    expect(h.budgetCalls).toEqual([['agent', 1]]);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(["Sudga murojaat qilishingiz mumkin.\n\nBu ma'lumot uchun, yuridik maslahat emas."]);
    expect(state()).toMatchObject({ text: 1, voice: 0 });
    expect(state()!.messages.map((m: { text: string }) => m.text)).toEqual([QUESTION, 'Sudga murojaat qilishingiz mumkin.']);
  });

  it('javoblar chegarasi tugagan: model chaqirilmaydi, halol xabar keladi, obuna taklif qilinmaydi, savol limitga yozilmaydi', async () => {
    h.spent.add('agent');
    await chatText(CHAT, USER, QUESTION);
    expect(answer).not.toHaveBeenCalled();
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('Bugungi javoblar chegarasi tugadi');
    expect(texts()[0]).not.toContain('yuridik maslahat emas'); // bu javob emas — ogohlantirish qo'shilmaydi
    expect(JSON.stringify(last().body.reply_markup)).not.toContain('"sub"');
    expect(state()).toBeUndefined(); // savol limitga ham, suhbatga ham yozilmadi
    // Limit tugaguncha qayta-qayta yozsa ham «bepul savollar tugadi» demaydi — halol xabar qoladi
    for (let i = 0; i < 4; i++) await chatText(CHAT, USER, QUESTION);
    expect(texts().every((t) => t.includes('Bugungi javoblar chegarasi tugadi'))).toBe(true);
  });

  it('chegara tugaganda ham pulsiz zaxira yo\'l ishlaydi: kalit so\'z bo\'yicha kalkulyator ochiladi', async () => {
    h.spent.add('agent');
    await chatText(CHAT, USER, 'Aliment qancha boʻladi, oyligi 5 million, 2 bola');
    expect(answer).not.toHaveBeenCalled();
    expect(texts()[0]).not.toContain('chegarasi tugadi');
    expect(state()).toMatchObject({ text: 1, ws: { kind: 'calculator', id: 'aliment' } });
  });

  it('admin umumiy chegarada to\'xtatilmaydi (namoyish paytida ham javob beradi)', async () => {
    h.spent.add('agent');
    await chatText(900, 900, QUESTION);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(texts()[0]).toContain('Sudga murojaat qilishingiz mumkin.');
  });

  it("obunachi botda ham umumiy chegarada to'xtatilmaydi (saytdagidek), lekin sanaladi: javob, ovoz va hujjat tahlili", async () => {
    for (const k of ['agent', 'stt', 'tts', 'ttsChars', 'analyze', 'guide']) h.spent.add(k);
    h.accounts.set(202, { plan: 'pro', proUntil: Date.now() + 86_400_000 });
    await chatText(202, 202, QUESTION);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(texts()[0]).toContain('Sudga murojaat qilishingiz mumkin.');
    await chatVoice(202, 202, VOICE);
    expect(answer).toHaveBeenCalledTimes(2);
    expect(h.sent.some((s) => s.method === 'sendVoice')).toBe(true);
    expect(h.budgetCalls).toEqual([['agent', 1], ['stt', 1], ['agent', 1], ['tts', 1], ['ttsChars', 'Sudga murojaat qilishingiz mumkin.'.length]]);
    vi.mocked(telegram.tgDownload).mockResolvedValue(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])); // JPEG boshi
    vi.mocked(analyze.analyzeDocument).mockResolvedValueOnce('not_document');
    await chatDocument(202, 202, 'F1', 'uz');
    expect(analyze.analyzeDocument).toHaveBeenCalledTimes(1);
    // Obunasiz odam shu holatda avvalgidek halol «bugungi chegara tugadi» ni oladi
    await chatText(CHAT, USER, QUESTION);
    expect(texts().at(-1)).toContain('Bugungi javoblar chegarasi tugadi');
  });

  it('limiti tugagan hisob umumiy chegarani sarflay olmaydi', async () => {
    fdb.docs.set(`botChats/${USER}`, { messages: [], updated: Date.now(), day: today(), text: BOT_LIMITS.free.text, voice: 0 });
    await chatText(CHAT, USER, QUESTION);
    expect(texts()[0]).toContain('Bugungi bepul savollar tugadi');
    expect(h.budgetCalls).toEqual([]);
    expect(h.counters.size).toBe(0); // holat bo'yicha rad etilgan xabar bazaga hech narsa yozmaydi
    // Holat eskirgan bo'lsa ham (bir vaqtda kelgan xabarlar) urinishlar hisobi to'xtatadi — umumiy chegaraga yetib bormaydi
    fdb.docs.clear();
    h.counters.set(`botq:text:${USER}:${today()}`, BOT_LIMITS.free.text + 5);
    await chatText(CHAT, USER, QUESTION);
    expect(texts()[1]).toContain("Bugun javob chiqmagan urinishlar juda ko'p bo'ldi");
    expect(h.budgetCalls).toEqual([]);
    expect(answer).not.toHaveBeenCalled();
  });

  it('qo\'llanma oldidan «guide» chegarasi; tugagan bo\'lsa qidiruv chaqirilmaydi va odam kutib qolmaydi', async () => {
    const ask = { type: 'show_guide', title: 'Qoʻshni bilan nizo', question: QUESTION };
    vi.mocked(answer).mockResolvedValue(says("Qadam-baqadam qo'llanmani tayyorlayapman.", [ask]));
    vi.mocked(guide.researchGuide).mockResolvedValue({ summary: 'Qisqa javob', steps: [{ title: 'Yozma talab', detail: '' }], documents: [], where: '', deadline: '', basis: [], conclusion: '', sources: [] } as never);
    await chatText(CHAT, USER, QUESTION);
    expect(budgets('guide')).toEqual([['guide', 1]]);
    expect(guide.researchGuide).toHaveBeenCalledTimes(1);
    expect(texts()[1]).toContain('QOʻSHNI BILAN NIZO');

    h.sent.length = 0;
    h.spent.add('guide');
    await chatText(CHAT, USER, QUESTION);
    expect(guide.researchGuide).toHaveBeenCalledTimes(1); // ikkinchi marta chaqirilmadi
    expect(texts()).toHaveLength(2);
    expect(texts()[1]).toBe("Qo'llanmani tayyorlab bo'lmadi.");
  });

  it('ovozli savol: «stt» va «agent» chegaralari tanishdan oldin; ovozli javob belgilar soni bo\'yicha sanaladi', async () => {
    await chatVoice(CHAT, USER, VOICE);
    expect(h.budgetCalls).toEqual([['stt', 1], ['agent', 1], ['tts', 1], ['ttsChars', 'Sudga murojaat qilishingiz mumkin.'.length]]); // ovozli javob: chaqiruv va belgilar
    expect(speech.transcribe).toHaveBeenCalledTimes(1);
    expect(h.sent.map((s) => s.method)).toEqual(['sendChatAction', 'sendMessage', 'sendMessage', 'sendVoice']);
    expect(state()).toMatchObject({ text: 0, voice: 1 });
  });

  it('nutqni tanish chegarasi tugagan: pullik tanish chaqirilmaydi, yozib yuborish so\'raladi; limit kamaymaydi', async () => {
    h.spent.add('stt');
    await chatVoice(CHAT, USER, VOICE);
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    expect(texts()).toEqual(['Hozir ovozli xabarni tinglay olmayapman. Savolingizni yozib yuboring.']);
    expect(state()).toBeUndefined();
  });

  it('javoblar chegarasi tugagan: ovoz ham tanilmaydi (tanish puli bekorga ketmasin)', async () => {
    h.spent.add('agent');
    await chatVoice(CHAT, USER, VOICE);
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect(texts()[0]).toContain('hozir javob bera olmayapman');
    expect(texts()[0]).toContain('Ertaga yana yozing');
    expect(JSON.stringify(last().body.reply_markup)).not.toContain('"sub"');
  });

  it('ovoz belgilari chegarasi tugagan: javob faqat matn bilan', async () => {
    h.spent.add('ttsChars');
    await chatVoice(CHAT, USER, VOICE);
    expect(speech.synthesize).not.toHaveBeenCalled();
    expect(h.sent.some((s) => s.method === 'sendVoice')).toBe(false);
    expect(texts()[1]).toContain('Sudga murojaat qilishingiz mumkin.');
    expect(state()).toMatchObject({ voice: 1 });
  });
});

describe('bot: javobsiz qolgan savol hisobga olinmaydi', () => {
  it('model javob bermasa: halol gap, obuna taklifisiz; bepul savollar kamaymaydi', async () => {
    vi.mocked(answer).mockResolvedValue(down());
    for (let i = 0; i < BOT_LIMITS.free.text + 1; i++) await chatText(CHAT, USER, QUESTION);
    // Oltinchi xabar ham «bepul savollar tugadi» emas
    expect(texts()).toEqual(Array(BOT_LIMITS.free.text + 1).fill('Hozir javob bera olmayapman.'));
    expect(buttons(last()).map((b) => b.callback_data ?? 'app')).toEqual(['app', 'new']);
    expect(state()).toBeUndefined();
    // Model qaytdi: odamning beshta bepul savoli joyida
    vi.mocked(answer).mockResolvedValue(says('Mana javob.'));
    h.sent.length = 0;
    await chatText(CHAT, USER, QUESTION);
    expect(texts()[0]).toContain('Mana javob.');
    expect(state()).toMatchObject({ text: 1 });
  });

  it('javobsiz urinishlar ham cheksiz emas: limitdan 5 ta ko\'p urinishdan keyin to\'xtatiladi', async () => {
    vi.mocked(answer).mockResolvedValue(down());
    for (let i = 0; i < BOT_LIMITS.free.text + 5; i++) await chatText(CHAT, USER, QUESTION);
    expect(answer).toHaveBeenCalledTimes(BOT_LIMITS.free.text + 5);
    await chatText(CHAT, USER, QUESTION);
    expect(answer).toHaveBeenCalledTimes(BOT_LIMITS.free.text + 5); // model endi chaqirilmaydi
    // Birorta ham javob yetmagan: «bepul savollar tugadi, obuna oling» emas — halol gap, obuna tugmasisiz
    expect(texts().at(-1)).toContain("Bugun javob chiqmagan urinishlar juda ko'p bo'ldi");
    expect(texts().at(-1)).not.toContain('obuna');
    expect(buttons(last()).map((b) => b.callback_data ?? 'app')).toEqual(['app', 'new']);
  });

  it('ovozli savolga model javob bermasa: ovozli savollar kamaymaydi, ovoz ham chiqarilmaydi', async () => {
    vi.mocked(answer).mockResolvedValue(down());
    for (let i = 0; i < BOT_LIMITS.free.voice + 1; i++) await chatVoice(CHAT, USER, VOICE);
    expect(texts().filter((t) => t === 'Hozir javob bera olmayapman.')).toHaveLength(BOT_LIMITS.free.voice + 1);
    expect(speech.synthesize).not.toHaveBeenCalled();
    expect(state()).toBeUndefined();
  });

  it('javob Telegram\'ga yetib bormasa: xato yuqoriga chiqadi, savol hisobga olinmaydi', async () => {
    h.replyOk = false;
    await expect(chatText(CHAT, USER, QUESTION)).rejects.toThrow('javob yuborilmadi');
    expect(state()).toBeUndefined();
  });

  it('model vaqtga sig\'masa jim qolmaydi: «hozir javob bera olmayapman» va savol hisobga olinmaydi', async () => {
    vi.useFakeTimers();
    vi.mocked(answer).mockReturnValue(new Promise(() => {})); // model javob bermay turibdi
    const run = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    const work = chatText(CHAT, USER, QUESTION, run);
    await vi.advanceTimersByTimeAsync(44_100);
    await work;
    expect(texts()).toEqual(['Hozir javob bera olmayapman. Bir necha daqiqadan keyin qayta yozing. Kalkulyatorlar va arizalar ilovada ishlayapti.']);
    expect(run.answered).toBe(true); // odam xabar oldi: api/telegram.ts ikkinchi xabar yubormaydi
    expect(state()).toBeUndefined();
  });

  it('javob yetgach qo\'llanma xato bersa: «qayta yuboring» emas, qo\'llanmaning o\'z qisqa xabari (javob berilgan deb hisoblanadi)', async () => {
    vi.mocked(answer).mockResolvedValue(says("Qo'llanmani tayyorlayapman.", [{ type: 'show_guide', title: 'Nizo', question: QUESTION }]));
    vi.mocked(guide.researchGuide).mockRejectedValue(new Error('telegram timeout'));
    const run = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    await chatText(CHAT, USER, QUESTION, run);
    expect(texts()[1]).toBe("Qo'llanmani tayyorlab bo'lmadi.");
    expect(run.answered).toBe(true);
  });

  it('yakuniy xabarni Telegram rad etsa (ok: false) javob berilgan deb hisoblanmaydi', async () => {
    h.replyOk = false;
    const run = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    await chatVoice(CHAT, USER, { file_id: 'V9', duration: 120 }, run);
    expect(run.answered).toBe(false);
    h.replyOk = true;
  });

  it('vaqt kam qolgan bo\'lsa qo\'llanma boshlanmaydi: pullik qidiruv bekorga ketmaydi, odamga qisqa xabar boradi', async () => {
    vi.mocked(answer).mockResolvedValue(says("Qo'llanmani tayyorlayapman.", [{ type: 'show_guide', title: 'Nizo', question: QUESTION }]));
    const run = { until: Date.now() + 15_000 } as { until: number; answered?: boolean };
    await chatText(CHAT, USER, QUESTION, run);
    expect(budgets('guide')).toEqual([]);
    expect(guide.researchGuide).not.toHaveBeenCalled();
    expect(texts()[1]).toBe("Qo'llanmani tayyorlab bo'lmadi.");
    expect(run.answered).toBe(true);
  });
});

describe('bot: baza javob bermasa ham savol javobsiz qolmaydi', () => {
  it('holatni o\'qib bo\'lmasa: javob beriladi, bo\'sh holat bazadagi suhbat ustidan yozilmaydi', async () => {
    const broken = { ...fdb, doc: (path: string) => ({ ...fdb.doc(path), get: async () => Promise.reject(new Error('RESOURCE_EXHAUSTED')) }) };
    vi.mocked(store.getDb).mockResolvedValue(broken as never);
    fdb.docs.set(`botChats/${USER}`, { messages: [{ role: 'user', text: 'eski suhbat' }], updated: Date.now(), day: today(), text: 2, voice: 0 });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await chatText(CHAT, USER, QUESTION);
    err.mockRestore();
    expect(texts()[0]).toContain('Sudga murojaat qilishingiz mumkin.');
    expect(state()).toMatchObject({ text: 2, messages: [{ role: 'user', text: 'eski suhbat' }] });
  });

  it('holatni o\'qish osilib qolsa 2,5 soniyadan ortiq kutilmaydi', async () => {
    vi.useFakeTimers();
    const hanging = { ...fdb, doc: (path: string) => ({ ...fdb.doc(path), get: () => new Promise(() => {}) }) };
    vi.mocked(store.getDb).mockResolvedValue(hanging as never);
    const work = chatText(CHAT, USER, QUESTION);
    await vi.advanceTimersByTimeAsync(2_600);
    await work;
    expect(texts()[0]).toContain('Sudga murojaat qilishingiz mumkin.');
  });

  it('baza hozir javob bermayotgan bo\'lsa (uzgich ochiq) holat yozilmaydi — javob kechikmaydi', async () => {
    vi.mocked(store.dbHealthy).mockReturnValue(false);
    await chatText(CHAT, USER, QUESTION);
    expect(texts()[0]).toContain('Sudga murojaat qilishingiz mumkin.');
    expect(state()).toBeUndefined();
  });

  it('umumiy hisoblagich javob bermasa limit o\'chib qolmaydi: urinishlar shu server xotirasida sanaladi', async () => {
    h.countersDown = true;
    vi.mocked(store.getDb).mockResolvedValue(null); // holat ham yo'q
    const tries = BOT_LIMITS.free.text + 5;
    for (let i = 0; i < tries + 2; i++) await chatText(CHAT, USER, QUESTION);
    expect(answer).toHaveBeenCalledTimes(tries);
    expect(texts().at(-1)).toContain("Bugun javob chiqmagan urinishlar juda ko'p bo'ldi");
  });

  it('/yangi: bazaga yozish osilib qolsa ham bot javob beradi', async () => {
    vi.useFakeTimers();
    const hanging = { ...fdb, doc: (path: string) => ({ ...fdb.doc(path), set: () => new Promise(() => {}) }) };
    vi.mocked(store.getDb).mockResolvedValue(hanging as never);
    const work = resetChat(USER);
    await vi.advanceTimersByTimeAsync(2_600);
    await expect(work).resolves.toBeUndefined();
  });
});

describe('bot: ovozli xabar uzunligi yuboruvchi aytgan soniyaga emas, fayl hajmiga qarab', () => {
  it('1 MB dan katta yozuv «5 soniya» deb yuborilsa ham tanishga bormaydi', async () => {
    await chatVoice(CHAT, USER, { file_id: 'V9', duration: 5, file_size: 5_900_000 });
    expect(texts()).toEqual(["Ovozli xabar 90 soniyadan qisqa bo'lsin (fayl juda katta bo'lsa ham qabul qilinmaydi). Asosiy gapni qisqa qilib, ovozli xabar bilan ayting."]);
    expect(telegram.tgDownload).not.toHaveBeenCalled();
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect(h.counters.size).toBe(0); // urinish ham sanalmadi
  });

  it('fayl sifatida yuborilgan audio (MP3, 1,3 MB, 80 soniya) rad etilmaydi: unga 1,6 MB chegara', async () => {
    await chatVoice(CHAT, USER, { file_id: 'A1', duration: 80, file_size: 1_300_000, mime_type: 'audio/mpeg' });
    expect(vi.mocked(telegram.tgDownload).mock.calls).toEqual([['A1', 1_600_000]]);
    expect(speech.transcribe).toHaveBeenCalledTimes(1);
  });

  it('hajmi aytilmagan fayl 1 MB chegarasi bilan yuklanadi; sig\'masa — «qisqa bo\'lsin»', async () => {
    vi.mocked(telegram.tgDownload).mockResolvedValue(null);
    await chatVoice(CHAT, USER, { file_id: 'V9' });
    expect(vi.mocked(telegram.tgDownload).mock.calls).toEqual([['V9', 1_000_000]]);
    expect(texts()).toEqual(["Ovozli xabar 90 soniyadan qisqa bo'lsin (fayl juda katta bo'lsa ham qabul qilinmaydi). Asosiy gapni qisqa qilib, ovozli xabar bilan ayting."]);
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect(h.budgetCalls).toEqual([]);
  });

  it('aytilgan 91 soniya avvalgidek rad etiladi; kichik yozuv yuklanmasa — «tinglay olmayapman» (limit kamaymaydi)', async () => {
    await chatVoice(CHAT, USER, { file_id: 'V9', duration: 91, file_size: 10_000 });
    expect(texts()[0]).toContain('90 soniyadan qisqa');
    vi.mocked(telegram.tgDownload).mockResolvedValue(null);
    await chatVoice(CHAT, USER, VOICE);
    expect(texts()[1]).toBe('Hozir ovozli xabarni tinglay olmayapman. Savolingizni yozib yuboring.');
    expect(speech.transcribe).not.toHaveBeenCalled();
    expect(state()).toBeUndefined();
  });

  it('tanish xizmati xato bersa — «tinglay olmayapman»; gap eshitilmasa — «tanib bo\'lmadi»; ikkalasi ham urinish sifatida sanaladi', async () => {
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ error: 'upstream_500' }).mockResolvedValueOnce({ text: '' });
    await chatVoice(CHAT, USER, VOICE);
    await chatVoice(CHAT, USER, VOICE);
    expect(texts()).toEqual(['Hozir ovozli xabarni tinglay olmayapman. Savolingizni yozib yuboring.', "Ovozni tanib bo'lmadi. Yana bir bor, sokinroq joyda ayting yoki yozib yuboring."]);
    expect(h.counters.get(`botq:voice:${USER}:${today()}`)).toBe(2);
    expect(state()).toBeUndefined(); // ovozli savollar limiti kamaymadi
    // Shovqin yuborib tanish xizmatini cheksiz ishlatib bo'lmaydi: limitdan 3 ta ko'p urinishdan keyin to'xtatiladi
    vi.mocked(speech.transcribe).mockResolvedValue({ text: '' });
    for (let i = 0; i < 10; i++) await chatVoice(CHAT, USER, VOICE);
    expect(speech.transcribe).toHaveBeenCalledTimes(BOT_LIMITS.free.voice + 3);
    // Ovozli savollar limiti hali bor (birorta javob yetmagan): obuna taklifi emas, yozib yuborish so'raladi
    expect(texts().at(-1)).toBe("Bugun javob chiqmagan ovozli urinishlar juda ko'p bo'ldi. Savolingizni yozib yuboring.");
    expect(buttons(last()).some((b) => b.callback_data === 'sub')).toBe(false);
    // Javoblar yetkazilib, limit haqiqatan tugagan bo'lsa — avvalgidek «bepul ovozli xabarlar tugadi» va obuna
    fdb.docs.set(`botChats/${USER}`, { messages: [], updated: Date.now(), day: today(), text: 0, voice: BOT_LIMITS.free.voice });
    await chatVoice(CHAT, USER, VOICE);
    expect(texts().at(-1)).toContain('Bugungi bepul ovozli xabarlar tugadi');
    expect(buttons(last()).some((b) => b.callback_data === 'sub')).toBe(true);
  });
});

describe('bot: limit va ovoz xabarlari odam tanlagan tilda', () => {
  it("o'zbekcha matnlar avvalgidek", () => {
    expect(limitText('text')).toBe("Bugungi bepul savollar tugadi. Ertaga yana ochiladi — yoki obuna bilan kuniga 150 tagacha so'rashingiz mumkin.");
    expect(limitText('voice')).toBe("Bugungi bepul ovozli xabarlar tugadi. Ertaga yana ochiladi — yoki obuna bilan kuniga 30 tagacha so'rashingiz mumkin.");
    expect(limitText('text', true)).toBe('Bugungi savollar limiti tugadi (kuniga 150 ta). Ertaga yana ochiladi.');
    expect(limitText('voice', true, 'uz')).toBe('Bugungi ovozli xabarlar limiti tugadi (kuniga 30 ta). Ertaga yana ochiladi.');
  });

  it('rus va ingliz tilida: limit xabari va tugmalari', async () => {
    fdb.docs.set(`botChats/${USER}`, { messages: [], updated: Date.now(), day: today(), text: 5, voice: 3 });
    await pickLang(USER, 'ru');
    await chatText(CHAT, USER, 'Мне не платят зарплату');
    expect(texts()[0]).toBe('Бесплатные вопросы на сегодня закончились. Завтра откроются снова — или с подпиской можно задавать до 150 в день.');
    expect(buttons(last()).map((b) => b.text)).toEqual(['⭐ Подписка', '🎙 Открыть в приложении']);
    await chatVoice(CHAT, USER, VOICE);
    expect(texts()[1]).toBe('Бесплатные голосовые сообщения на сегодня закончились. Завтра откроются снова — или с подпиской можно задавать до 30 в день.');
    await pickLang(USER, 'en');
    await chatText(CHAT, USER, 'My salary is not paid');
    expect(texts()[2]).toBe("Today's free questions are used up. They reset tomorrow — or with a subscription you can ask up to 150 a day.");
    expect(buttons(last()).map((b) => b.text)).toEqual(['⭐ Subscribe', '🎙 Open in the app']);
    expect(limitText('voice', true, 'en')).toBe("Today's limit of voice messages is used up (30 a day). It resets tomorrow.");
    expect(limitText('text', true, 'ru')).toBe('Лимит вопросов на сегодня исчерпан (150 в день). Завтра откроется снова.');
  });

  it('ovoz xabarlari rus va ingliz tilida', async () => {
    await pickLang(USER, 'ru');
    await chatVoice(CHAT, USER, { file_id: 'V9', duration: 120 });
    vi.mocked(speech.transcribe).mockResolvedValueOnce({ text: '' }).mockResolvedValueOnce({ error: 'timeout' });
    await chatVoice(CHAT, USER, VOICE);
    await chatVoice(CHAT, USER, VOICE);
    expect(texts()).toEqual([
      'Голосовое сообщение должно быть короче 90 секунд (слишком большой файл тоже не принимается). Скажите главное коротко голосовым сообщением.',
      'Не удалось разобрать голос. Скажите ещё раз в более тихом месте или напишите текстом.',
      'Сейчас не могу прослушать голосовое сообщение. Напишите вопрос текстом.',
    ]);
    await pickLang(USER, 'en');
    h.sent.length = 0;
    await chatVoice(CHAT, USER, { file_id: 'V9', duration: 120 });
    h.spent.add('agent');
    await chatVoice(CHAT, USER, VOICE);
    expect(texts()).toEqual([
      'The voice message must be shorter than 90 seconds (a very large file is not accepted either). Say the main point briefly in a voice message.',
      'There were too many questions today, so I cannot answer right now. Please write again tomorrow. The calculators and applications in the app are working.',
    ]);
  });

  it('javob ostidagi tugmalar javob tilida; til aniqlanmasa model odamning bot tilini oladi', async () => {
    vi.mocked(answer).mockResolvedValue(says('Вы можете обратиться в суд.', [], 'ru'));
    await pickLang(USER, 'ru');
    await chatText(CHAT, USER, 'Мне два месяца не платят зарплату');
    expect(texts()[0]).toBe('Вы можете обратиться в суд.\n\nЭто справочная информация, а не юридическая консультация.');
    expect(buttons(last()).map((b) => b.text)).toEqual(['🎙 Открыть в приложении', '🔄 Новый вопрос']);
    expect(vi.mocked(answer).mock.calls[0][2]).toBe('ru');
    // Model ishlamaganda ham tugmalar javob tilida
    vi.mocked(answer).mockResolvedValue(down('ru'));
    await chatText(CHAT, USER, 'Что мне делать?');
    expect(texts()[1]).toBe('Сейчас я не могу ответить.');
    expect(buttons(last()).map((b) => b.text)).toEqual(['🎙 Открыть в приложении', '🔄 Новый вопрос']);
  });
});

// ---------- hujjat tahlili ----------

const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3);
const ANALYSIS = { docType: 'Ijara shartnomasi', summary: 'Uy ijarasi.', facts: [], risks: [{ level: 'high', title: 'Jarima', detail: 'Katta jarima' }], missing: ['Muddat'], advice: ['Advokatga koʻrsating'] };

describe('bot: hujjat tahlili', () => {
  beforeEach(() => {
    vi.mocked(telegram.tgDownload).mockResolvedValue(JPEG);
    vi.mocked(analyze.analyzeDocument).mockResolvedValue(ANALYSIS as never);
  });

  it('tahlil natija bergandagina kunlik limitga yoziladi; xizmat ishlamasa — yozilmaydi', async () => {
    vi.mocked(analyze.analyzeDocument).mockResolvedValue(null);
    for (let i = 0; i < DOC_LIMITS.free; i++) await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(texts().filter((t) => t.startsWith('Tahlil qilib bo‘lmadi'))).toHaveLength(DOC_LIMITS.free);
    expect(state()?.doc ?? 0).toBe(0);
    // Ikki marta ishlamagan tahlildan keyin uchinchisi «limit tugadi» emas — tahlil qilinadi
    vi.mocked(analyze.analyzeDocument).mockResolvedValue(ANALYSIS as never);
    h.sent.length = 0;
    await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(texts()[0]).toBe("Hujjatni o'qiyapman… 10–30 soniya.");
    expect(texts()[1]).toContain('IJARA SHARTNOMASI');
    expect(state()).toMatchObject({ doc: 1 });
    expect(budgets('analyze')).toHaveLength(DOC_LIMITS.free + 1);
  });

  it('kunlik limit: yetkazilgan tahlillar soni bo\'yicha; undan keyin fayl yuklanmaydi ham', async () => {
    for (let i = 0; i < DOC_LIMITS.free; i++) await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(state()).toMatchObject({ doc: DOC_LIMITS.free });
    vi.mocked(telegram.tgDownload).mockClear();
    h.sent.length = 0;
    await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(texts()).toEqual([`Bugungi hujjat tahlillari tugadi (kuniga ${DOC_LIMITS.free} ta). Ertaga yana ochiladi.`]);
    expect(buttons(last()).map((b) => b.callback_data)).toEqual(['sub']);
    expect(telegram.tgDownload).not.toHaveBeenCalled();
    expect(analyze.analyzeDocument).toHaveBeenCalledTimes(DOC_LIMITS.free);
  });

  it('xizmat ishlamayotganda urinishlar cheksiz emas: limitdan 2 ta ko\'p urinishdan keyin to\'xtatiladi', async () => {
    vi.mocked(analyze.analyzeDocument).mockResolvedValue(null);
    for (let i = 0; i < DOC_LIMITS.free + 4; i++) await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(analyze.analyzeDocument).toHaveBeenCalledTimes(DOC_LIMITS.free + 2);
    // Birorta tahlil chiqmagan: «limitingiz tugadi, obuna oling» emas — obuna tugmasisiz halol xabar
    expect(texts().at(-1)).toContain("Bugun hujjat tahlillari juda ko'p bo'ldi");
    expect(last().body.reply_markup).toBeUndefined();
  });

  it('umumiy kunlik chegara tugagan: halol xabar, obuna tugmasisiz; tahlil chaqirilmaydi va limitga yozilmaydi', async () => {
    h.spent.add('analyze');
    await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(texts()).toEqual(["Bugun hujjat tahlillari juda ko'p bo'ldi — hozir tekshira olmayapman. Ertaga yana yuboring."]);
    expect(last().body.reply_markup).toBeUndefined();
    expect(analyze.analyzeDocument).not.toHaveBeenCalled();
    expect(state()?.doc ?? 0).toBe(0);
    await chatDocument(CHAT, USER, 'F1', 'ru');
    expect(texts()[1]).toBe('Сегодня было слишком много проверок документов — сейчас проверить не могу. Отправьте документ завтра.');
  });

  it('rasm ham, PDF ham bo\'lmagan yoki juda katta fayl urinish sifatida sanalmaydi', async () => {
    vi.mocked(telegram.tgDownload).mockResolvedValueOnce(new TextEncoder().encode('MZ-bu-dastur')).mockResolvedValueOnce(null);
    await chatDocument(CHAT, USER, 'F1', 'uz');
    await chatDocument(CHAT, USER, 'F2', 'uz');
    expect(texts()).toEqual(['Faqat rasm (JPG, PNG) yoki PDF qabul qilinadi.', 'Fayl juda katta. 4 MB gacha rasm yoki PDF yuboring.']);
    expect(h.counters.size).toBe(0);
    expect(h.budgetCalls).toEqual([]);
  });

  it('20 sahifadan uzun yoki 1,5 MB dan katta PDF tahlilga yuborilmaydi — sababi aniq aytiladi', async () => {
    const pages = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Pages /Count 45 >> endobj');
    const heavy = new Uint8Array(1.6 * 1024 * 1024);
    heavy.set(new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Pages /Count 3 >> endobj'));
    vi.mocked(telegram.tgDownload).mockResolvedValueOnce(pages).mockResolvedValueOnce(heavy).mockResolvedValueOnce(pages);
    await chatDocument(CHAT, USER, 'F1', 'uz');
    await chatDocument(CHAT, USER, 'F2', 'uz');
    await chatDocument(CHAT, USER, 'F3', 'en');
    expect(texts()).toEqual([
      "PDF 20 sahifadan ko'p. Eng muhim sahifalarini rasm qilib yoki qisqaroq PDF qilib yuboring.",
      'PDF fayl juda katta. 1,5 MB gacha PDF yoki sahifalarning rasmini yuboring.',
      'The PDF has more than 20 pages. Send photos of the most important pages or a shorter PDF.',
    ]);
    expect(analyze.analyzeDocument).not.toHaveBeenCalled();
    expect(h.budgetCalls).toEqual([]);
  });

  it('«bu hujjat emas» — bajarilgan tahlil: limitga yoziladi; obunachiga to\'liq, bepul tarifda qulflangan natija', async () => {
    vi.mocked(analyze.analyzeDocument).mockResolvedValueOnce('not_document');
    await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(texts().at(-1)).toContain('Bu hujjatga o‘xshamadi');
    expect(state()).toMatchObject({ doc: 1 });
    await chatDocument(CHAT, USER, 'F1', 'uz');
    expect(buttons(last()).map((b) => b.callback_data)).toEqual(['sub']); // bepul tarif: qolgan bandlar obunada
    h.accounts.set(202, { plan: 'pro', proUntil: Date.now() + 86_400_000 });
    await chatDocument(202, 202, 'F1', 'uz');
    expect(last().body.reply_markup).toBeUndefined();
    expect(texts().at(-1)).toContain('Katta jarima');
  });

  it('tahlil vaqtga sig\'masa jim qolmaydi: «tahlil qilib bo\'lmadi», limitga yozilmaydi', async () => {
    vi.useFakeTimers();
    vi.mocked(analyze.analyzeDocument).mockReturnValue(new Promise(() => {}));
    const run = { until: Date.now() + 50_000 } as { until: number; answered?: boolean };
    const work = chatDocument(CHAT, USER, 'F1', 'uz', run);
    await vi.advanceTimersByTimeAsync(45_100);
    await work;
    expect(texts().at(-1)).toBe('Tahlil qilib bo‘lmadi. Qayta urinib ko‘ring.');
    expect(run.answered).toBe(true);
    expect(state()?.doc ?? 0).toBe(0);
  });
});

describe('bot: uzun matn', () => {
  it("1200 belgidan uzun matn: javobda «faqat boshini o'qidim» va rasm/PDF yuborish taklifi; ogohlantirish oxirida qoladi", async () => {
    await chatText(CHAT, USER, 'Shartnoma matni. '.repeat(100));
    const text = texts()[0];
    expect(text).toContain("faqat boshini o'qidim");
    expect(text).toContain('rasm yoki PDF');
    expect(text.endsWith("Bu ma'lumot uchun, yuridik maslahat emas.")).toBe(true);
    h.sent.length = 0;
    await chatText(CHAT, USER, QUESTION);
    expect(texts()[0]).not.toContain("faqat boshini o'qidim");
  });
});

describe('zaxira javob (model ishlamaganda yoki javoblar chegarasi tugaganda)', async () => {
  const { answerOffline } = await import('../src/server/answer');
  type Turn = { role: 'user' | 'assistant'; text: string };
  /** Bir odam ketma-ket so'raydi: har javobdan keyin ochiq vosita botdagidek yangilanadi */
  const talk = (questions: string[], lang: 'uz' | 'ru' | 'en' = 'uz') => {
    const turns: Turn[] = [];
    let ws: ReturnType<typeof applyActions>;
    return questions.map((q) => {
      turns.push({ role: 'user', text: q });
      const out = answerOffline(turns, ws, lang);
      ws = applyActions(ws, out.actions);
      turns.push({ role: 'assistant', text: out.reply });
      return out;
    });
  };

  it("har savol o'z so'zlari bo'yicha yo'naltiriladi: kun boshidagi «aliment» keyingi savollarni o'ziga tortmaydi", () => {
    const outs = talk(['Aliment qancha bo‘ladi?', 'Qarzimni qaytarmayapti', 'Ikki oylik maoshimni bermayapti, talabnoma yozib bering', 'Davlat boji qancha?']);
    expect(outs.map((o) => (o.actions[0] as { id?: string } | undefined)?.id)).toEqual(['aliment', 'qarz_foiz', 'ish_haqi_talab', 'davlat_boji']);
  });

  it("mavzusiz davom xabari suhbat mavzusida qoladi; «ha, yozib bering» ochiq kalkulyatordan arizaga o'tadi", () => {
    const outs = talk(['Aliment qancha bo‘ladi?', 'Oyligi 5 million, 2 ta bola', 'Ha, yozib bering']);
    expect(outs[1].actions[0]).toMatchObject({ type: 'open_calculator', id: 'aliment', values: { income: 5_000_000, children: 2 } });
    expect(outs[2].actions[0]).toMatchObject({ type: 'draft_document', id: 'aliment_davo' });
  });

  it("rus va ingliz tilidagi odam zaxira javobni o'z tilida oladi (o'zbekcha emas)", () => {
    const ru = talk(['Сколько алиментов при доходе 5 миллионов и 2 детях? aliment', 'Подготовить заявление', 'Куда подавать?'], 'ru');
    expect(ru.map((o) => o.actions[0]?.type)).toEqual(['open_calculator', 'draft_document', 'open_service']);
    expect(ru.map((o) => o.lang)).toEqual(['ru', 'ru', 'ru']);
    expect(ru[1].reply).toContain('черновик заявления');
    expect(ru[2].reply).toContain('официальный сайт');
    for (const o of ru) expect(o.reply).not.toMatch(/ochdim|topshirasiz/);
    const en = talk(['How much alimony? aliment', 'Prepare the application', 'Where do I submit?'], 'en');
    expect(en.map((o) => o.reply)).toEqual([
      'I opened the calculator. If any details are missing, tell me and I will calculate.',
      'I opened a draft of the application. If any details are missing, tell me and I will fill them in.',
      'You submit the finished application through this official website.',
    ]);
  });
});
