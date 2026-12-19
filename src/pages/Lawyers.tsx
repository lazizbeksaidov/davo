// "Advokat topish": admin tasdiqlagan advokatlar ro'yxati (botda /advokat orqali qo'shiladi). Yozish — Telegram orqali.
import { useEffect, useState } from 'react';
import { BadgeCheck, MapPin, Scale, Send, UserPlus } from 'lucide-react';
import { BOT_USERNAME } from '../account';
import { api } from '../analytics';
import { LAW_AREAS, type LawyerCard } from '../domain/lawyers';
import { t } from '../i18n';
import { useLang } from '../lang';

const TINT: Record<string, string> = { oila: 'oila', mehnat: 'mehnat', fuqarolik: 'qarz', uy: 'uy', jinoyat: 'sud', biznes: 'istemolchi' };

export function Lawyers() {
  const lang = useLang();
  const [list, setList] = useState<LawyerCard[] | null>(null);
  const [area, setArea] = useState<string>();
  useEffect(() => {
    let alive = true;
    api('/api/lawyers')
      .then((r) => (r.ok ? r.json() : { lawyers: [] }))
      .then((j: { lawyers?: LawyerCard[] }) => alive && setList(j.lawyers ?? []))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, []);

  const shown = (list ?? []).filter((l) => !area || l.area === area);
  const chip = (active: boolean) => `shrink-0 rounded-full px-3.5 text-[0.92rem] font-bold min-h-11 ${active ? 'on-deep bg-deep' : 'glass'}`;

  return (
    <div className="rise grid grid-cols-1 gap-3.5">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <button type="button" onClick={() => setArea(undefined)} className={chip(!area)}>
          {t('Hammasi')}
        </button>
        {Object.entries(LAW_AREAS).map(([k, v]) => (
          <button key={k} type="button" onClick={() => setArea(k)} className={chip(area === k)}>
            {v[lang]}
          </button>
        ))}
      </div>

      {list === null ? (
        <div aria-busy className="grid gap-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card h-[5.5rem] animate-pulse" />
          ))}
        </div>
      ) : shown.length ? (
        <ul className="grid grid-cols-1 gap-2.5">
          {shown.map((l) => (
            <li key={l.username} className={`tint-${TINT[l.area] ?? 'sud'} card flex items-center gap-3 p-3.5`}>
              <span className="tint-badge grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold">{l.name.slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 leading-tight font-bold">
                  <span className="line-clamp-2 break-words">{l.name}</span> <BadgeCheck className="size-4 shrink-0 text-leaf" aria-label={t('Tasdiqlangan')} />
                </p>
                <p className="mt-0.5 text-[0.9rem] leading-snug text-muted">{LAW_AREAS[l.area]?.[lang] ?? l.area}</p>
                <p className="flex items-center gap-1 text-[0.85rem] text-muted">
                  <MapPin className="size-3.5 shrink-0" aria-hidden /> {t(l.region)}
                </p>
              </div>
              <a href={`https://t.me/${l.username}`} target="_blank" rel="noreferrer" aria-label={`${t('Telegramda yozish')}: ${l.name}`} className="on-deep grid size-12 shrink-0 place-items-center rounded-full bg-deep">
                <Send className="size-5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card grid place-items-center gap-2 px-5 py-8 text-center">
          <span className="tint-sud tint-badge grid size-16 place-items-center rounded-2xl">
            <Scale className="size-8" aria-hidden />
          </span>
          <p className="text-xl font-bold">{t("Ro'yxat to'ldirilmoqda")}</p>
          <p className="max-w-xs leading-snug text-muted">{t("Bu yo'nalishda hozircha tasdiqlangan advokat yo'q. So'rov qoldiring — mos advokat topilganda botda xabar beramiz.")}</p>
        </div>
      )}

      <a href={`https://t.me/${BOT_USERNAME}?start=need${area ? `_${area}` : ''}`} target="_blank" rel="noreferrer" className="on-deep flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-deep px-4 text-center text-lg leading-tight font-bold">
        <Send className="size-5 shrink-0" aria-hidden /> {t("Advokat kerak — so'rov qoldirish")}
      </a>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <span className="tint-mehnat tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
          <UserPlus className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 basis-40">
          <p className="leading-tight font-bold">{t('Advokatmisiz?')}</p>
          <p className="text-[0.9rem] leading-snug text-muted">{t("Ro'yxatga bepul qo'shiling: mijozlar sizga Telegram orqali yozadi.")}</p>
        </div>
        <a href={`https://t.me/${BOT_USERNAME}?start=lawyer`} target="_blank" rel="noreferrer" className="glass inline-flex min-h-11 shrink-0 items-center rounded-full px-4 font-bold">
          {t("Qo'shilish")}
        </a>
      </div>

      <p className="text-center text-sm leading-snug text-balance text-muted">{t("Davo advokatlar uchun kafolat bermaydi. Kelishishdan oldin advokatlik guvohnomasini so'rang.")}</p>
    </div>
  );
}
