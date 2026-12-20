// Davo ichidagi yozishma (ilova tomoni): server javobini tushunish, xabarlarni birlashtirish, chuqur havola va AI xulosasi uchun suhbat.
// Faqat sof funksiyalar — brauzer ham, tarmoq ham kerak emas.
import { describe, expect, it } from 'vitest';
import { applyTake, asCabinet, asLead, needBody, summaryTurns } from '../src/components/cabinet/logic';
import {
  asMessage,
  asThread,
  chatLeadOf,
  cleanMessage,
  isLeadId,
  lastAt,
  mergeMessages,
  messagesOutcome,
  msgTime,
  pollEvery,
  sendOutcome,
  showCounter,
  threadsOutcome,
} from '../src/components/chat/logic';
import { CHAT_TEXT } from '../src/components/chat/text';
import { LANGS } from '../src/domain/lang';
import { CHAT_POLL_MS, CHAT_TEXT_MAX, chatQuery, SUMMARY_MAX, SUMMARY_TURN_CHARS, SUMMARY_TURNS_MAX, type ChatMessage } from '../src/domain/chat';

const msg = (id: string, at: number, from: 'client' | 'lawyer' = 'client', text = 'salom'): ChatMessage => ({ id, at, from, text });
const thread = (over: Record<string, unknown> = {}) => ({
  id: 'abc123def0',
  role: 'client',
  status: 'taken',
  area: 'mehnat',
  region: 'Samarqand',
  text: 'Oylik berilmayapti',
  summary: 'Ish beruvchi 3 oy oylik bermagan.',
  createdAt: 1000,
  takenAt: 2000,
  peer: { name: 'Aliyev Vali', username: 'vali_adv', verified: true },
  lastMsgAt: 3000,
  lastFrom: 'lawyer',
  ...over,
});

describe('chuqur havola: ?open=chat&lead=<id>', () => {
  it("botdagi havola ilovada to'g'ri o'qiladi", () => {
    expect(chatLeadOf(`?${chatQuery('abc123def0')}`)).toBe('abc123def0');
    expect(chatLeadOf('?startapp=x&open=chat&lead=0123456789')).toBe('0123456789');
  });
  it("yaroqsiz ID yoki boshqa bo'lim — null", () => {
    expect(chatLeadOf('?open=cabinet&lead=abc123def0')).toBeNull();
    expect(chatLeadOf('?open=chat')).toBeNull();
    expect(chatLeadOf('?open=chat&lead=ABC123DEF0')).toBeNull();
    expect(chatLeadOf('?open=chat&lead=abc123def')).toBeNull();
    expect(chatLeadOf('?open=chat&lead=abc123def0/../x')).toBeNull();
    expect(chatLeadOf('?open=chat&lead=abc123def0%26a')).toBeNull();
    expect(isLeadId('abc123def0')).toBe(true);
    expect(isLeadId(1234567890)).toBe(false);
  });
});

