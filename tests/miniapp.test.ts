import { afterEach, describe, expect, it, vi } from 'vitest';
import { MINIAPP_DEACTIVATED, setupMiniApp, wantsFullscreen } from '../src/miniapp';
import { trackVisit } from '../src/analytics';
import { initialsOf } from '../src/components/cabinet/logic';
import { LANGS } from '../src/domain/lang';
import { TERMS_SECTIONS } from '../src/domain/terms';
import { formatSum, SUB_PRICE } from '../src/server/billing';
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

  it('profildagi tarif kartasi: daqiqalar va narx serverdagi sozlamalar bilan bir xil, uch tilda', async () => {
    // Sahifa moduli shu sinovning ichida yuklanadi: yuklanmasa faqat shu sinov yiqiladi
    const { PRICE, PROFILE_TEXT } = await import('../src/pages/Profile');
    expect(PRICE).toBe(formatSum(SUB_PRICE));
    // Kartada bepul vaqt bitta son bilan yozilgan: mehmon ham, Telegram orqali kirgan odam ham shuncha oladi
    expect(QUOTA.userSec).toBe(QUOTA.guestSec);
    const free = `${QUOTA.guestSec / 60} `;
    const pro = `${QUOTA.proPeriodSec / 60} `;
    for (const l of LANGS) {
      const T = PROFILE_TEXT[l];
      expect(T.freeList[0].startsWith(free)).toBe(true);
      expect(T.proList[0].startsWith(pro)).toBe(true);
      // Bepul tarifdagi odamga aytiladigan gap va obunachi ko'radigan ro'yxat bir xil narsani va'da qiladi
      expect(T.proHint.toLowerCase()).toBe(T.proList.join(', ').toLowerCase());
      expect(T.until('19.01.2027')).toContain('19.01.2027');
      for (const text of [T.current, ...T.freeList, ...T.proList]) expect(text.trim().length).toBeGreaterThan(5);
    }
  });
});

describe('advokatlar ro‘yxati: avatardagi bosh harflar', () => {
  it("ismning birinchi ikki so'zidan ikkitagacha harf; so'z boshidagi belgilar harf emas", () => {
    // Sinov shu faylda: cabinet.test.ts allaqachon 500 qatordan oshgan (funksiya sof, React'siz — logic.ts)
    expect(initialsOf("Xolxo'jayev Azizxon")).toBe('XA');
    expect(initialsOf('  rustamov   javlon baxtiyor o‘g‘li ')).toBe('RJ');
    expect(initialsOf('Karimov')).toBe('K');
    expect(initialsOf('Иванов Пётр')).toBe('ИП');
    // @username (ismi bo'sh advokat shunday ko'rinadi), qo'shtirnoq va emoji tashlanadi
    expect(initialsOf('@karimov_adv')).toBe('K');
    expect(initialsOf('«Himoya» byurosi')).toBe('HB');
    expect(initialsOf('😀 Ali Valiyev')).toBe('AV');
    expect(initialsOf('😀')).toBe('😀'); // harfi yo'q ism: birinchi belgining o'zi, yarmidan kesilmaydi
    expect(initialsOf('')).toBe('');
  });
});
