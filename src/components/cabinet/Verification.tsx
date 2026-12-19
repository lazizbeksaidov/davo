// Adliya vazirligi reyestri bo'yicha tekshiruv: belgi (ro'yxat kartochkasi va kabinet uchun bitta) va kabinetdagi holat bloki.
// Belgi faqat rang emas — ikonka va so'z birga: rangni ajratmaydigan odam ham, ekran o'quvchi ham tushunadi.
import { EyeOff, Hourglass, Landmark, ShieldCheck, type LucideIcon } from 'lucide-react';
import { BOT_USERNAME } from '../../account';
import type { Lang } from '../../domain/lang';
import type { Cabinet } from '../../server/leads';
import { profileNotice, regDate } from './logic';
import type { CabinetText } from './text';

/** Reyestr belgisi. Uzun tarjima (inglizcha) satrga sig'masa keyingi qatorga o'tadi, ismni kartochkadan siqib chiqarmaydi */
export function RegistryMark({ label, className = 'bg-mint text-leaf' }: { label: string; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-start gap-1 rounded-lg px-2 py-0.5 text-[0.92rem] leading-snug font-bold ${className}`}>
      <ShieldCheck className="mt-[0.15em] size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{label}</span>
    </span>
  );
}

/** Botdagi tekshiruv: ?start=lawyer advokat oqimini ochadi, bot raqam yuborish tugmasini o'zi ko'rsatadi */
const VERIFY_LINK = `https://t.me/${BOT_USERNAME}?start=lawyer`;

const TONE: Record<'review' | 'hidden' | 'offer', { icon: LucideIcon; badge: string }> = {
  review: { icon: Hourglass, badge: 'tint-qarz tint-badge' },
  hidden: { icon: EyeOff, badge: 'bg-coral/10 text-coral' },
  offer: { icon: ShieldCheck, badge: 'tint-mehnat tint-badge' },
};

/** Kabinetdagi profil ostidagi blok: tasdiqlangan advokatga reyestr ma'lumoti, qolganlarga holat va botga o'tish tugmasi */
export function ProfileStatus({ profile, T, lang }: { profile: Cabinet['profile']; T: CabinetText['cab']; lang: Lang }) {
  const kind = profileNotice(profile);
  if (kind === 'verified') {
    const rows = [
      { label: T.reg.fullName, value: profile.fullName },
      { label: T.reg.firm, value: profile.firm },
      { label: T.reg.licType, value: profile.licType },
      { label: T.reg.since, value: regDate(profile.since, lang) },
    ].filter((r): r is { label: string; value: string } => !!r.value);
    if (!rows.length) return null;
    return (
      <section aria-labelledby="cabinet-reg-title" className="card p-4">
        <h3 id="cabinet-reg-title" className="flex items-center gap-2.5 text-[1.02rem] leading-tight font-bold">
          <span aria-hidden className="tint-mehnat tint-badge grid size-9 shrink-0 place-items-center rounded-xl">
            <Landmark className="size-[1.1rem]" />
          </span>
          {T.reg.title}
        </h3>
        <dl className="mt-3 grid grid-cols-1 gap-2.5">
          {rows.map((r) => (
            <div key={r.label} className="min-w-0">
              <dt className="text-[0.92rem] leading-snug text-muted">{r.label}</dt>
              <dd className="text-[1rem] leading-snug font-semibold wrap-anywhere">{r.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[0.92rem] leading-snug text-muted">{T.reg.source}</p>
      </section>
    );
  }
  const { icon: Icon, badge } = TONE[kind];
  const title = kind === 'review' ? T.verify.reviewTitle : kind === 'hidden' ? T.verify.hiddenTitle : T.verify.offerTitle;
  const text = kind === 'review' ? T.verify.review : kind === 'hidden' ? T.verify.hidden : T.verify.offer;
  return (
    <section role="status" className="card grid grid-cols-1 gap-3 p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className={`grid size-12 shrink-0 place-items-center rounded-2xl ${badge}`}>
          <Icon className="size-6" />
        </span>
        <div className="min-w-0">
          <p className="leading-tight font-bold">{title}</p>
          <p className="mt-1 text-[0.95rem] leading-snug text-muted">{text}</p>
        </div>
      </div>
      {/* Qo'lda ko'rilayotgan arizada advokat qiladigan ish yo'q: botga yuboradigan tugma ko'rsatilmaydi */}
      {kind !== 'review' && (
        <a href={VERIFY_LINK} target="_blank" rel="noreferrer" className="on-deep inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-center leading-tight font-bold">
          <ShieldCheck className="size-5 shrink-0" aria-hidden /> {T.verify.button}
        </a>
      )}
    </section>
  );
}
