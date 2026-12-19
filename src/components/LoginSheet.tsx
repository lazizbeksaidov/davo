// Telegram orqali kirish oynasi. Server imzoni tekshiradi.
// Oddiy brauzerda — Login Widget. Vidjet faqat BotFather'da ko'rsatilgan domenda ishlaydi; boshqa manzilda Telegram tugma o'rniga «Bot domain invalid» deb yozadi.
// Shuning uchun avval serverdan so'raladi: tugma shu manzilda ishlamasa, uning o'rniga botga o'tish tugmasi ko'rsatiladi.
// Bunday paytda chaqiruvchi bergan sabab ko'rsatilmaydi: u faqat tugma bilan bajariladigan narsani va'da qiladi («yozganlaringiz saqlanadi»).
// Telegram ichida (Mini App) vidjet ko'rsatilmaydi: uning tasdiqlash oynasi Telegram'ning o'z oynasida ochilmaydi. U yerda kirish Telegram bergan
// ma'lumot bilan o'zi bajariladi, o'tmasa — sababi va «Qayta urinish». Shu brauzerda boshqa hisob saqlangan bo'lsa, almashtirishdan oldin odamdan so'raladi.
import { t } from '../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LoaderCircle, RotateCw, Send, X } from 'lucide-react';
import { BOT_USERNAME, inMiniApp, initDataUser, loginFromMiniApp, loginWithWidget, miniAppData, miniAppFail, miniAppOther, useAccount, type MiniAppFail } from '../account';
import type { Lang } from '../domain/lang';
import { getLang } from '../lang';
import { useSheet } from './useSheet';

/**
 * Tekshiruv shuncha vaqtda javob bermasa kutish to'xtaydi: aylanuvchi belgi abadiy turib qolmaydi. Server Telegramni o'zi 4 soniyagacha
 * kutadi, shuning uchun bu yerda vaqt kengroq. Eski brauzerlarda AbortSignal.timeout yo'q — u yerda brauzerning o'z kutish vaqti ishlaydi.
 */
const CHECK_TIMEOUT_MS = 10_000;
const deadline = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(CHECK_TIMEOUT_MS) : undefined);

/** Vidjet shu manzilda ishlaydimi: sahifa ochiq turganda bir marta so'raladi. Tekshirib bo'lmasa — avvalgidek tugma ko'rsatiladi. */
let widgetOk: Promise<boolean> | undefined;
const checkWidget = () =>
  (widgetOk ??= fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'widget' }), signal: deadline() })
    .then((r) => r.json())
    .then((j: { ok?: boolean | null }) => j.ok !== false)
    .catch(() => true));

/** Telegram ichidagi kirish matnlari. tg — Telegram ko'rsatgan hisob (o'qib bo'lmasa bo'sh), stored — shu brauzerda saqlangan hisob */
const MINI_TEXT: Record<Lang, { signing: string; retry: string; fail: Record<Exclude<MiniAppFail, 'other'>, string>; other: (stored: string, tg: string) => string; switchTo: (tg: string) => string; stay: (stored: string) => string }> = {
  uz: {
    signing: 'Telegram hisobingiz bilan kirilmoqda…',
    retry: 'Qayta urinish',
    fail: {
      network: "Kirib bo'lmadi: server javob bermadi. Internetni tekshirib, qayta urinib ko'ring.",
      many: "Juda ko'p urinish bo'ldi. Bir necha daqiqadan keyin qayta urinib ko'ring.",
      stale: "Telegram bergan kirish ma'lumoti eskirgan. Davoni yopib, botdan qayta oching — hisobingiz o'zi ochiladi.",
    },
    other: (stored, tg) => `Bu qurilmada «${stored}» hisobi bilan kirilgan, Telegram esa Davoni ${tg ? `«${tg}» hisobi` : 'boshqa hisob'} bilan ochdi. Qaysi hisobda davom etasiz?`,
    switchTo: (tg) => (tg ? `«${tg}» hisobiga o'tish` : "Telegram'dagi hisobga o'tish"),
    stay: (stored) => `«${stored}» hisobida qolish`,
  },
  ru: {
    signing: 'Входим через ваш Telegram…',
    retry: 'Повторить',
    fail: {
      network: 'Не удалось войти: сервер не ответил. Проверьте интернет и попробуйте ещё раз.',
      many: 'Слишком много попыток. Повторите через несколько минут.',
      stale: 'Данные для входа от Telegram устарели. Закройте Davo и откройте его из бота заново — вход выполнится сам.',
    },
    other: (stored, tg) => `На этом устройстве выполнен вход как «${stored}», а Telegram открыл Davo ${tg ? `под аккаунтом «${tg}»` : 'под другим аккаунтом'}. В каком аккаунте продолжить?`,
    switchTo: (tg) => (tg ? `Перейти в «${tg}»` : 'Перейти в аккаунт из Telegram'),
    stay: (stored) => `Остаться в «${stored}»`,
  },
  en: {
    signing: 'Signing in with your Telegram account…',
    retry: 'Try again',
    fail: {
      network: 'Could not sign in: the server did not answer. Check your connection and try again.',
      many: 'Too many attempts. Try again in a few minutes.',
      stale: 'The sign-in data from Telegram is out of date. Close Davo and open it from the bot again — you will be signed in automatically.',
    },
    other: (stored, tg) => `This device is signed in as “${stored}”, but Telegram opened Davo ${tg ? `as “${tg}”` : 'with a different account'}. Which account do you want to continue with?`,
    switchTo: (tg) => (tg ? `Switch to “${tg}”` : 'Switch to the Telegram account'),
    stay: (stored) => `Stay as “${stored}”`,
  },
};

