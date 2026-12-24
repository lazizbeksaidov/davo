// Jonli suhbat audiosi uchun sof yordamchi funksiyalar: chastotani tushirish, PCM16 ↔ float, base64.
export const IN_RATE = 16_000; // Gemini mikrofon oqimini shu chastotada kutadi

/** Istalgan chastotadagi oqimni 16 kHz ga tushiradi (o'rtacha olish bilan). Qoldiq keyingi bo'lakka o'tadi. */
export function makeDownsampler(inRate: number, outRate = IN_RATE) {
  const ratio = inRate / outRate;
  let carry = new Float32Array(0);
  return (input: Float32Array): Float32Array => {
    if (ratio === 1) return input;
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry);
    buf.set(input, carry.length);
    const n = Math.floor(buf.length / ratio);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * ratio);
      const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = a; j < b; j++) sum += buf[j];
      out[i] = sum / (b - a);
    }
    carry = buf.slice(Math.floor(n * ratio));
    return out;
  };
}

export function floatToPcm16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

export function pcm16ToFloat(p: Int16Array): Float32Array {
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = p[i] / 0x8000;
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
