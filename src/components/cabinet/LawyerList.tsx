// «Advokat» bo'limidagi advokatlar ro'yxati. Hudud tanlangan bo'lsa ikki qism: avval shu hududdagilar, keyin bosilganda ochiladigan boshqa
// hududlar (odam xohlasa boshqa hududdan ham tanlaydi). Hudud tanlanmagan bo'lsa ro'yxat avvalgidek bitta.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, LoaderCircle, MapPin, MessageCircle, ShieldCheck } from 'lucide-react';
import type { Lang } from '../../domain/lang';
import { LAW_AREAS, type LawyerCard } from '../../domain/lawyers';
import { t } from '../../i18n';
import { REGION_TEXT } from '../region-text';
import { initialsOf, splitByRegion, tintOf } from './logic';

/** «Boshqa hududlar» bir marta ochilsa, sahifa yangilanguncha ochiq turadi (bo'limdan chiqib qaytilganda ham) */
let othersOpened = false;

const groupTitle = 'flex items-center gap-2 px-1 text-[0.95rem] leading-tight font-bold';
const count = 'rounded-full bg-mint px-2 py-0.5 text-[0.8rem] leading-none font-bold text-leaf tabular-nums';

/** filtered — sahifada yo'nalish filtri tanlangan: hududda advokat yo'qligi haqidagi gap shunga qarab aytiladi */
/** `onWrite` — advokatga Davo ichida yozish (Telegram shaxsiy chatiga chiqilmaydi); `busy` — hozir yozishmasi ochilayotgan advokat */
export function LawyerList({ list, region, filtered, lang, mark, onWrite, busy }: { list: LawyerCard[]; region: string | null; filtered: boolean; lang: Lang; mark: string; onWrite(username: string): void; busy: string | null }) {
  const R = REGION_TEXT[lang];
  const [opened, setOpened] = useState(othersOpened);
  const othersHeading = useRef<HTMLHeadingElement>(null);
  /** Ochish tugmasi yo'qoladi: fokus uning o'rnida paydo bo'lgan sarlavhaga o'tadi (klaviatura va ekran o'quvchi joyini yo'qotmaydi) */
  const focusOthers = useRef(false);
  useEffect(() => {
    if (!opened || !focusOthers.current) return;
    focusOthers.current = false;
    othersHeading.current?.focus();
  }, [opened]);

  const split = splitByRegion(list, region);
  const openOthers = () => {
    othersOpened = true;
    focusOthers.current = true;
    setOpened(true);
  };
  if (!split)
    return (
      <Wrap>
        <Cards items={list} lang={lang} mark={mark} onWrite={onWrite} busy={busy} />
      </Wrap>
    );
  const { near, far } = split;
  // Hududda hech kim yo'q bo'lsa boshqa hududlar darhol ochiq: odam bo'sh joyda qolmaydi
  const showFar = opened || near.length === 0;

  return (
    <Wrap>
      {near.length > 0 ? (
        <div className="grid gap-2.5">
          <h3 className={groupTitle}>
            {R.near} <span className={count}>{near.length}</span>
          </h3>
          <Cards items={near} lang={lang} mark={mark} onWrite={onWrite} busy={busy} />
        </div>
      ) : (
        <p className="px-1 text-[0.95rem] leading-snug text-muted">{filtered ? R.noneArea : R.none}</p>
      )}
      {far.length > 0 &&
        (showFar ? (
          <div className="grid gap-2.5">
            <h3 ref={othersHeading} tabIndex={-1} className={groupTitle}>
              {R.othersTitle} <span className={count}>{far.length}</span>
            </h3>
            <Cards items={far} lang={lang} mark={mark} onWrite={onWrite} busy={busy} />
          </div>
        ) : (
          <button type="button" aria-expanded={false} onClick={openOthers} className="glass flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-center leading-tight font-bold">
            {R.others(far.length)} <ChevronDown className="size-5 shrink-0" aria-hidden />
          </button>
        ))}
    </Wrap>
  );
}

/**
 * Ro'yxat doim bitta o'ram ichida: sahifaning kirish animatsiyasi (.rise > *, styles.css) faqat shu o'ramga tegadi. Guruhlar sahifaning
 * to'g'ridan-to'g'ri bolalari bo'lsa, keyin paydo bo'lgan guruh (ochilgan «Boshqa hududlar», hudud tanlangach ajralgan ro'yxat) o'sha
 * animatsiyani kechikish bilan qayta o'ynab, chorak soniya bo'sh joy qoldirardi. gap-3.5 — sahifa oralig'ining o'zi
 */
function Wrap({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3.5">{children}</div>;
}

function Cards({ items, lang, mark, onWrite, busy }: { items: LawyerCard[]; lang: Lang; mark: string; onWrite(username: string): void; busy: string | null }) {
  return (
    // Tartib serverdan keladi (avval reyestr bo'yicha tasdiqlanganlar): bu yerda qayta saralanmaydi
    <ul className="grid grid-cols-1 gap-2.5">
      {items.map((l) => (
        <li key={l.username} className={`${tintOf(l.area)} card p-3.5`}>
          <div className="flex items-center gap-3">
            {/* tint-text: bosh harflar — matn, shuning uchun rangi to'qroq (kabinetdagi yo'nalish belgisi bilan bir xil qoida, styles.css) */}
            <span aria-hidden className="tint-badge tint-text grid size-12 shrink-0 place-items-center rounded-full text-[1.02rem] leading-none font-bold tracking-tight">
              {initialsOf(l.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="leading-tight font-bold">
                <span className="line-clamp-2 break-words">{l.name}</span>
              </p>
              <p className="mt-0.5 text-[0.9rem] leading-snug text-muted">{LAW_AREAS[l.area]?.[lang] ?? l.area}</p>
              <p className="flex items-center gap-1 text-[0.85rem] text-muted">
                <MapPin className="size-3.5 shrink-0" aria-hidden /> {t(l.region)}
              </p>
            </div>
            <button type="button" onClick={() => onWrite(l.username)} disabled={busy !== null} aria-busy={busy === l.username} aria-label={`${t('Davo ichida yozish')}: ${l.name}`} title={t('Davo ichida yozish')} className="on-deep grid size-12 shrink-0 place-items-center rounded-full bg-deep disabled:opacity-60">
              {busy === l.username ? <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden /> : <MessageCircle className="size-5" aria-hidden />}
            </button>
          </div>
          {/* Reyestr belgisi va tuzilma kartochkaning to'liq enida: ism yonidagi tor ustunda belgi uch qatorga bo'linib, kartochka cho'zilib ketardi.
              Ro'yxatda belgi fonsiz, bitta sokin qator (kabinetdagi to'q belgi — Verification.tsx — o'zgarmagan): har kartochkada takrorlanadi, og'ir bo'lmasin.
              Tuzilma nomi belgi matni ostida, sig'masa oxiri qirqiladi. Belgisiz advokat — eski tartibda qo'shilgan, hali tekshirilmagan */}
          {l.verified && (
            <div className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-1.5 gap-y-0.5 border-t border-sand/70 pt-2.5">
              <ShieldCheck className="mt-[0.12em] size-4 text-leaf" aria-hidden />
              <p className="text-[0.88rem] leading-snug font-semibold text-balance text-leaf">{mark}</p>
              {l.firm && (
                <p className="col-start-2 truncate text-[0.8rem] leading-snug tracking-wide text-muted" title={l.firm}>
                  {l.firm}
                </p>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
