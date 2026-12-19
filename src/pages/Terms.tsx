// Foydalanish shartlari va maxfiylik: /shartlar. Matn src/domain/terms.ts da; rus va ingliz tilida lug'at orqali ko'rsatiladi.
import { ArrowLeft } from 'lucide-react';
import { BOT_USERNAME } from '../account';
import { TERMS_SECTIONS, TERMS_TEXT, TERMS_UPDATED } from '../domain/terms';
import { t } from '../i18n';
import { useLang } from '../lang';

export default function Terms() {
  const lang = useLang(); // til o'zgarsa sahifa qayta chiziladi
  return (
    <div className="grain tg-top min-h-dvh">
      <main className="mx-auto w-full max-w-2xl px-5 pt-4 pb-12">
        <a
          // To'g'ridan-to'g'ri ochilgan sahifadan (masalan, botdagi havola) ilovaga qaytiladi: "/" endi oddiy brauzerda tanishtiruv sahifasi
          href="/app"
          onClick={(e) => {
            // Ilovadan (yoki tanishtiruv sahifasidan) kelingan bo'lsa — orqaga: Telegram Mini App holati (to'liq ekran, kirish) saqlanadi
            if (history.length > 1 && document.referrer.startsWith(location.origin)) {
              e.preventDefault();
              history.back();
            }
          }}
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-leaf"
        >
          <ArrowLeft className="size-5" aria-hidden /> {t(TERMS_TEXT.back)}
        </a>
        <h1 className="mt-3 font-display text-[clamp(1.45rem,7vw,2rem)] leading-tight font-bold tracking-tight [overflow-wrap:anywhere]">{t(TERMS_TEXT.title)}</h1>
        <p className="mt-2 text-muted">
          {t(TERMS_TEXT.updated)}: {TERMS_UPDATED}. {t(TERMS_TEXT.intro)}
        </p>
        {lang !== 'uz' && <p className="mt-2 rounded-2xl bg-sand/60 px-4 py-2.5 text-[0.95rem] leading-snug">{t(TERMS_TEXT.translated)}</p>}

        {TERMS_SECTIONS.map((s) => (
          <section key={s.title} className="mt-7">
            <h2 className="font-display text-xl font-bold tracking-tight">{t(s.title)}</h2>
            <ul className="mt-2.5 grid gap-2">
              {s.items.map((x) => (
                <li key={x} className="flex gap-2.5 leading-relaxed">
                  <span className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden /> {t(x)}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section className="card mt-8 p-5">
          <h2 className="font-display text-xl font-bold tracking-tight">{t(TERMS_TEXT.contact)}</h2>
          <p className="mt-1.5 leading-relaxed">
            {t(TERMS_TEXT.contactText)}{' '}
            <a className="font-bold text-leaf underline underline-offset-4" href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer">
              @{BOT_USERNAME}
            </a>
          </p>
        </section>
      </main>
    </div>
  );
}