describe('server javobi', () => {
  it("xabar: yaroqsiz maydon bo'lsa tashlanadi, matn chegaralanadi", () => {
    expect(asMessage({ id: 'm1', from: 'lawyer', text: '  Salom \r\n ', at: 5 })).toEqual({ id: 'm1', from: 'lawyer', text: 'Salom', at: 5 });
    expect(asMessage({ id: 'm1', from: 'admin', text: 'x', at: 5 })).toBeNull();
    expect(asMessage({ id: '', from: 'client', text: 'x', at: 5 })).toBeNull();
    expect(asMessage({ id: 'm1', from: 'client', text: '   ', at: 5 })).toBeNull();
    expect(asMessage({ id: 'm1', from: 'client', text: 'x', at: -1 })).toBeNull();
    expect(asMessage({ id: 'm1', from: 'client', text: 'a'.repeat(CHAT_TEXT_MAX + 50), at: 1 })!.text).toHaveLength(CHAT_TEXT_MAX);
    expect(asMessage(null)).toBeNull();
  });

  it('suhbat: belgi faqat aniq true bo\'lsa, xulosa SUMMARY_MAX gacha', () => {
    const th = asThread(thread())!;
    expect(th.peer).toEqual({ name: 'Aliyev Vali', username: 'vali_adv', verified: true });
    expect(asThread(thread({ peer: { name: 'X', verified: 'yes' } }))!.peer!.verified).toBe(false);
    expect(asThread(thread({ peer: null }))!.peer).toBeNull();
    expect(asThread(thread({ summary: 'a'.repeat(SUMMARY_MAX + 10) }))!.summary).toHaveLength(SUMMARY_MAX);
    expect(asThread(thread({ summary: '' }))!.summary).toBeNull();
    expect(asThread(thread({ lastMsgAt: null }))).toMatchObject({ lastMsgAt: null, lastFrom: null });
    expect(asThread(thread({ id: '../etc' }))).toBeNull();
    expect(asThread(thread({ status: 'closed' }))).toBeNull();
    expect(asThread(thread({ role: 'admin' }))).toBeNull();
  });

  it("ro'yxat: yaroqsizlari tashlanadi, oxirgi faollik bo'yicha tartiblanadi", () => {
    const out = threadsOutcome(200, { threads: [thread({ id: 'aaaaaaaaaa', lastMsgAt: 10 }), { id: 'bad' }, thread({ id: 'bbbbbbbbbb', lastMsgAt: 50 }), thread({ id: 'cccccccccc', lastMsgAt: null, takenAt: null, createdAt: 30 })] });
    expect(out.kind).toBe('ok');
    if (out.kind === 'ok') expect(out.threads.map((t) => t.id)).toEqual(['bbbbbbbbbb', 'cccccccccc', 'aaaaaaaaaa']);
    expect(threadsOutcome(401, { error: 'session' })).toEqual({ kind: 'auth' });
    expect(threadsOutcome(429, null)).toEqual({ kind: 'busy' });
    expect(threadsOutcome(0, null)).toEqual({ kind: 'error' });
    expect(threadsOutcome(200, { threads: 'x' })).toEqual({ kind: 'error' });
  });

  it('xabarlar javobi va xato turlari', () => {
    const ok = messagesOutcome(200, { thread: thread(), messages: [msg('b', 20), { junk: 1 }, msg('a', 10)] });
    expect(ok.kind).toBe('ok');
    if (ok.kind === 'ok') expect(ok.messages.map((m) => m.id)).toEqual(['a', 'b']);
    expect(messagesOutcome(403, { error: 'forbidden' })).toEqual({ kind: 'forbidden' });
    expect(messagesOutcome(404, { error: 'gone' })).toEqual({ kind: 'gone' });
    expect(messagesOutcome(401, null)).toEqual({ kind: 'auth' });
    expect(messagesOutcome(429, null)).toEqual({ kind: 'busy' });
    expect(messagesOutcome(200, { messages: [] })).toEqual({ kind: 'error' });
  });

  it('yuborish natijasi', () => {
    expect(sendOutcome(200, { message: msg('m', 5) })).toEqual({ kind: 'ok', message: msg('m', 5) });
    expect(sendOutcome(200, {})).toEqual({ kind: 'error' });
    expect(sendOutcome(400, { error: 'empty' })).toEqual({ kind: 'empty' });
    expect(sendOutcome(400, { error: 'other' })).toEqual({ kind: 'error' });
    expect(sendOutcome(403, { error: 'forbidden' })).toEqual({ kind: 'forbidden' });
    expect(sendOutcome(409, { error: 'not_taken' })).toEqual({ kind: 'not_taken' });
    expect(sendOutcome(404, { error: 'gone' })).toEqual({ kind: 'gone' });
    expect(sendOutcome(401, null)).toEqual({ kind: 'auth' });
    expect(sendOutcome(429, null)).toEqual({ kind: 'busy' });
    expect(sendOutcome(0, null)).toEqual({ kind: 'error' });
  });
});

