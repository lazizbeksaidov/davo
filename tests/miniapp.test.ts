import { afterEach, describe, expect, it, vi } from 'vitest';
import { MINIAPP_DEACTIVATED, setupMiniApp, wantsFullscreen } from '../src/miniapp';
import { trackVisit } from '../src/analytics';
import { TERMS_SECTIONS } from '../src/domain/terms';
import { QUOTA } from '../src/server/voice-quota';

describe('Mini App: butun ekran', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('telefon va kompyuter ilovalarida so‘raladi, brauzerdagi Telegram’da yo‘q', () => {
    for (const p of ['ios', 'android', 'macos', 'tdesktop', 'unigram']) expect(wantsFullscreen(p)).toBe(true);
    for (const p of ['weba', 'webk', 'unknown', '', undefined]) expect(wantsFullscreen(p)).toBe(false);
  });

  const open = (platform: string, version: string) => {
    const wa = {
      platform,
      ready: vi.fn(),
      expand: vi.fn(),
      requestFullscreen: vi.fn(),
      disableVerticalSwipes: vi.fn(),
      isVersionAtLeast: (v: string) => Number(version) >= Number(v),
    };
    vi.stubGlobal('window', { Telegram: { WebApp: wa } });
    vi.stubGlobal('document', { documentElement: { dataset: {}, classList: { add: vi.fn() } } });
    setupMiniApp();
    return wa;
  };

  it('Mac’dagi Telegram’da ham katta oyna so‘raladi', () => {
    expect(open('macos', '8.0').requestFullscreen).toHaveBeenCalledTimes(1);
    expect(open('tdesktop', '9.1').requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('eski Telegram yoki brauzerdagi Telegram’da so‘ralmaydi', () => {
    expect(open('macos', '7.9').requestFullscreen).not.toHaveBeenCalled();
    expect(open('weba', '9.1').requestFullscreen).not.toHaveBeenCalled();
  });
});

describe('Mini App: yig‘ilganda jonli suhbat tugashi uchun hodisa', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Telegram skripti yuklangach «deactivated» hodisasi ulanadi va window’ga uzatiladi (sahifa ochilishida Telegram obyekti hali yo‘q)', () => {
    const handlers: Record<string, () => void> = {};
    const fired: string[] = [];
    const wa = { ready: vi.fn(), expand: vi.fn(), isVersionAtLeast: () => false, onEvent: (name: string, cb: () => void) => void (handlers[name] = cb) };
    vi.stubGlobal('window', { Telegram: { WebApp: wa }, dispatchEvent: (e: Event) => void fired.push(e.type) });
    vi.stubGlobal('document', { documentElement: { dataset: {}, classList: { add: vi.fn() } } });
    setupMiniApp();
    expect(Object.keys(handlers)).toEqual(['deactivated']);
    handlers.deactivated();
    expect(fired).toEqual([MINIAPP_DEACTIVATED]);
    expect(MINIAPP_DEACTIVATED).toBe('davo:deactivated');
  });
});

describe('ilova ochilgandagi tashrif', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** Soxta brauzer: saqlangan hisob va yuborilgan hodisalar */
  const browser = () => {
    const store = new Map<string, string>([['davo_uid', 'browser-aaaa-0001']]);
    const sent: Promise<{ type: string; session?: string }>[] = [];
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal('navigator', { sendBeacon: (_url: string, body: Blob) => (sent.push(body.text().then((t) => JSON.parse(t))), true) });
    return { store, events: () => Promise.all(sent) };
  };

  it('Telegram ichida tashrif kirish tugagach yuboriladi — yangi odamning tashrifi hisobi (sessiyasi) bilan sanaladi, «kirmagan mehmon» bo‘lib emas', async () => {
    const b = browser();
    let signedIn!: () => void;
    const login = new Promise<void>((resolve) => (signedIn = resolve));
    const done = trackVisit(login, true);
    await Promise.resolve();
    expect(await b.events()).toEqual([]); // kirish hali tugamagan
    b.store.set('davo_account', JSON.stringify({ id: 7, session: 's1.7.imzo' })); // kirish hisobni saqladi
    signedIn();
    await done;
    expect(await b.events()).toEqual([expect.objectContaining({ type: 'visit', session: 's1.7.imzo' })]);
  });

  it('kirish cho‘zilib ketsa yoki o‘tmasa ham tashrif yo‘qolmaydi; saytda (Telegram tashqarisida) kutilmaydi', async () => {
    vi.useFakeTimers();
    const b = browser();
    const done = trackVisit(new Promise(() => {}), true); // kirish javob bermayapti
    await vi.advanceTimersByTimeAsync(3900);
    expect(await b.events()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect((await b.events()).map((e) => e.type)).toEqual(['visit']);
    await trackVisit(Promise.reject(new Error('tarmoq')), true);
    expect(await b.events()).toHaveLength(2);
    await trackVisit(new Promise(() => {}), false);
    expect(await b.events()).toHaveLength(3);
  });
});

describe('PRO’dagi jonli suhbat hajmi', () => {
  it('server chegarasi 15 daqiqa', () => expect(QUOTA.proPeriodSec).toBe(900));

  it('foydalanish shartlari ham shu sonni aytadi', () => {
    const terms = TERMS_SECTIONS.flatMap((s) => s.items).join('\n');
    expect(terms).toContain(`${QUOTA.proPeriodSec / 60} daqiqa jonli ovozli suhbat, hujjat tahlilining to'liq ko'rinishi`);
  });
});
