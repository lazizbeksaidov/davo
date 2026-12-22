// "Advokat" bo'limi. Fuqaro so'rov qoldiradi (navbat bilan mos advokatlarga boradi) yoki ro'yxatdan o'zi tanlab, Davo ichida yozadi.
// Hudud tanlangan bo'lsa ro'yxatda shu hududdagilar birinchi turadi (LawyerList); hudud shu yerda, kerak bo'lgan paytda so'raladi (RegionBar).
// Tasdiqlangan advokat shu sahifada kabinetini ko'radi: botdagi «Kabinet» tugmasi ilovani ?open=cabinet bilan ochadi.
// Kirgan foydalanuvchida «Suhbatlarim» bor: advokat bilan Davo ichida yozishma; botdagi tugma uni ?open=chat&lead=<id> bilan ochadi.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BriefcaseBusiness, Hourglass, RefreshCw, Scale, Send, UserPlus, UsersRound, WifiOff } from 'lucide-react';
import { BOT_USERNAME, refreshAccount, requestLogin, useAccount } from '../account';
import { loadDirectory } from '../components/cabinet/api';
import { Cabinet, CabinetSkeleton } from '../components/cabinet/Cabinet';
import { LawyerList } from '../components/cabinet/LawyerList';
import { inTelegram, opensCabinet, viewOf, type LawyersView } from '../components/cabinet/logic';
import { NeedForm } from '../components/cabinet/NeedForm';
import { ChatEntry, ChatScreen, type ChatRoute } from '../components/chat/ChatScreen';
import { useDirectChat } from '../components/chat/DirectChat';
import { chatLeadOf } from '../components/chat/logic';
import { CABINET_TEXT, type CabinetText } from '../components/cabinet/text';
import { RegionBar } from '../components/RegionPicker';
import { LAW_AREAS, type LawyerCard } from '../domain/lawyers';
import { t } from '../i18n';
import { useLang } from '../lang';
import { useRegion, useRegionSettled } from '../region';

/** Botdagi tugma bilan ochilganda Telegram orqali kirish tugashi shuncha kutiladi (ro'yxat ko'rinib, keyin kabinetga sakramasin) */
const SETTLE_MS = 5000;
/** Kutish bir marta bo'ladi: bo'limga qayta kirilganda holat allaqachon ma'lum */
let settledOnce = false;
/** Botdagi «Chat» havolasi (?open=chat&lead=<id>) bir marta ochiladi: bo'limga qayta kirilganda yozishma yana o'zi ochilib ketmaydi */
let deepChatUsed = false;

