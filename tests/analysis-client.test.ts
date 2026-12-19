// Hujjat tahlili (ilova tomoni): server bergan aniq sabab odamga o'z matni bilan ko'rsatiladi — «4 MB dan katta» degan noto'g'ri gap emas.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ANALYSIS_LABELS } from '../src/domain/analysis';

const h = vi.hoisted(() => ({ reply: null as null | (() => Response), calls: 0 }));
vi.mock('../src/account', () => ({ getAccount: () => null }));
vi.mock('../src/analytics', () => ({ api: async () => (h.calls++, h.reply!()) }));
const { analyze } = await import('../src/agent/analysis');

const run = async (input: File | string) => {
  const acts: { t: string; patch?: { status?: string; error?: string } }[] = [];
  await analyze((a) => void acts.push(a as never), input, 'uz');
  return acts.at(-1)?.patch;
};
const pdf = (bytes: number) => new File([new Uint8Array(bytes)], 'shartnoma.pdf', { type: 'application/pdf' });

beforeEach(() => {
  h.calls = 0;
  h.reply = null;
});

describe('hujjat tahlili: xato sabablari', () => {
  it('1,5 MB dan katta PDF serverga yuborilmaydi va aniq sabab aytiladi', async () => {
    expect(await run(pdf(2 * 1024 * 1024))).toMatchObject({ status: 'error', error: 'pdf_size' });
    expect(h.calls).toBe(0);
    expect(ANALYSIS_LABELS.uz.errors.pdf_size).toContain('1,5 MB');
  });

  it("server 413 'pdf_pages' desa — «20 sahifadan ko'p», '4 MB' emas", async () => {
    h.reply = () => Response.json({ error: 'size', reason: 'pdf_pages' }, { status: 413 });
    expect(await run(pdf(300_000))).toMatchObject({ error: 'pdf_pages' });
    for (const lang of ['uz', 'ru', 'en'] as const) expect(ANALYSIS_LABELS[lang].errors.pdf_pages).toMatch(/20/);
  });

  it('429: kunlik va «kirmaganlar» chegarasi o‘z matni bilan; oddiy tezlik chegarasi — avvalgidek', async () => {
    h.reply = () => Response.json({ error: 'daily', message: '...' }, { status: 429 });
    expect(await run(pdf(1000))).toMatchObject({ error: 'daily' });
    h.reply = () => Response.json({ error: 'address', message: '...' }, { status: 429 });
    expect(await run(pdf(1000))).toMatchObject({ error: 'address' });
    h.reply = () => Response.json({ error: "Juda ko'p so'rov yuborildi." }, { status: 429 });
    expect(await run(pdf(1000))).toMatchObject({ error: 'rate' });
    for (const lang of ['uz', 'ru', 'en'] as const) for (const k of ['daily', 'address', 'pdf_size', 'pdf_pages']) expect(ANALYSIS_LABELS[lang].errors[k]).toBeTruthy();
  });
});
