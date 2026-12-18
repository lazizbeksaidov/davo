import { describe, expect, it } from 'vitest';
import { allow, clientIp } from '../src/server/ratelimit';
import { maskPII } from '../src/server/pii';

const req = (ip: string) => new Request('http://x/api/agent', { headers: { 'x-forwarded-for': ip } });

describe('ratelimit (xotira rejimi)', () => {
  it('limitgacha ruxsat beradi, keyin to\'xtatadi', async () => {
    const limits = [{ name: 't1', max: 3, windowSec: 60 }];
    const now = 1_000_000;
    const r = [];
    for (let i = 0; i < 5; i++) r.push(await allow(req('1.1.1.1'), limits, now));
    expect(r).toEqual([true, true, true, false, false]);
  });
  it('har IP alohida hisoblanadi', async () => {
    const limits = [{ name: 't2', max: 1, windowSec: 60 }];
    expect(await allow(req('2.2.2.2'), limits, 5_000_000)).toBe(true);
    expect(await allow(req('3.3.3.3'), limits, 5_000_000)).toBe(true);
    expect(await allow(req('2.2.2.2'), limits, 5_000_000)).toBe(false);
  });
  it('yangi oynada qayta ruxsat', async () => {
    const limits = [{ name: 't3', max: 1, windowSec: 60 }];
    expect(await allow(req('4.4.4.4'), limits, 0)).toBe(true);
    expect(await allow(req('4.4.4.4'), limits, 1000)).toBe(false);
    expect(await allow(req('4.4.4.4'), limits, 61_000)).toBe(true);
  });
  it('x-forwarded-for dan birinchi IP olinadi', () => expect(clientIp(req('9.9.9.9, 10.0.0.1'))).toBe('9.9.9.9'));
});

describe('PII yashirish', () => {
  it('JShShIR, pasport, karta', () => {
    expect(maskPII('JShShIR 31234567890123, pasport AA1234567, karta 8600 1234 5678 9012')).toBe('JShShIR [JSHSHIR], pasport [PASPORT], karta [KARTA]');
  });
  it('oddiy summalarni buzmaydi', () => expect(maskPII('oyligim 5000000 so\'m')).toBe("oyligim 5000000 so'm"));
});
