import { describe, expect, it } from 'vitest';
import { allow, clientIp } from '../src/server/ratelimit';
import { maskPII } from '../src/server/pii';

const req = (ip: string, uid = 'user-aaaa-0001') => new Request('http://x/api/agent', { headers: { 'x-forwarded-for': ip, 'x-davo-uid': uid } });

describe('ratelimit (xotira rejimi)', () => {
  it("limitgacha ruxsat beradi, keyin to'xtatadi", async () => {
    const limits = [{ name: 't1', max: 3, windowSec: 60 }];
    const r = [];
    for (let i = 0; i < 5; i++) r.push(await allow(req('1.1.1.1'), limits, 1_000_000));
    expect(r).toEqual([true, true, true, false, false]);
  });
  it('har foydalanuvchi alohida hisoblanadi (bitta Wi-Fi ortida ham)', async () => {
    const limits = [{ name: 't2', max: 1, windowSec: 60 }];
    expect(await allow(req('2.2.2.2', 'user-aaaa-0001'), limits, 5_000_000)).toBe(true);
    expect(await allow(req('2.2.2.2', 'user-bbbb-0002'), limits, 5_000_000)).toBe(true);
    expect(await allow(req('2.2.2.2', 'user-aaaa-0001'), limits, 5_000_000)).toBe(false);
  });
  it("ID almashtirib ham IP bo'yicha umumiy chegaradan (10 baravar) o'tib bo'lmaydi", async () => {
    const limits = [{ name: 't4', max: 2, windowSec: 60 }];
    const r = [];
    for (let i = 0; i < 22; i++) r.push(await allow(req('5.5.5.5', `spoof-user-${String(i).padStart(4, '0')}`), limits, 9_000_000));
    expect(r.slice(0, 20).every(Boolean)).toBe(true);
    expect(r.slice(20)).toEqual([false, false]);
  });
  it('ID yuborilmagan so\'rovlar uchun IP chegarasi qattiqroq', async () => {
    const limits = [{ name: 't5', max: 2, windowSec: 60 }];
    const bare = () => new Request('http://x/api/agent', { headers: { 'x-forwarded-for': '6.6.6.6' } });
    const r = [];
    for (let i = 0; i < 6; i++) r.push(await allow(bare(), limits, 3_000_000));
    expect(r).toEqual([true, true, true, true, false, false]);
  });
  it('yangi oynada qayta ruxsat', async () => {
    const limits = [{ name: 't3', max: 1, windowSec: 60 }];
    expect(await allow(req('4.4.4.4'), limits, 0)).toBe(true);
    expect(await allow(req('4.4.4.4'), limits, 1000)).toBe(false);
    expect(await allow(req('4.4.4.4'), limits, 61_000)).toBe(true);
  });
  it('x-forwarded-for dan birinchi IP olinadi', () => expect(clientIp(req('9.9.9.9, 10.0.0.1'))).toBe('9.9.9.9'));
  it('IPv6 manzil /64 tarmoqqacha qisqartiriladi: bitta tarmoqdagi har xil manzillar bitta hisob', () => {
    expect(clientIp(req('2001:db8:85a3:0042:1000:8a2e:0370:7334'))).toBe('2001:db8:85a3:42::/64');
    expect(clientIp(req('2001:db8:85a3:42::1'))).toBe('2001:db8:85a3:42::/64');
    expect(clientIp(req('2001:db8::abcd'))).toBe('2001:db8:0:0::/64');
    expect(clientIp(req('::ffff:1.2.3.4'))).toBe('::ffff:1.2.3.4');
  });
});

describe('PII yashirish', () => {
  it('JShShIR, pasport, karta', () => {
    expect(maskPII('JShShIR 31234567890123, pasport AA1234567, karta 8600 1234 5678 9012')).toBe('JShShIR [JSHSHIR], pasport [PASPORT], karta [KARTA]');
  });
  it('oddiy summalarni buzmaydi', () => expect(maskPII('oyligim 5000000 so\'m')).toBe("oyligim 5000000 so'm"));
  it('ikki harfli so\'zdan keyingi summa pasport deb olinmaydi', () => {
    expect(maskPII('har oy 3500000 topadi')).toBe('har oy 3500000 topadi');
    expect(maskPII('My salary is 4500000')).toBe('My salary is 4500000');
  });
  it('pasport seriyasi va raqami ajratib yozilgan bo\'lsa ham yashiriladi: probel, chiziqcha yoki № bilan', () => {
    for (const written of ['AB 1234567', 'AB-1234567', 'AB№1234567', 'AB №1234567', 'AB № 1234567', 'AB1234567'])
      expect(maskPII(`pasportim ${written}, JShShIR 12345678901234, kartam 8600 1234 5678 9012`)).toBe('pasportim [PASPORT], JShShIR [JSHSHIR], kartam [KARTA]');
    expect(maskPII('Паспорт: AC 7654321.')).toBe('Паспорт: [PASPORT].');
  });
  it('kichik harfli seriya: raqamga yopishgan yoki oldida «pasport» so\'zi bo\'lsa yashiriladi; ikki probel ham', () => {
    expect(maskPII('ab1234567 raqamli')).toBe('[PASPORT] raqamli');
    expect(maskPII('pasportim Ab 1234567')).toBe('pasportim [PASPORT]');
    expect(maskPII('паспорт ab 1234567')).toBe('паспорт [PASPORT]');
    expect(maskPII('AB  1234567')).toBe('[PASPORT]');
    expect(maskPII('Is 4500000 so‘m')).toBe('Is 4500000 so‘m'); // gap boshidagi summa — pasport emas
  });
  it('ajratgichli yozuv summalarga tegmaydi: kichik harf, uch harfli so\'z, 7 tadan ko\'p yoki kam raqam', () => {
    const kept = ['har oy 3500000 topadi', 'My salary is 4500000', 'qarz USD 1500000', 'MIB 1234567-sonli ish', 'AB 12345678', 'AB 123456', "oylik 12 000 000 15 000 000 oralig'ida"];
    for (const s of kept) expect(maskPII(s)).toBe(s);
  });
});
