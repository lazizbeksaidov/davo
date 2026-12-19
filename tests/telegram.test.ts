import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pageMode } from '../src/landing/mode';
import { MINI_APP_URL, makeSession, verifyInitData, verifySession, verifyWidget, webhookSecret } from '../src/server/telegram';

const TOKEN = '123456:TEST-token-for-unit-tests-only-000000';
const NOW = 1_800_000_000_000;
const authDate = Math.floor(NOW / 1000) - 60;

function signWidget(data: Record<string, unknown>) {
  const check = Object.keys(data).sort().map((k) => `${k}=${data[k]}`).join('\n');
  return { ...data, hash: createHmac('sha256', createHash('sha256').update(TOKEN).digest()).update(check).digest('hex') };
}

function signInitData(fields: Record<string, string>) {
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}

describe('Telegram Login Widget', () => {
  const good = signWidget({ id: 777, first_name: 'Ali', username: 'ali_uz', auth_date: authDate });
  it("to'g'ri imzo qabul qilinadi", () => expect(verifyWidget(good, NOW, TOKEN)).toEqual({ id: 777, first_name: 'Ali', last_name: undefined, username: 'ali_uz' }));
  it("o'zgartirilgan ma'lumot rad etiladi", () => expect(verifyWidget({ ...good, id: 778 }, NOW, TOKEN)).toBeNull());
  it('boshqa bot tokeni bilan imzo rad etiladi', () => expect(verifyWidget(good, NOW, TOKEN + 'x')).toBeNull());
  it('eskirgan kirish (24 soatdan ortiq) rad etiladi', () => expect(verifyWidget(good, NOW + 25 * 3600_000, TOKEN)).toBeNull());
  it('hash yo\'q bo\'lsa rad etiladi', () => expect(verifyWidget({ id: 1, auth_date: authDate }, NOW, TOKEN)).toBeNull());
});

describe('Mini App initData', () => {
  const good = signInitData({ auth_date: String(authDate), query_id: 'AAE', user: JSON.stringify({ id: 555, first_name: 'Nodira' }) });
  it("to'g'ri imzo qabul qilinadi", () => expect(verifyInitData(good, NOW, TOKEN)?.id).toBe(555));
  it("o'zgartirilgan foydalanuvchi rad etiladi", () => expect(verifyInitData(good.replace('555', '556'), NOW, TOKEN)).toBeNull());
  it("bo'sh satr rad etiladi", () => expect(verifyInitData('', NOW, TOKEN)).toBeNull());
  // Ko'chirib olingan eski initData bilan boshqa joyda 30 kunlik sessiya olib bo'lmaydi (Mini App har ochilishda yangisini beradi)
  it('bir soatdan eski initData rad etiladi', () => {
    expect(verifyInitData(good, NOW + 50 * 60_000, TOKEN)?.id).toBe(555);
    expect(verifyInitData(good, NOW + 2 * 3600_000, TOKEN)).toBeNull();
  });
});

describe('Sessiya', () => {
  const s = makeSession(777, NOW, TOKEN);
  it('yaratilgan sessiya tekshiruvdan o\'tadi', () => expect(verifySession(s, NOW, TOKEN)).toBe(777));
  it("ID o'zgartirilsa rad etiladi", () => expect(verifySession(s.replace('.777.', '.778.'), NOW, TOKEN)).toBeNull());
  it('30 kundan keyin eskiradi', () => expect(verifySession(s, NOW + 31 * 86_400_000, TOKEN)).toBeNull());
  it("noto'g'ri format rad etiladi", () => expect(verifySession('abc', NOW, TOKEN)).toBeNull());
  it('webhook siri token bilan bir xil emas', () => expect(webhookSecret(TOKEN)).not.toContain('TEST'));
});

describe('Mini App manzili', () => {
  it("botdagi tugmalar ilovaning o'z yo'lini ochadi: bosh sahifa brauzer uchun tanishtiruv sahifasi", () => {
    const url = new URL(MINI_APP_URL);
    expect(url.pathname).toBe('/app');
    // Telegram belgilari topilmay qolsa ham (biror Telegram ilovasida) reklama sahifasi emas, ilova ochiladi
    expect(pageMode({ pathname: url.pathname, search: url.search, hash: '', hasProxy: false, hasNotify: false, inFrame: false })).toBe('app');
  });
});
