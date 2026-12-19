// Saytdagi Telegram kirish tugmasi shu manzilda ishlaydimi — Telegram javobiga qarab aniqlanadi (tarmoq o'rnida soxta fetch).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/server/telegram.js', () => ({ BOT_USERNAME: 'mydavo_bot' }));
const W = await import('../src/server/widget-check');

const calls: string[] = [];
let answer: () => Promise<Response> | Response = () => new Response('Bot domain invalid');
const req = (host: string) => new Request('https://x.test/api/auth', { method: 'POST', headers: { 'x-forwarded-host': host } });
const PAGE = `<!DOCTYPE html><html><body>${'<div class="tgme_widget_login">Log in with Telegram</div>'.repeat(8)}</body></html>`;

beforeEach(() => {
  calls.length = 0;
  answer = () => new Response('Bot domain invalid');
  W.resetWidgetCheck();
  vi.stubGlobal('fetch', async (url: string) => (calls.push(String(url)), answer()));
});
afterEach(() => vi.unstubAllGlobals());

describe('Telegram kirish tugmasi tekshiruvi', () => {
  it("Telegram rad etsa — false; so'rovda o'z manzilimiz va bot nomi ketadi", async () => {
    expect(await W.widgetWorks(req('davoai.uz'))).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('https://oauth.telegram.org/embed/mydavo_bot?origin=https%3A%2F%2Fdavoai.uz');
  });

  it("tugma sahifasi kelsa — true", async () => {
    answer = () => new Response(PAGE);
    expect(await W.widgetWorks(req('DAVOAI.uz:443'))).toBe(true);
  });

  it("begona yoki sinov manzili Telegramga yuborilmaydi", async () => {
    for (const host of ['localhost:5173', 'evil.example', '', 'davoai.uz.evil.example']) expect(await W.widgetWorks(req(host))).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("Telegram javob bermasa yoki xato qaytarsa — aniqlanmagan (null), xato tashqariga chiqmaydi", async () => {
    answer = () => Promise.reject(new Error('timeout'));
    expect(await W.widgetWorks(req('davoai.uz'))).toBeNull();
    W.resetWidgetCheck();
    answer = () => new Response('oops', { status: 502 });
    expect(await W.widgetWorks(req('davoai.uz'))).toBeNull();
  });

  it("javob esda turadi: rad — 2 daqiqa, ishlaydi — 30 daqiqa; har manzil alohida", async () => {
    const t0 = 1_800_000_000_000;
    expect(await W.widgetWorks(req('davoai.uz'), t0)).toBe(false);
    answer = () => new Response(PAGE); // egasi BotFather'da domenni sozladi
    expect(await W.widgetWorks(req('davoai.uz'), t0 + 60_000)).toBe(false); // hali eski javob
    expect(await W.widgetWorks(req('davoai.uz'), t0 + 121_000)).toBe(true); // 2 daqiqadan keyin qayta so'raladi
    expect(await W.widgetWorks(req('davoai.uz'), t0 + 20 * 60_000)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(await W.widgetWorks(req('davo-rho.vercel.app'), t0 + 20 * 60_000)).toBe(true);
    expect(calls).toHaveLength(3);
  });
});
