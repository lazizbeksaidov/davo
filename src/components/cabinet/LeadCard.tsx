// Kabinetdagi bitta so'rov. Yangi so'rovda mijoz kim ekani ko'rinmaydi: ism va Telegram havolasi faqat
// advokat «Qabul qilaman»ni bosib, so'rovni birinchi bo'lib olganidan keyin chiqadi.
import { CalendarClock, Check, CircleCheck, LoaderCircle, MapPin, MessageCircle, Send, Sparkles, UserCheck, UserRound } from 'lucide-react';
import type { Lang } from '../../domain/lang';
import { LAW_AREAS } from '../../domain/lawyers';
import { t } from '../../i18n';
import type { CabinetLead } from '../../server/leads';
import { CHAT_TEXT } from '../chat/text';
import { contactLink, noteText, tintOf, type LeadNote } from './logic';
import type { CabinetText } from './text';

// Holat belgisi yo'nalish belgisi bilan bir xil balandlikda (qator tekis turadi), yozuvi 14px dan kichik emas
const pill = 'inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[0.85rem] leading-none font-bold';

export function LeadCard({ lead, T, lang, when, exact, busy, locked, blocked, hint, note, onTake, onChat }: {
  lead: CabinetLead;
  T: CabinetText['cab'];
  lang: Lang;
  /** «5 daqiqa oldin» ko'rinishidagi vaqt */
  when(at: number): string;
  /** To'liq sana va soat */
  exact(at: number): string;
  /** Shu so'rov hozir qabul qilinmoqda */
  busy: boolean;
  /** Boshqa so'rov qabul qilinmoqda: tugmalar vaqtincha bosilmaydi */
  locked: boolean;
  /** Profil ro'yxatda yashirin: server so'rovni baribir bermaydi — tugma o'rnida sababi yoziladi */
  blocked?: boolean;
  /** Tugma ostidagi izoh: ro'yxatda bir marta (birinchi yangi so'rovda) ko'rsatiladi, har kartada takrorlanmaydi */
  hint: boolean;
  note?: LeadNote;
  onTake(): void;
  /** Qabul qilingan so'rov: Davo ichidagi yozishmani ochadi */
  onChat?(): void;
}) {
  const area = lead.area ? (LAW_AREAS[lead.area]?.[lang] ?? lead.area) : T.anyArea;
  const link = lead.client ? contactLink(lead.client) : null;
  const failed = note === 'not_yours' || note === 'busy' || note === 'error';
  const L = CHAT_TEXT[lang].lead;

  return (
    <li className="card min-w-0 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {/* tint-text: yo'nalish nomi — matn, shuning uchun rangi to'qroq (styles.css): och rangli nishonda ham bemalol o'qiladi */}
        <span className={`${tintOf(lead.area)} tint-badge tint-text inline-flex min-h-8 max-w-full items-center rounded-full px-3 py-1 text-[0.85rem] leading-tight font-bold`}>{area}</span>
        {lead.state === 'new' && (
          <span className={`${pill} bg-leaf text-cream`}>
            <span aria-hidden className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" /> {T.state.new}
          </span>
        )}
        {lead.state === 'mine' && (
          <span className={`${pill} bg-mint text-leaf`}>
            <Check className="size-3.5" strokeWidth={3} aria-hidden /> {T.state.mine}
          </span>
        )}
        {lead.state === 'taken' && <span className={`${pill} bg-sand text-muted`}>{T.state.taken}</span>}
        {lead.createdAt > 0 && (
          <time dateTime={new Date(lead.createdAt).toISOString()} title={exact(lead.createdAt)} className="ml-auto shrink-0 text-[0.85rem] text-muted tabular-nums">
            {when(lead.createdAt)}
          </time>
        )}
      </div>

      <p className="mt-2.5 flex items-center gap-1.5 text-[0.9rem] leading-snug text-muted">
        <MapPin className="size-4 shrink-0" aria-hidden /> {lead.region ? t(lead.region) : T.anyRegion}
      </p>

      {lead.summary && (
        // Fuqaroning Davo bilan suhbatidan tayyorlangan qisqa xulosa: advokat vaziyatni qayta so'ramasdan tushunadi
        <div className="mt-2.5 rounded-2xl bg-mint px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-[0.85rem] font-bold tracking-wider text-leaf uppercase">
            <Sparkles className="size-4 shrink-0" aria-hidden /> {L.summary}
          </p>
          <p className={`mt-1 leading-relaxed whitespace-pre-line wrap-anywhere ${lead.state === 'taken' ? 'line-clamp-2 text-muted' : ''}`}>{lead.summary}</p>
        </div>
      )}

      {lead.text ? (
        // Boshqa advokat olgan so'rov endi ish emas: matni ikki qatorga qisqaradi, ro'yxatda joy olmaydi
        <p className={`mt-2 leading-relaxed whitespace-pre-line wrap-anywhere ${lead.state === 'taken' ? 'line-clamp-2 text-muted' : ''}`}>{lead.text}</p>
      ) : (
        <p className="mt-2 leading-snug text-muted">{T.noText}</p>
      )}

      {failed && <p className="mt-3 rounded-2xl bg-coral/10 px-3.5 py-2.5 leading-snug text-coral">{noteText(note, T)}</p>}
      {/* Kunlik chegara — xato emas, qoida: so'rov yangi bo'lib qoladi, sababi shu kartaning o'zida aytiladi */}
      {note === 'limit' && lead.state === 'new' && (
        <p className="mt-3 flex items-start gap-2 rounded-2xl bg-gold-soft px-3.5 py-2.5 leading-snug">
          <CalendarClock className="mt-0.5 size-[1.1rem] shrink-0" aria-hidden /> {noteText(note, T)}
        </p>
      )}
      {/* Yashirin profil: server so'rovni bermaydi — tugma o'rnida (yoki eski sahifada bosilgandan keyin) sababi turadi, kabinet yopilmaydi */}
      {lead.state === 'new' && (blocked || note === 'hidden') && <p className="mt-3 rounded-2xl bg-gold-soft px-3.5 py-2.5 leading-snug">{T.takeHidden}</p>}

      {lead.state === 'new' && !blocked && (
        <>
          <button
            type="button"
            onClick={onTake}
            disabled={locked}
            aria-busy={busy || undefined}
            className="on-deep mt-3.5 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-4 text-lg leading-tight font-bold transition-opacity disabled:opacity-60"
          >
            {busy ? <LoaderCircle className="size-5 shrink-0 motion-safe:animate-spin" aria-hidden /> : <Check className="size-5 shrink-0" strokeWidth={2.6} aria-hidden />}
            {busy ? T.taking : T.take}
          </button>
          {hint && <p className="mt-2 text-[0.85rem] leading-snug text-muted">{T.takeHint}</p>}
        </>
      )}

      {lead.state === 'mine' && (
        <div className="mt-3.5 rounded-2xl bg-mint p-3.5">
          {note === 'ok' && (
            <p className="mb-3 flex items-start gap-2 text-[0.9rem] leading-snug">
              <CircleCheck className="mt-0.5 size-[1.1rem] shrink-0 text-leaf" aria-hidden /> {T.accepted}
            </p>
          )}
          <p className="text-[0.85rem] font-bold tracking-wider text-leaf uppercase">{T.client}</p>
          {onChat && (
            <button type="button" onClick={onChat} className="on-deep mb-3 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-4 text-lg leading-tight font-bold">
              <MessageCircle className="size-5 shrink-0" aria-hidden /> {L.chat}
            </button>
          )}
          {lead.client ? (
            <>
              <p className="mt-1 flex items-start gap-2 text-lg leading-tight font-bold">
                <UserRound className="mt-px size-5 shrink-0 text-leaf" aria-hidden />
                <span className="min-w-0 wrap-anywhere">{lead.client.name || (lead.client.username ? `@${lead.client.username}` : '—')}</span>
              </p>
              {lead.client.username && lead.client.name && <p className="mt-0.5 pl-7 text-[0.9rem] text-muted wrap-anywhere">@{lead.client.username}</p>}
              {link && (
                // tg:// havolasi shu oynaning o'zida ochiladi: yangi oyna ochilsa brauzerda bo'sh sahifa qolib ketadi
                <a
                  href={link}
                  {...(link.startsWith('https://') ? { target: '_blank', rel: 'noreferrer' } : {})}
                  aria-label={`${T.write}: ${lead.client.name || lead.client.username || ''}`}
                  className={`mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-4 text-center leading-tight font-bold ${onChat ? 'glass' : 'on-deep bg-deep'}`}
                >
                  <Send className="size-5 shrink-0" aria-hidden /> {T.write}
                </a>
              )}
              {!lead.client.username && <p className="mt-2 text-[0.85rem] leading-snug text-muted">{T.noUsername}</p>}
            </>
          ) : (
            <p className="mt-1 flex items-center gap-2 leading-snug text-muted">
              <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden /> {T.clientLoading}
            </p>
          )}
          {!!lead.takenAt && <p className="mt-2.5 text-[0.85rem] leading-snug text-muted tabular-nums">{T.takenAt(exact(lead.takenAt))}</p>}
        </div>
      )}

      {lead.state === 'taken' && (
        <p className={`mt-3 flex items-center gap-2 leading-snug ${note === 'taken' ? 'rounded-2xl bg-gold-soft px-3.5 py-2.5 font-semibold' : 'text-[0.92rem] text-muted'}`}>
          <UserCheck className="size-[1.1rem] shrink-0" aria-hidden /> {note === 'taken' ? T.lostRace : T.takenByOther}
        </p>
      )}
    </li>
  );
}