describe('xabarlarni birlashtirish', () => {
  it("bir xil ID ikki marta chiqmaydi, vaqt bo'yicha tartib", () => {
    const prev = [msg('a', 10), msg('c', 30)];
    const merged = mergeMessages(prev, [msg('b', 20), msg('c', 30), msg('d', 30)]);
    expect(merged.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(mergeMessages(prev, [])).toBe(prev);
    expect(mergeMessages([], [msg('z', 5), msg('y', 5)]).map((m) => m.id)).toEqual(['y', 'z']);
  });
  it('keyingi so\'rov uchun oxirgi vaqt', () => {
    expect(lastAt([])).toBe(0);
    expect(lastAt([msg('a', 10), msg('b', 40), msg('c', 20)])).toBe(40);
  });
});

describe('yozish maydoni va vaqt', () => {
  it('matn tozalanadi va chegaralanadi', () => {
    expect(cleanMessage('  salom\r\nqalay  ')).toBe('salom\nqalay');
    expect(cleanMessage('   ')).toBe('');
    expect(cleanMessage('a'.repeat(CHAT_TEXT_MAX + 1))).toHaveLength(CHAT_TEXT_MAX);
    expect(cleanMessage('a'.repeat(CHAT_TEXT_MAX - 1) + '😀')).toHaveLength(CHAT_TEXT_MAX - 1);
  });
  it('hisoblagich faqat chegaraga yaqinda', () => {
    expect(showCounter(10)).toBe(false);
    expect(showCounter(CHAT_TEXT_MAX - 200)).toBe(true);
  });
  it("ochiq so'rov kamroq yangilanadi", () => {
    expect(pollEvery('taken')).toBe(CHAT_POLL_MS);
    expect(pollEvery('open')).toBeGreaterThan(CHAT_POLL_MS);
  });
  it('bugun — soat, boshqa kun — sana bilan', () => {
    const now = new Date(2026, 11, 20, 15, 0).getTime();
    expect(msgTime(new Date(2026, 11, 20, 9, 5).getTime(), now)).toBe('09:05');
    expect(msgTime(new Date(2026, 11, 19, 23, 59).getTime(), now)).toBe('19.12 23:59');
  });
  it('matnlar uch tilda bor', () => {
    for (const l of LANGS) {
      expect(CHAT_TEXT[l].entry.title.length).toBeGreaterThan(3);
      expect(CHAT_TEXT[l].follow.length).toBeGreaterThan(10);
      for (const v of Object.values(CHAT_TEXT[l].view)) if (typeof v === 'string') expect(v.length).toBeGreaterThan(1);
    }
    expect(CHAT_TEXT.uz.view.summary).toBe('AI xulosa');
  });
});

describe('AI xulosasi uchun suhbat (needBody.turns)', () => {
  it("bo'sh suhbat yuborilmaydi", () => {
    expect(needBody({ text: 'savol', turns: [] }, 'uz')).toEqual({ action: 'need', lang: 'uz', text: 'savol' });
    expect(needBody({ text: 'savol', turns: [{ role: 'user', text: '   ' }] }, 'uz')).not.toHaveProperty('turns');
  });
  it('oxirgi SUMMARY_TURNS_MAX navbat, har biri SUMMARY_TURN_CHARS gacha', () => {
    const many = Array.from({ length: SUMMARY_TURNS_MAX + 5 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `navbat ${i}` }));
    const turns = needBody({ turns: many }, 'uz').turns!;
    expect(turns).toHaveLength(SUMMARY_TURNS_MAX);
    expect(turns.at(-1)!.text).toBe(`navbat ${SUMMARY_TURNS_MAX + 4}`);
    expect(summaryTurns([{ role: 'user', text: 'x'.repeat(SUMMARY_TURN_CHARS + 100) }])[0].text).toHaveLength(SUMMARY_TURN_CHARS);
  });
  it("notanish rol tashlanadi, shaxsiy raqamlar yashiriladi, live maydoni ketmaydi", () => {
    const turns = summaryTurns([
      { role: 'system', text: 'ichki' },
      { role: 'user', text: 'Pasportim AB1234567' },
      { role: 'assistant', text: 'Tushunarli', live: true } as { role: string; text: string },
    ]);
    expect(turns).toEqual([
      { role: 'user', text: expect.stringContaining('[PASPORT]') },
      { role: 'assistant', text: 'Tushunarli' },
    ]);
    expect(JSON.stringify(turns)).not.toContain('AB1234567');
  });
});

describe('kabinet: AI xulosasi', () => {
  const base = { id: 'abc123def0', area: 'mehnat', region: null, text: 'matn', createdAt: 5, state: 'new' };
  it("xulosa bo'lsa olinadi, bo'lmasa kalit yo'q", () => {
    expect(asLead({ ...base, summary: '  Qisqa xulosa ' })!.summary).toBe('Qisqa xulosa');
    expect(asLead({ ...base, summary: 'a'.repeat(SUMMARY_MAX + 5) })!.summary).toHaveLength(SUMMARY_MAX);
    expect(asLead(base)).not.toHaveProperty('summary');
    expect(asLead({ ...base, summary: 42 })).not.toHaveProperty('summary');
  });
  it('boshqa advokat olgan so\'rovda ham xulosa qoladi', () => {
    const cab = asCabinet({ profile: { name: 'A' }, stats: {}, leads: [{ ...base, summary: 'X' }] })!;
    const next = applyTake(cab, 'abc123def0', { kind: 'taken' });
    expect(next.leads[0]).toMatchObject({ state: 'taken', summary: 'X' });
  });
});
