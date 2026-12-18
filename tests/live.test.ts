import { describe, expect, it } from 'vitest';
import { computeGrant, computeRefund, QUOTA } from '../src/server/voice-quota';
import { buildLiveSetup } from '../src/server/live';
import { base64ToBytes, bytesToBase64, floatToPcm16, makeDownsampler, pcm16ToFloat } from '../src/voice/live';

const Q = { ...QUOTA, guestSec: 180, userSec: 300, proPeriodSec: 1800, sessionMaxSec: 240, minGrantSec: 15, globalDailySec: 5400 };

describe('ovoz vaqti limiti', () => {
  it('mehmon: 3 daqiqa to\'liq beriladi', () => expect(computeGrant(180, 0, 0, Q)).toEqual({ granted: 180 }));
  it('qolgan vaqtgacha beriladi', () => expect(computeGrant(180, 140, 0, Q)).toEqual({ granted: 40 }));
  it('15 soniyadan kam qolsa — limit', () => expect(computeGrant(180, 170, 0, Q)).toEqual({ granted: 0, reason: 'limit' }));
  it('bitta suhbat 4 daqiqadan oshmaydi', () => expect(computeGrant(1800, 0, 0, Q).granted).toBe(240));
  it('umumiy kunlik chegara balansni himoya qiladi', () => {
    expect(computeGrant(300, 0, 5395, Q)).toEqual({ granted: 0, reason: 'busy' });
    expect(computeGrant(300, 0, 5340, Q).granted).toBe(60);
  });
  it('ishlatilmagan vaqt qaytariladi', () => expect(computeRefund(180, 1_000_000, 1_000_000 + 42_000)).toBe(138));
  it('kamida 5 soniya hisoblanadi', () => expect(computeRefund(180, 1_000_000, 1_000_500)).toBe(175));
  it('berilgan vaqtdan ko\'p yechilmaydi', () => expect(computeRefund(60, 0, 999_000)).toBe(0));
});

describe('audio konvertatsiya', () => {
  it('48 kHz → 16 kHz: uzunlik 3 marta qisqaradi, qoldiq keyingi bo\'lakka o\'tadi', () => {
    const down = makeDownsampler(48_000);
    const a = down(new Float32Array(128).fill(0.5));
    const b = down(new Float32Array(128).fill(0.5));
    expect(a.length + b.length).toBe(Math.floor(256 / 3));
    expect(a[0]).toBeCloseTo(0.5);
  });
  it('44.1 kHz ham ishlaydi', () => {
    const down = makeDownsampler(44_100);
    let n = 0;
    for (let i = 0; i < 100; i++) n += down(new Float32Array(441)).length;
    expect(Math.abs(n - 16_000)).toBeLessThan(5);
  });
  it('16 kHz o\'zgarmaydi', () => expect(makeDownsampler(16_000)(new Float32Array(10)).length).toBe(10));
  it('float ↔ PCM16 va base64 aylanasi', () => {
    const pcm = floatToPcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2]));
    expect(Array.from(pcm)).toEqual([0, 16383, -16384, 32767, -32768, 32767]);
    const back = new Int16Array(base64ToBytes(bytesToBase64(new Uint8Array(pcm.buffer))).buffer);
    expect(Array.from(back)).toEqual(Array.from(pcm));
    expect(pcm16ToFloat(back)[2]).toBeCloseTo(-0.5);
  });
});

describe('Live sozlamasi', () => {
  const setup = buildLiveSetup('2026-12-18');
  it('ovozli javob va ikkala transkripsiya yoqilgan', () => {
    expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup).toHaveProperty('inputAudioTranscription');
    expect(setup).toHaveProperty('outputAudioTranscription');
  });
  it('6 ta vosita, turlari Gemini formatida (katta harf)', () => {
    const decls = setup.tools[0].functionDeclarations as { name: string; parameters: { type: string } }[];
    expect(decls.map((d) => d.name)).toEqual(['open_calculator', 'draft_document', 'open_service', 'show_guide', 'check_document', 'connect_lawyer']);
    expect(decls.every((d) => d.parameters.type === 'OBJECT')).toBe(true);
  });

  it('rus tilida: ruscha tanish va ruscha javob qoidasi', () => {
    const ru = buildLiveSetup('2026-12-19', 'ru');
    expect(ru.inputAudioTranscription).toEqual({ languageCodes: ['ru-RU'] });
    expect(ru.systemInstruction.parts[0].text).toContain('FAQAT rus tilida');
  });
  it('ko\'rsatmada bugungi sana va ogohlantirish bor', () => {
    const text = setup.systemInstruction.parts[0].text;
    expect(text).toContain('2026-12-18');
    expect(text).toContain('yuridik maslahat emas');
  });
});

import { makePcmDecoder } from '../src/voice/speaker';

describe('Amaki ovozi: PCM bo\'laklari', () => {
  it('toq baytda uzilgan bo\'lak keyingisi bilan to\'g\'ri ulanadi', () => {
    const pcm = new Int16Array([1000, -2000, 3000]);
    const bytes = new Uint8Array(pcm.buffer);
    const d = makePcmDecoder();
    const a = d.decode(bytes.subarray(0, 3)); // 1 ta to'liq namuna + 1 bayt
    const b = d.decode(bytes.subarray(3)); // qolgan 3 bayt
    expect(a.length).toBe(1);
    expect(b.length).toBe(2);
    expect([...a, ...b].map((v) => Math.round(v * 0x8000))).toEqual([1000, -2000, 3000]);
  });
  it('reset qoldiq baytni tashlaydi', () => {
    const d = makePcmDecoder();
    d.decode(new Uint8Array([1, 2, 3]));
    d.reset();
    expect(d.decode(new Uint8Array([0, 0])).length).toBe(1);
  });
});
