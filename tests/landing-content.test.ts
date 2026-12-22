// Tanishtiruv sahifasi matnlari: uch til bir xil tuzilishda, bo'sh joy yo'q, va sahifadagi har bir son koddagi haqiqiy qiymatga teng.
// Narx, limit yoki shablonlar soni kodda o'zgarsa — shu test yiqiladi va matnni yangilash kerakligi ko'rinadi.
import { describe, expect, it } from 'vitest';
import { CABINET_TEXT } from '../src/components/cabinet/text';
import { lockAnalysis } from '../src/domain/analysis';
import { CALCULATORS } from '../src/domain/calculators';
import { DOCUMENTS } from '../src/domain/documents';
import { LANGS, type Lang } from '../src/domain/lang';
import { LANDING } from '../src/landing/content';
import { SUB_DAYS, SUB_PRICE } from '../src/server/billing';
import { BOT_LIMITS } from '../src/server/bot-chat';
import { LEAD_BATCH } from '../src/server/leads';
import { QUOTA } from '../src/server/voice-quota';

/** Obyektdagi barcha yo'llar ("hero.lead", "faq.items[2].q" ...) */
const paths = (v: unknown, at = ''): string[] =>
  Array.isArray(v) ? v.flatMap((x, i) => paths(x, `${at}[${i}]`)) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => paths(x, at ? `${at}.${k}` : k)) : [at];
/** Obyektdagi barcha satrlar, yo'li bilan */
const strings = (v: unknown, at = ''): [string, unknown][] =>
  Array.isArray(v) ? v.flatMap((x, i) => strings(x, `${at}[${i}]`)) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => strings(x, at ? `${at}.${k}` : k)) : [[at, v]];
const all = (lang: Lang) =>
  strings(LANDING[lang])
    .map(([, s]) => s)
    .join('\n');

/** 29000 → o'zbek va rus matnida "29 000", inglizchada "29,000" */
const money = (n: number, lang: Lang) => (lang === 'en' ? n.toLocaleString('en-US') : n.toLocaleString('en-US').replace(/,/g, ' '));

describe('uch til', () => {
  it('aynan bir xil kalitlar va bir xil sondagi bandlar', () => {
    const uz = paths(LANDING.uz);
    expect(uz.length).toBeGreaterThan(100);
    for (const lang of LANGS) expect(paths(LANDING[lang])).toEqual(uz);
  });

  it('bo‘sh yoki satr bo‘lmagan qiymat yo‘q, chetida bo‘shliq qolmagan', () => {
    for (const lang of LANGS) {
      for (const [path, s] of strings(LANDING[lang])) {
        expect(typeof s, `${lang}.${path}`).toBe('string');
        expect((s as string).trim().length, `${lang}.${path}`).toBeGreaterThan(0);
        expect(s, `${lang}.${path}`).toBe((s as string).trim());
      }
    }
  });

  it('tarjima qilinmay qolgan matn yo‘q: rus va ingliz matni o‘zbekchadan farq qiladi', () => {
    const same = (a: Lang, b: Lang) => strings(LANDING[a]).filter(([path, s], i) => s === strings(LANDING[b])[i][1] && !/rights$|cols\.pro$|footer\.bot$|plans\.(free|pro)\.price$|plans\.pro\.name$/.test(path)).map(([path]) => path);
    expect(same('uz', 'ru')).toEqual([]);
    expect(same('uz', 'en')).toEqual([]);
    expect(same('ru', 'en')).toEqual([]);
  });

  it('qidiruv uchun sarlavha 60, tavsif 160 belgidan oshmaydi; kirish gapi 22 so‘zdan oshmaydi', () => {
    for (const lang of LANGS) {
      const c = LANDING[lang];
      expect(c.meta.title.length, `${lang} title`).toBeLessThanOrEqual(60);
      expect(c.meta.title.length, `${lang} title`).toBeGreaterThan(30);
      expect(c.meta.description.length, `${lang} description`).toBeLessThanOrEqual(160);
      expect(c.meta.description.length, `${lang} description`).toBeGreaterThan(110);
      expect(c.hero.lead.split(/\s+/).length, `${lang} lead`).toBeLessThanOrEqual(22);
    }
  });

  it('yuridik maslahat va’da qilinmaydi: bu ibora faqat inkor bilan uchraydi', () => {
    // «maslahat emas», «не ... консультация», «not legal advice» — har uchrashida inkor bor
    expect(all('uz').match(/yuridik maslahat(?! emas)/g)).toBeNull();
    expect(all('ru').match(/(?<!не |а не )юридическ(ая|ую) консультаци/g)).toBeNull();
    expect(all('en').match(/(?<!not |is not |It is not )legal advice/g)).toBeNull();
    for (const lang of LANGS) {
      expect(LANDING[lang].footer.disclaimer.length).toBeGreaterThan(20);
      // Quruq maqtov so'zlari va o'ylab topilgan sonlar yo'q
      expect(all(lang)).not.toMatch(/seamless|next-gen|cutting-edge|revolution|инновацион|уникальн|№\s?1|100\s?%/i);
    }
  });
});