export function Lawyers() {
  const lang = useLang();
  const T = CABINET_TEXT[lang];
  const account = useAccount();
  /** Ro'yxatdagi advokatga «Yozish» — Davo ichidagi yozishma (Telegram shaxsiy chatiga chiqilmaydi) */
  const direct = useDirectChat(lang);
  const region = useRegion();
  const regionReady = useRegionSettled();
  const [list, setList] = useState<LawyerCard[] | null>(null);
  /** Ro'yxat yuklanmadi: bu «hali advokat yo'q» degani emas — bo'sh holat o'rniga xato va «Qayta urinish» chiqadi */
  const [listFailed, setListFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [area, setArea] = useState<string>();
  const [formOpen, setFormOpen] = useState(false);
  const [choice, setChoice] = useState<LawyersView | null>(null);
  /** Server kabinetni bermadi (ro'yxatdan chiqarilgan): hisob yangilanguncha kabinet yashirin turadi */
  const [denied, setDenied] = useState(false);
  const [asked] = useState(() => opensCabinet(location.search));
  const [settled, setSettled] = useState(() => settledOnce || !asked);
  const firstAccount = useRef(account);
  const [chat, setChat] = useState<ChatRoute | null>(() => {
    const id = deepChatUsed ? null : chatLeadOf(location.search);
    return id ? { view: 'chat', id, back: 'list' } : null;
  });
  useEffect(() => {
    deepChatUsed = true;
  }, []);

  useEffect(() => {
    let alive = true;
    void loadDirectory().then((found) => {
      if (!alive) return;
      if (found) setList(found);
      else setListFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [attempt]);
  const retryList = () => {
    setListFailed(false);
    setAttempt((n) => n + 1);
  };

  // Kirish yakunlanib, advokat holati ma'lum bo'lgach (yoki vaqt tugagach) kutish to'xtaydi
  useEffect(() => {
    if (settled) return;
    const done = () => {
      settledOnce = true;
      setSettled(true);
    };
    if (account !== firstAccount.current && account?.lawyer !== undefined) return done();
    const id = setTimeout(done, SETTLE_MS);
    return () => clearTimeout(id);
  }, [account, settled]);
  // Hisob yangilangach (holat o'zgardi yoki boshqa hisob bilan kirildi) server javobiga yana ishoniladi
  useEffect(() => setDenied(false), [account?.lawyer, account?.session]);

  const approved = account?.lawyer === 'approved' && !denied;
  const view = viewOf(approved, choice);
  const waiting = !settled && !approved && (inTelegram(location.hash) || (!!account && account.lawyer === undefined));
  const pending = account?.lawyer === 'pending';
  const shown = (list ?? []).filter((l) => !area || l.area === area);
  const skeleton = (
    <div aria-busy className="grid gap-2.5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card h-[5.5rem] motion-safe:animate-pulse" />
      ))}
    </div>
  );
  const chip = (active: boolean) => `shrink-0 rounded-full px-3.5 text-[0.92rem] font-bold min-h-11 ${active ? 'on-deep bg-deep' : 'glass'}`;

  return (
    <div className="grid grid-cols-1 gap-3.5">
      {approved && <ViewSwitch view={view} onChange={setChoice} T={T} />}
      {account && <ChatEntry lang={lang} onOpen={() => setChat({ view: 'list' })} />}
      {chat && <ChatScreen route={chat} lang={lang} onRoute={setChat} />}

      {approved && view === 'cabinet' ? (
        <div id="lawyers-panel" role="tabpanel" aria-labelledby="lawyers-tab-cabinet">
          {/* Sessiya almashsa (boshqa hisob) kabinet noldan ochiladi: oldingi advokatning so'rovlari ekranda qolmaydi */}
          <Cabinet
            key={account.session}
            session={account.session}
            onDenied={() => {
              setDenied(true);
              void refreshAccount();
            }}
            onChat={(id) => setChat({ view: 'chat', id, back: 'close' })}
          />
        </div>
      ) : waiting ? (
        <CabinetSkeleton label={T.cab.loading} />
      ) : (
        <div id="lawyers-panel" role={approved ? 'tabpanel' : undefined} aria-labelledby={approved ? 'lawyers-tab-directory' : undefined} className="rise grid grid-cols-1 gap-3.5">
          {(asked || denied) && !approved && !pending && (
            <div className="card flex flex-wrap items-center gap-3 p-4" role="status">
              <span aria-hidden className="tint-sud tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
                <BriefcaseBusiness className="size-6" />
              </span>
              <p className="min-w-0 flex-1 basis-40 leading-snug">{T.cab.onlyListed}</p>
              {!account && (
                <button type="button" onClick={() => requestLogin(T.cab.loginReason)} className="on-deep inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-deep px-4 leading-tight font-bold">
                  <Send className="size-[1.1rem] shrink-0" aria-hidden /> {T.login}
                </button>
              )}
            </div>
          )}

          <NeedForm filter={area} open={formOpen} onOpen={setFormOpen} />

          <h2 className="mt-1 px-1 text-sm font-semibold tracking-wider text-muted uppercase">{t("Ro'yxatdagi advokatlar")}</h2>
          {/* Hududga bog'liq qism bitta o'ramda: hisobdagi hudud kelguncha (useRegionSettled) uning o'rnida kartochka andozalari turadi — keyin tugma
              va ro'yxat bir marta chiziladi, tepadagi hech narsa siljimaydi. O'ram sahifa bilan birga bir marta paydo bo'ladi (.rise): ichidagi
              almashinuv kirish animatsiyasini qayta o'ynamaydi. gap-3.5 — sahifa oralig'ining o'zi */}
          <div className="grid grid-cols-1 gap-3.5">
            {!regionReady ? (
              skeleton
            ) : (
              <>
                <RegionBar />
                {/* py: gorizontal suriladigan qator tepadan va pastdan qirqadi — klaviatura fokusi halqasi (6px) sig'ishi uchun joy; manfiy chet bilan sahifadagi oraliq avvalgidek */}
                <div role="group" aria-label={t("Ro'yxatdagi advokatlar")} className="-mx-4 -mt-1.5 -mb-0.5 flex gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none]">
                  <button type="button" aria-pressed={!area} onClick={() => setArea(undefined)} className={chip(!area)}>
                    {t('Hammasi')}
                  </button>
                  {Object.entries(LAW_AREAS).map(([k, v]) => (
                    <button key={k} type="button" aria-pressed={area === k} onClick={() => setArea(k)} className={chip(area === k)}>
                      {v[lang]}
                    </button>
                  ))}
                </div>

                {listFailed ? (
                  <div className="card grid place-items-center gap-2 px-5 py-8 text-center" role="alert">
                    <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-coral/10 text-coral">
                      <WifiOff className="size-8" />
                    </span>
                    <p className="text-xl leading-tight font-bold">{T.list.failedTitle}</p>
                    <p className="max-w-xs leading-snug text-muted">{T.list.failed}</p>
                    <button type="button" onClick={retryList} className="on-deep mt-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-deep px-5 leading-tight font-bold">
                      <RefreshCw className="size-5 shrink-0" aria-hidden /> {T.list.retry}
                    </button>
                  </div>
                ) : list === null ? (
                  skeleton
                ) : shown.length ? (
                  // Yo'nalish filtridan keyin hudud bo'yicha ajratiladi (hudud tanlanmagan bo'lsa — avvalgidek bitta ro'yxat)
                  <>
                    <LawyerList list={shown} region={region} filtered={!!area} lang={lang} mark={T.mark} onWrite={direct.start} busy={direct.busy} />
                    {direct.node}
                  </>
                ) : (
                  <div className="card grid place-items-center gap-2 px-5 py-8 text-center">
                    <span className="tint-sud tint-badge grid size-16 place-items-center rounded-2xl">
                      <Scale className="size-8" aria-hidden />
                    </span>
                    <p className="text-xl font-bold">{t("Ro'yxat to'ldirilmoqda")}</p>
                    <p className="max-w-xs leading-snug text-muted">{t("Bu yo'nalishda hozircha ro'yxatda advokat yo'q. So'rov qoldiring — advokat qabul qilsa, bot sizga xabar beradi.")}</p>
                    {!formOpen && (
                      // Forma shu yo'nalish bilan ochiladi va ko'rinadigan joyga suriladi
                      <button type="button" onClick={() => setFormOpen(true)} className="glass mt-2 inline-flex min-h-11 items-center gap-2 rounded-full px-5 leading-tight font-bold">
                        <Send className="size-[1.1rem] shrink-0" aria-hidden /> {T.need.open}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {pending ? (
            <div className="card flex items-start gap-3 p-4" role="status">
              <span aria-hidden className="tint-qarz tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
                <Hourglass className="size-6" />
              </span>
              <div className="min-w-0">
                <p className="leading-tight font-bold">{T.pending.title}</p>
                <p className="mt-1 text-[0.9rem] leading-snug text-muted">{T.pending.text}</p>
              </div>
            </div>
          ) : (
            account?.lawyer !== 'approved' && (
              <div className="card flex flex-wrap items-center gap-3 p-4">
                <span className="tint-mehnat tint-badge grid size-12 shrink-0 place-items-center rounded-2xl">
                  <UserPlus className="size-6" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="leading-tight font-bold">{t('Advokatmisiz?')}</p>
                  <p className="text-[0.92rem] leading-snug text-muted">{t("Ro'yxatga qo'shilish bepul. Botda telefon raqamingiz Adliya vazirligi reyestridagi raqam bilan solishtiriladi.")}</p>
                </div>
                <a href={`https://t.me/${BOT_USERNAME}?start=lawyer`} target="_blank" rel="noreferrer" className="glass inline-flex min-h-11 shrink-0 items-center rounded-full px-4 font-bold">
                  {t("Qo'shilish")}
                </a>
              </div>
            )
          )}

          <p className="text-center text-[0.92rem] leading-snug text-balance text-muted">
            {t("Belgili advokatlar Adliya vazirligining ochiq reyestri bo'yicha tekshirilgan: ismi va litsenziyasi faolligi. Davo advokatlar xizmati uchun kafolat bermaydi. Belgisi yo'q advokatdan kelishishdan oldin advokatlik guvohnomasini so'rang.")}
          </p>
        </div>
      )}
    </div>
  );
}

/** Tasdiqlangan advokat uchun sahifa tepasidagi ikki bo'lim: o'z kabineti va umumiy ro'yxat */
function ViewSwitch({ view, onChange, T }: { view: LawyersView; onChange(view: LawyersView): void; T: CabinetText }) {
  const items = [
    { id: 'cabinet', label: T.tabs.cabinet, icon: BriefcaseBusiness },
    { id: 'directory', label: T.tabs.directory, icon: UsersRound },
  ] as const;
  // Strelkalar bo'limni almashtiradi (ikki bo'lim: chap ham, o'ng ham ikkinchisiga o'tadi)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next: LawyersView = view === 'cabinet' ? 'directory' : 'cabinet';
    onChange(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`#lawyers-tab-${next}`)?.focus();
  };
  return (
    <div role="tablist" aria-label={T.tabs.label} onKeyDown={onKey} className="grid grid-cols-2 rounded-full bg-sand p-1">
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          id={`lawyers-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={view === id}
          aria-controls="lawyers-panel"
          tabIndex={view === id ? 0 : -1}
          onClick={() => onChange(id)}
          className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-full px-3 text-[0.95rem] leading-tight font-bold transition-colors ${view === id ? 'on-deep bg-deep shadow-sm' : ''}`}
        >
          <Icon className="size-[1.1rem] shrink-0" aria-hidden /> <span className="truncate">{label}</span>
        </button>
      ))}
    </div>
  );
}
