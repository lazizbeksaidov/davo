import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupMiniApp, wantsFullscreen } from '../src/miniapp';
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

describe('PRO’dagi jonli suhbat hajmi', () => {
  it('server chegarasi 15 daqiqa', () => expect(QUOTA.proPeriodSec).toBe(900));

  it('foydalanish shartlari ham shu sonni aytadi', () => {
    const terms = TERMS_SECTIONS.flatMap((s) => s.items).join('\n');
    expect(terms).toContain(`${QUOTA.proPeriodSec / 60} daqiqa jonli ovozli suhbat, hujjat tahlilining to'liq ko'rinishi`);
  });
});