describe('sahifadagi sonlar koddagi qiymatlarga teng', () => {
  it('obuna narxi va muddati (billing.ts)', () => {
    expect(SUB_PRICE).toBe(29_000);
    for (const lang of LANGS) {
      const c = LANDING[lang];
      const price = c.price.rows[0];
      expect(price.pro, lang).toContain(money(SUB_PRICE, lang));
      expect(price.pro, lang).toContain(String(SUB_DAYS));
      expect(price.free, lang).toMatch(/^0 /);
      expect(c.faq.items[0].a, lang).toContain(money(SUB_PRICE, lang));
      expect(c.faq.items[0].a, lang).toContain(String(SUB_DAYS));
    }
  });

  it('jonli suhbat daqiqalari (voice-quota.ts)', () => {
    const guest = QUOTA.guestSec / 60;
    const user = QUOTA.userSec / 60;
    const pro = QUOTA.proPeriodSec / 60;
    expect([guest, user, pro]).toEqual([1, 1, 15]);
    for (const lang of LANGS) {
      const voice = LANDING[lang].price.rows[4];
      expect(voice.free.match(/\d+/g), lang).toEqual([String(guest)]); // jami bitta son: kirish yangi daqiqa bermaydi
      expect(voice.pro.match(/\d+/g)?.sort(), lang).toEqual([String(pro), String(SUB_DAYS)].sort());
      expect(LANDING[lang].faq.items[0].a, lang).toMatch(new RegExp(`\\b${guest}\\b`));
    }
  });

  it('botdagi kunlik savollar (bot-chat.ts)', () => {
    for (const lang of LANGS) {
      const bot = LANDING[lang].price.rows[6];
      expect(bot.free.match(/\d+/g), lang).toEqual([String(BOT_LIMITS.free.text), String(BOT_LIMITS.free.voice)]);
      expect(bot.pro.match(/\d+/g), lang).toEqual([String(BOT_LIMITS.pro.text), String(BOT_LIMITS.pro.voice)]);
    }
  });

  it('shablonlar va kalkulyatorlar (domain)', () => {
    const templates = Object.keys(DOCUMENTS).length;
    // Pullik kalkulyator bitta — ta'til (src/pages/Calculators.tsx, src/agent/tools.ts); qolganlari bepul
    const free = Object.keys(CALCULATORS).filter((id) => id !== 'tatil');
    expect(Object.keys(CALCULATORS)).toContain('tatil');
    expect(free.sort()).toEqual(['aliment', 'aliment_penya', 'davlat_boji', 'qarz_foiz']);
    for (const lang of LANGS) {
      const c = LANDING[lang];
      expect(c.price.rows[3].free, lang).toContain(String(templates));
      expect(c.price.rows[3].pro, lang).toContain(String(templates));
      // Bepul ustunda to'rtta kalkulyator sanalgan
      expect(c.price.rows[2].free.split(',').length, lang).toBe(free.length);
      // Uchinchi bo'limdagi misol besh shablonni sanaydi
      expect(c.tour.chapters[2].example.split(',').length, lang).toBe(templates);
    }
  });

  it('aliment misoli kalkulyatorning o‘zi bergan natija', () => {
    const out = CALCULATORS.aliment.compute({ income: 6_000_000, children: 2 });
    expect('headline' in out && out.headline).toBe("2 000 000 so'm");
    for (const lang of LANGS) {
      const ex = LANDING[lang].tour.chapters[1];
      for (const text of [ex.example, ex.alt]) {
        expect(text, lang).toContain(money(6_000_000, lang));
        expect(text, lang).toContain(money(2_000_000, lang));
      }
    }
  });

  it('so‘rov nechta advokatga borishi (leads.ts)', () => {
    for (const lang of LANGS) {
      expect(LANDING[lang].tour.chapters[3].example.match(/\d+/g), lang).toEqual([String(LEAD_BATCH)]);
      // Advokatlarga ham shu son aytiladi: so'rov yolg'iz ularga kelmaydi
      expect(LANDING[lang].lawyers.points[1].match(/\d+/g), lang).toEqual([String(LEAD_BATCH)]);
    }
  });

  it('hujjat tekshiruvi: bepul ko‘rinishda xulosa va xavflar ro‘yxati, to‘liq izohlar — obunada (analysis.ts)', () => {
    const locked = lockAnalysis({ docType: 'x', summary: 's', facts: [], risks: [{ level: 'high', title: 'a', detail: 'd1' }, { level: 'low', title: 'b', detail: 'd2' }], missing: ['m'], advice: ['v'] });
    // Jadvaldagi gaplar shu qoidaga tayanadi: bepulda xulosa va har bir xavfning nomi bor, ikkinchi xavf izohi, yetishmayotgan shartlar va maslahat — yo'q
    expect([locked.summary, locked.risks.map((r) => r.title), locked.risks[1].detail, locked.missing, locked.advice]).toEqual(['s', ['a', 'b'], undefined, [], []]);
    const words = { uz: [/xulosa/, /xavfli joylar ro'yxati/, /har bir xavfning izohi/], ru: [/вывод/, /список опасных мест/, /объяснение каждого риска/], en: [/summary/, /list of risky points/, /every risk explained/] };
    for (const lang of LANGS) {
      const row = LANDING[lang].price.rows[5];
      expect(row.free, lang).toMatch(words[lang][0]);
      expect(row.free, lang).toMatch(words[lang][1]);
      expect(row.pro, lang).toMatch(words[lang][2]);
    }
  });
});

describe('advokatlar haqidagi gaplar kod qilgan ishning o‘zini aytadi', () => {
  const about = (lang: Lang) => {
    const c = LANDING[lang];
    return { chapter: c.tour.chapters[3], points: c.lawyers.points, faq: c.faq.items[5].a };
  };

  it('belgi nomi ilovadagidek yozilgan (src/components/cabinet/text.ts)', () => {
    for (const lang of LANGS) {
      const mark = CABINET_TEXT[lang].mark;
      const { chapter, points, faq } = about(lang);
      for (const text of [chapter.text, points[0], faq]) expect(text, `${lang}: ${text.slice(0, 40)}`).toContain(mark);
      // Skrinshot o'zbekcha: tavsifda ekrandagi yozuvning o'zi turadi, rus va ingliz sahifasida — ilovadagi tarjimasi bilan
      expect(chapter.alt, lang).toContain(CABINET_TEXT.uz.mark);
      expect(chapter.alt, lang).toContain(mark);
      expect(LANDING[lang].lawyers.alt, lang).toContain(CABINET_TEXT.uz.cab.take);
    }
  });

  it('«ro‘yxatdagi hamma advokat tekshirilgan» deyilmaydi: belgisiz advokatlar borligi aytilgan', () => {
    const unmarked = { uz: /belgisi yo'q advokat hali tekshirilmagan/, ru: /адвокат без отметки ещё не проверен/, en: /a lawyer without the mark has not been checked yet/ };
    const stay = { uz: /ro'yxatda belgisiz turadi/, ru: /остаются в списке без отметки/, en: /stay in the list without the mark/ };
    const old = { uz: /tekshirilgan advokatni topishga/, ru: /адвоката, проверенного по реестру/, en: /a lawyer checked against/ };
    for (const lang of LANGS) {
      const { chapter, faq } = about(lang);
      expect(chapter.text, lang).toMatch(unmarked[lang]);
      expect(faq, lang).toMatch(stay[lang]);
      expect(chapter.title, lang).not.toMatch(old[lang]);
    }
  });

  it('tekshiruv tartibi: raqam — reyestrdagi faol litsenziyali bitta advokat — darhol; bo‘lmasa ism va admin', () => {
    const steps = {
      uz: [/Telegram raqamini yuboradi/, /e-advokat\.uz/, /faol litsenziyali bitta advokatga tegishli bo'lsa, profil shu zahoti tasdiqlanadi va ism reyestrdan olinadi/, /admin qo'lda tekshiradi/, /ro'yxat boshida/],
      ru: [/отправляет боту свой номер Telegram/, /e-advokat\.uz/, /принадлежит одному адвокату с действующей лицензией, профиль подтверждается сразу, а имя берётся из реестра/, /вручную проверяет администратор/, /в списке он идёт первым/],
      en: [/sends the bot their own Telegram number/, /e-advokat\.uz/, /belongs to one advocate with an active licence in the open registry[^,]*, the profile is verified at once and the name is taken from the registry/, /an admin checks the record found in the registry by hand/, /is listed first/],
    };
    for (const lang of LANGS) for (const step of steps[lang]) expect(about(lang).faq, `${lang} ${step}`).toMatch(step);
  });

  it('so‘rov: avval tasdiqlanganlarga, kontakt — birinchi qabul qilganga; ism faqat unga ko‘rinadi', () => {
    const first = { uz: /avval tasdiqlanganlarga[\s\S]*birinchi bo'lib qabul qilgan advokat mijoz bilan Davo ichida yozishadi[\s\S]*AI xulosa/, ru: /сначала проверенным[\s\S]*первым принял запрос, переписывается с клиентом в чате Davo[\s\S]*ИИ-резюме/, en: /verified ones first[\s\S]*first lawyer to accept it chats with the client inside Davo[\s\S]*AI summary/ };
    const name = { uz: /ismingizsiz[\s\S]*AI xulosa[\s\S]*Davo ichida yozishasiz/, ru: /без вашего имени[\s\S]*первым примет, вы переписываетесь прямо в Davo/, en: /without your name[\s\S]*first one to accept right inside Davo/ };
    for (const lang of LANGS) {
      expect(about(lang).points[1], lang).toMatch(first[lang]);
      expect(about(lang).chapter.example, lang).toMatch(name[lang]);
    }
  });
});