/** Hisobni tanib olish uchun: ism va (bo'lsa) username — ismni istalgancha qo'yish mumkin, username esa takrorlanmaydi */
const whoIs = (a: { name: string; username: string | null } | null | undefined): string => (!a ? '' : a.username && a.username !== a.name ? `${a.name} (@${a.username})` : a.name);

export function LoginSheet({ open, reason, onClose }: { open: boolean; reason?: string; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const dialog = useSheet<HTMLDivElement>(open, onClose);
  const [error, setError] = useState('');
  const [widget, setWidget] = useState<boolean | null>(null); // null — hali tekshirilmoqda
  // onClose har chizishda yangi funksiya bo'lib keladi: vidjet qayta yuklanib, tugma miltillamasligi uchun ref orqali chaqiriladi
  const close = useRef(onClose);
  close.current = onClose;
  const mini = inMiniApp();
  const M = MINI_TEXT[getLang()]; // t() kabi: til almashsa ilova qayta chiziladi va oyna yangi tilni oladi
  const account = useAccount();
  // Telegram ichida: null — kirilmoqda; qolgani — nima uchun o'tmadi ('other' — avval odam hisobni tanlaydi)
  const [fail, setFail] = useState<MiniAppFail | null>(null);
  // Odam Telegram'dagi hisobga o'tishni tanlagan: «Qayta urinish» ham shu tanlov bilan ketadi
  const switching = useRef(false);

  const enter = useCallback(async (switchAccount: boolean) => {
    switching.current = switchAccount;
    setFail(null);
    const acc = await loginFromMiniApp({ switchAccount });
    if (acc) close.current();
    else setFail(miniAppFail() ?? 'network');
  }, []);

  useEffect(() => {
    if (!open || !mini) return;
    // Boshqa hisob saqlangan bo'lsa avval odam tanlaydi; aks holda oyna ochilishi bilan kirishga uriniladi (Telegram ichida buning uchun tugma kerak emas)
    if (miniAppOther()) setFail('other');
    else void enter(false);
  }, [open, mini, enter]);

  // Tanlov ko'rsatilib turganda saqlangan hisob yo'qolsa (sessiyasi eskirgan ekan) — tanlaydigan narsa qolmaydi: oddiy kirishga o'tiladi
  useEffect(() => {
    if (open && mini && fail === 'other' && !account) void enter(false);
  }, [open, mini, fail, account, enter]);

  useEffect(() => {
    if (!open || mini) return;
    let alive = true;
    void checkWidget().then((ok) => alive && setWidget(ok));
    return () => {
      alive = false;
    };
  }, [open, mini]);

  useEffect(() => {
    if (!open || mini || widget !== true || !box.current) return;
    setError('');
    (window as unknown as { onDavoTelegramAuth?: (u: unknown) => void }).onDavoTelegramAuth = (user) => {
      loginWithWidget(user)
        .then(() => close.current())
        .catch(() => setError(t("Telegram tasdig'i o'tmadi. Qaytadan urinib ko'ring.")));
    };
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', BOT_USERNAME);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '14');
    s.setAttribute('data-lang', getLang());
    s.setAttribute('data-request-access', 'write');
    s.setAttribute('data-onauth', 'onDavoTelegramAuth(user)');
    box.current.replaceChildren(s);
  }, [open, mini, widget]);

  const stored = whoIs(account);
  const tg = mini ? whoIs(initDataUser(miniAppData())) : '';
  const wide = 'inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-center text-lg leading-tight font-bold [overflow-wrap:anywhere]';

  return (
    <AnimatePresence>
      {open && (
        // tg-top: oyna Telegram to'liq ekranidagi tepa panel ostidan boshlanadi (yopish tugmasi uning ortida qolmaydi)
        <motion.div className="tg-top fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            ref={dialog}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={t('Kirish')}
            // Kichik telefonda oyna ekrandan baland bo'lib ketsa, o'zining ichida suriladi (tugma ekrandan tashqarida qolmaydi)
            className="glass glass-blur max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[2rem] !bg-cream/90 p-6 outline-none md:rounded-[2rem]"
            initial={{ y: 60 }}
            animate={{ y: 0 }}
            exit={{ y: 60 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-display text-3xl font-bold">{t('Telegram orqali kirish')}</h2>
              <button type="button" onClick={onClose} aria-label={t('Yopish')} className="grid h-11 w-11 place-items-center rounded-full hover:bg-sand">
                <X className="h-6 w-6" />
              </button>
            </div>
            {mini ? (
              fail === 'other' ? (
                // Saqlangan hisob jimgina almashtirilmaydi: ikkala hisob nomi bilan ko'rsatiladi va odam o'zi tanlaydi
                <>
                  {/* Uzun username bo'shliqsiz bitta so'z: tor ekranda oynadan chiqib ketmasin */}
                  <p className="text-lg text-ink/80 [overflow-wrap:anywhere]">{M.other(stored, tg)}</p>
                  <div className="mt-5 grid gap-2.5">
                    <button type="button" onClick={() => void enter(true)} className={`on-deep bg-deep ${wide}`}>
                      {M.switchTo(tg)}
                    </button>
                    <button type="button" onClick={onClose} className={`glass ${wide}`}>
                      {M.stay(stored)}
                    </button>
                  </div>
                </>
              ) : fail === null ? (
                <div role="status" className="flex min-h-24 flex-col items-center justify-center gap-3 text-center">
                  <LoaderCircle className="size-7 text-leaf motion-safe:animate-spin" aria-hidden />
                  <p className="text-lg text-ink/80">{M.signing}</p>
                </div>
              ) : (
                <>
                  {reason && <p className="mb-3 text-lg text-ink/80">{reason}</p>}
                  <p role="alert" className="rounded-2xl bg-coral/10 px-4 py-3 text-coral">
                    {M.fail[fail]}
                  </p>
                  {/* Eskirgan ma'lumot bilan qayta urinish foydasiz: u holda faqat ilovani botdan qayta ochish yordam beradi */}
                  {fail !== 'stale' && (
                    <button type="button" onClick={() => void enter(switching.current)} className={`on-deep mt-5 bg-deep ${wide}`}>
                      <RotateCw className="h-5 w-5 shrink-0" aria-hidden /> {M.retry}
                    </button>
                  )}
                </>
              )
            ) : widget === null ? (
              // Tugma shu manzilda ishlashi hali tekshirilmoqda: javob kelguncha sabab ham, tugma ham chiqmaydi (chiqib, keyin yo'qolib qolmasin)
              <div role="status" aria-label={t('Tekshirilmoqda…')} className="flex min-h-24 items-center justify-center">
                <LoaderCircle className="size-7 text-leaf motion-safe:animate-spin" aria-hidden />
              </div>
            ) : widget ? (
              <>
                <p className="text-lg text-ink/80">{reason || t("Bir marta bosing — ro'yxatdan o'tasiz. Parol ham, telefon raqam ham kerak emas.")}</p>
                <p className="mt-3 text-base text-ink/75">{t("Kirganingizdan keyin tayyor arizani Telegram'ingizga fayl qilib yubora olamiz.")}</p>
                <div ref={box} className="mt-5 flex min-h-12 justify-center" />
              </>
            ) : (
              <>
                <p className="text-lg text-ink/80">{t("Saytda Telegram orqali kirish hozircha yoqilmagan. Botni oching: u yerda Davo to'liq ishlaydi va hisobingiz o'zi ochiladi.")}</p>
                <a href={`https://t.me/${BOT_USERNAME}?start=site`} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-5 py-4 text-center text-lg leading-tight font-bold text-white">
                  <Send className="h-5 w-5 shrink-0" aria-hidden /> {t('Telegram botni ochish')}
                </a>
              </>
            )}
            {error && <p className="mt-3 rounded-2xl bg-coral/10 px-4 py-2 text-coral">{error}</p>}
            {/* Advokatga so'rov matni saqlanadi va advokatlarga boradi: «savol matni saqlanmaydi» degan gap shu holatni chetlab o'tmasin */}
            <p className="mt-4 text-sm text-muted">{t("Kirish orqali ismingiz va Telegram username'ingiz Davoda saqlanishiga rozilik bildirasiz. Saytdagi savollaringiz matni saqlanmaydi (advokatga so'rov bundan mustasno); botdagi suhbat bir sutkadan keyin o'chiriladi.")}</p>
            {/* Telegram ichida vidjet tugmasi yo'q va odam allaqachon botning yonida — bu havola faqat oddiy brauzer uchun */}
            {!mini && widget !== false && (
              <a href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer" className="mt-3 block text-center text-base font-semibold text-leaf underline">
                {t("Tugma ko'rinmasa, botni oching:")} @{BOT_USERNAME}
              </a>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
