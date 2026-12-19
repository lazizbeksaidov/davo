// Agent bilan suhbat: matn → /api/agent → ekranda vositalarni ochish va maydonlarni ko'z oldida to'ldirish → ovozli javob.
import { useCallback, useEffect, useRef } from 'react';
import { useStore, type Workspace, type WorkspaceKind } from '../store';
import { CALCULATORS } from '../domain/calculators';
import { DOCUMENTS } from '../domain/documents';
import { executeTool, type Action } from './tools';
import { loadGuide } from './guide';
import { chatLang, type Lang } from '../domain/lang';
import { getLang } from '../lang';
import { t } from '../i18n';
import { getAccount } from '../account';
import { LiveSession, LiveStartError } from '../voice/live';
import { api, track } from '../analytics';
import { speak, startRecording, stopSpeaking, transcribe, type Recording } from '../voice/voice';
import { MINIAPP_DEACTIVATED } from '../miniapp';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const KIND: Record<Action['type'], WorkspaceKind> = {
  open_calculator: 'calculator',
  draft_document: 'document',
  open_service: 'service',
  connect_lawyer: 'lawyer',
  show_guide: 'guide',
  check_document: 'analysis',
};

/** Ta'til kalkulyatori faqat PRO (yoki admin) uchun */
export const TATIL_LOCK_SAY = "Ta'til kalkulyatori Davo PRO tarifida ochiladi. Obunani Telegram botda yoqishingiz mumkin.";
const canUse = (name: string, args: Record<string, unknown>) => !(name === 'open_calculator' && args.id === 'tatil') || !!getAccount()?.pro || !!getAccount()?.admin;

/**
 * Statistikaga: qaysi vosita ochildi. Agent bitta hisobni to'ldirayotganda vositani har qiymat uchun qayta chaqiradi —
 * ketma-ket bir xil chaqiruvlar bitta ochilish deb sanaladi.
 */
let lastOpened = '';
const trackAction = (a: Action) => {
  if (a.type === 'connect_lawyer') return track('lawyer_request', a.area);
  if (a.type === 'open_service') return track('service_open', a.id);
  const id = a.type === 'show_guide' ? 'guide' : a.type === 'check_document' ? 'analysis' : a.id;
  const key = `${a.type}:${a.type === 'show_guide' ? a.question : id}`;
  if (key === lastOpened) return;
  lastOpened = key;
  track('tool_open', id);
};

/** Jonli suhbat boshlanganda ochiq vosita haqida modelga beriladigan qisqa ma'lumot */
function openToolContext(ws: Workspace | undefined): string | undefined {
  if (!ws || (ws.kind !== 'calculator' && ws.kind !== 'document')) return undefined;
  const tool = ws.kind === 'calculator' ? CALCULATORS[ws.id] : DOCUMENTS[ws.id];
  if (!tool) return undefined;
  const shown = tool.fields.filter((f) => !('showIf' in f) || !f.showIf || f.showIf(ws.values));
  const filled = shown.filter((f) => ws.values[f.key] !== undefined && ws.values[f.key] !== '').map((f) => `${f.key}=${ws.values[f.key]}`);
  const missing = shown.filter((f) => !f.optional && (ws.values[f.key] === undefined || ws.values[f.key] === '')).map((f) => f.label);
  const fn = ws.kind === 'calculator' ? 'open_calculator' : 'draft_document';
  return `(Ekranda ochiq: "${tool.title}" — ${fn} id=${ws.id}. To'ldirilgan: ${filled.join(', ') || "yo'q"}. Yetishmayapti: ${missing.join('; ') || "hech narsa"}. Salomlashmasdan, yetishmayotgan birinchi ma'lumotni so'ra; har javobni shu vositaga ${fn} bilan yoz.)`;
}

export function useAgent() {
  const [state, dispatch] = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const recRef = useRef<Recording | null>(null);
  const voiceModeRef = useRef(false);

  const applyAction = useCallback(
    async (a: Action, alive: () => boolean = () => true) => {
      const kind = KIND[a.type];
      if (a.type === 'open_calculator' || a.type === 'draft_document') {
        const cur = stateRef.current.workspace;
        const sameTool = cur && cur.kind === kind && cur.id === a.id;
        dispatch({ t: 'open', ws: { kind, id: a.id, values: sameTool ? {} : {} } });
        await wait(sameTool ? 50 : 450);
        for (const [key, value] of Object.entries(a.values || {})) {
          // To'ldirish paytida odam "Yangi savol" bosgan bo'lsa, qolgan qiymatlar endi ochilgan boshqa oynaga yozilmaydi
          if (!alive()) return;
          if (String(stateRef.current.workspace?.values[key] ?? '') === String(value)) continue;
          dispatch({ t: 'set', key, value, byAgent: true });
          await wait(380);
        }
      } else if (a.type === 'open_service') {
        dispatch({ t: 'open', ws: { kind, id: a.id, values: {} } });
      } else if (a.type === 'check_document') {
        dispatch({ t: 'open', ws: { kind, id: 'analysis', values: {} } });
      } else if (a.type === 'show_guide') {
        // Qo'llanma tili: savol qaysi tilda bo'lsa, o'sha tilda (aniqlanmasa — ilova tili)
        const lang: Lang = chatLang([a.question], getLang());
        dispatch({ t: 'open', ws: { kind, id: 'guide', values: {}, guide: { title: a.title, question: a.question, lang, status: 'loading' } } });
        void loadGuide(dispatch, a.question, lang); // javobni kutmaymiz: agent gapirishda davom etadi
      } else {
        dispatch({ t: 'open', ws: { kind, id: a.area, values: {}, summary: a.summary } });
      }
    },
    [dispatch],
  );

  const liveRef = useRef<LiveSession | null>(null);
  // Jonli rejim ochilmasa, shu vaqtgacha sfera "bosib gapirish" bo'lib ishlaydi (odam javobsiz qolmaydi), keyin yana jonli suhbatga urinadi:
  // bitta vaqtinchalik uzilish sahifa qayta yuklanguncha jonli suhbatni o'chirib qo'ymasin
  const liveOffUntil = useRef(0);
  // Ekrandagi ovoz holati oxirgi boshlangan ishniki (javob yoki yozuv): eskisi tugaganda uni "idle"ga qaytarib yubormaydi
  const turnRef = useRef(0);

  const send = useCallback(
    async (text: string, opts: { voice?: boolean } = {}) => {
      const clean = text.trim();
      if (!clean) return;
      if (liveRef.current) {
        // Jonli suhbat davomida yozilgan matn ham shu suhbatga boradi
        dispatch({ t: 'live_done' });
        dispatch({ t: 'msg', role: 'user', text: clean });
        track('message_text');
        liveRef.current.sendText(clean);
        return;
      }
      stopSpeaking();
      const turn = ++turnRef.current;
      voiceModeRef.current = !!opts.voice;
      dispatch({ t: 'msg', role: 'user', text: clean });
      track(opts.voice ? 'message_voice' : 'message_text');
      dispatch({ t: 'status', status: 'thinking' });
      const s = stateRef.current;
      const messages = [...s.messages, { role: 'user', text: clean }].map(({ role, text }) => ({ role, text }));
      const ws = s.workspace && (s.workspace.kind === 'calculator' || s.workspace.kind === 'document') ? { kind: s.workspace.kind, id: s.workspace.id, values: s.workspace.values } : undefined;
      // Javob kelguncha odam "Yangi savol" bosgan, bosh sahifaga qaytgan yoki yangi savol yozgan bo'lsa, bu javob endi eskirgan:
      // ekranga tushmaydi (aks holda bosh sahifada savolsiz javob va ochilgan vosita paydo bo'lardi)
      const alive = () => turnRef.current === turn;
      try {
        const res = await api('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, workspace: ws, lang: getLang() }) });
        if (!alive()) return;
        if (res.status === 429) {
          dispatch({ t: 'error', error: t("Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring.") });
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const out: { reply: string; actions: Action[]; lang?: Lang } = await res.json();
        if (!alive()) return;
        for (const a of out.actions || []) {
          if (!alive()) return;
          trackAction(a);
          await applyAction(a, alive);
        }
        if (!alive()) return;
        const reply = out.reply || t('Tayyor. Ekranga qarang.');
        dispatch({ t: 'msg', role: 'assistant', text: reply });
        if (opts.voice) {
          dispatch({ t: 'status', status: 'speaking' });
          await speak(reply, out.lang ?? getLang()).catch(() => {});
        }
        // Javob o'qilayotganda sfera bosilib yangi yozuv boshlangan bo'lsa, holat o'shaniki: mikrofon yoniq turib ekran "idle" bo'lib qolmasin
        if (alive()) dispatch({ t: 'status', status: 'idle' });
      } catch {
        if (alive()) dispatch({ t: 'error', error: t("Aloqa uzildi. Qaytadan urinib ko'ring.") });
      }
    },
    [applyAction, dispatch],
  );

  const toggleMic = useCallback(async () => {
    const st = stateRef.current.status;
    if (st === 'listening') return recRef.current?.stop();
    if (st === 'speaking') stopSpeaking();
    if (st === 'thinking' || st === 'transcribing') return;
    try {
      const turn = ++turnRef.current; // holat endi shu yozuvniki (to'xtatilgan javob kech tugasa ham uni o'zgartirmaydi)
      dispatch({ t: 'status', status: 'listening' });
      recRef.current = await startRecording({
        // Ovoz darajasi to'g'ridan-to'g'ri CSS o'zgaruvchisiga yoziladi: React har kadrda qayta chizmaydi
        onLevel: (level) => document.documentElement.style.setProperty('--mic', level.toFixed(3)),
        // Ovoz eshitilmay yozuv o'zi to'xtadi: ekran "Tinglayapman"da qotib qolmaydi, sfera yana bosiladigan bo'ladi
        onEmpty: () => dispatch({ t: 'error', error: t("Ovozingiz eshitilmadi. Yana bir bor gapiring.") }),
        onDone: async (blob) => {
          dispatch({ t: 'status', status: 'transcribing' });
          try {
            const text = await transcribe(blob, getLang());
            // Matnga aylantirilguncha "Yangi savol" bosilgan bo'lsa, yozuv bosh sahifaga savol bo'lib tushmaydi
            if (turnRef.current !== turn) return;
            if (!text) return dispatch({ t: 'error', error: t("Ovozingiz eshitilmadi. Yana bir bor gapiring.") });
            await send(text, { voice: true });
          } catch (e) {
            if (turnRef.current !== turn) return;
            const why = (e as Error).message;
            dispatch({
              t: 'error',
              // Kunlik yoki «kirmaganlar» chegarasi: server o'zi foydalanuvchi tilida aytgan matn («ertaga yana ishlaydi», «Telegram orqali kiring»)
              error: why.startsWith('limit:')
                ? why.slice(6)
                : why === 'short'
                  ? t("Juda qisqa yozildi. Sferani bosing, gapiring va gapirib bo'lgach biroz jim turing.")
                  : why === 'rate'
                    ? t("Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring.")
                    : t("Ovozni tanib bo'lmadi. Yana bir bor gapirib ko'ring yoki yozib yuboring."),
            });
          }
        },
      });
    } catch {
      dispatch({ t: 'error', error: t('Mikrofonga ruxsat bering yoki yozib yuboring.') });
    }
  }, [dispatch, send]);

  const stopVoice = useCallback(() => {
    // Kutilayotgan javob va yozuv eskiradi: "Yangi savol"dan keyin kelsa, ekranga tushmaydi
    turnRef.current++;
    liveRef.current?.stop('user');
    recRef.current?.cancel();
    stopSpeaking();
  }, []);

  /** Sfera bosildi: jonli suhbatni boshlaydi yoki tugatadi */
  const toggleVoice = useCallback(async () => {
    // Suhbat ketayotgan yoki hali ulanayotgan bo'lsa, bosish uni to'xtatadi (ulanish toza bekor qilinadi)
    if (liveRef.current) return liveRef.current.stop('user');
    const st = stateRef.current.status;
    if (st !== 'idle' || Date.now() < liveOffUntil.current) return toggleMic();
    stopSpeaking();
    const live = new LiveSession({
      onStatus: (status) => dispatch({ t: 'status', status }),
      onUserText: (text) => dispatch({ t: 'live_text', role: 'user', text }),
      onModelText: (text) => dispatch({ t: 'live_text', role: 'assistant', text }),
      onTurnDone: () => dispatch({ t: 'live_done' }),
      onToolCall: (name, args) => {
        const cur = stateRef.current.workspace;
        // Jonli suhbatda vosita brauzerda bajariladi: PRO bo'lmasa ta'til hisobi berilmaydi, ekranda qulflangan oyna ochiladi
        if (!canUse(name, args)) {
          void applyAction({ type: 'open_calculator', id: 'tatil', values: {} });
          return { error: 'Bu vosita faqat Davo PRO tarifida. Foydalanuvchiga obuna kerakligini qisqa ayt, hisoblama.' };
        }
        const r = executeTool(name, args, { openId: cur?.id, prev: cur?.values, lang: getLang() });
        if (r.action) {
          trackAction(r.action);
          void applyAction(r.action); // ekran animatsiyasi model gapirishini kutdirmaydi
        }
        return r.result;
      },
      onTick: (left) => dispatch({ t: 'live', left }),
      onEnd: (reason) => {
        if (liveRef.current === live) liveRef.current = null;
        dispatch({ t: 'live_done' });
        dispatch({ t: 'live', left: null });
        dispatch({ t: 'status', status: 'idle' });
        if (reason === 'limit') dispatch({ t: 'paywall', tier: getAccount()?.pro ? 'pro' : getAccount() ? 'user' : 'guest' });
        if (reason === 'pause') dispatch({ t: 'error', error: t("Bitta suhbat vaqti tugadi. Davom etish uchun sferani qayta bosing.") });
        if (reason === 'error') dispatch({ t: 'error', error: t("Jonli aloqa uzildi. Sferani qayta bosing yoki yozib yuboring.") });
      },
    });
    liveRef.current = live;
    try {
      const history = stateRef.current.messages.map(({ role, text }) => ({ role, text }));
      // Qulflangan vosita ochiq bo'lsa, model uning maydonlarini so'rab o'tirmaydi (bepul daqiqalar bekorga ketmasin)
      const ws = stateRef.current.workspace;
      const context = ws?.kind === 'calculator' && !canUse('open_calculator', { id: ws.id }) ? undefined : openToolContext(ws);
      await live.start({ history, lang: getLang(), context, micStream: import.meta.env.DEV ? (window as unknown as { __davoTestMic?: MediaStream }).__davoTestMic : undefined });
      track('message_voice', 'live');
      // Ulanish paytida sahifa yashirilgan (odam boshqa ilovaga o'tib ketgan) bo'lsa, suhbat orqa fonda qolmaydi.
      // Biroz kutiladi: mikrofon ruxsati oynasi endigina yopilgan bo'lishi mumkin.
      if (document.visibilityState === 'hidden') setTimeout(() => document.visibilityState === 'hidden' && live.stop('user'), 1500);
    } catch (e) {
      const code = e instanceof LiveStartError ? e.code : 'unavailable';
      // Ulanish tugamasidan to'xtatildi (sfera qayta bosildi): ekranni onEnd tozalab bo'lgan — bu xato emas,
      // jonli rejim "ishlamayapti" deb belgilanmaydi va shu orada boshlangan yangi suhbatga tegilmaydi
      if (code === 'cancelled') return;
      if (liveRef.current === live) liveRef.current = null;
      dispatch({ t: 'live', left: null });
      dispatch({ t: 'status', status: 'idle' });
      if (code === 'limit') dispatch({ t: 'paywall', tier: (e as LiveStartError).tier ?? 'guest' });
      else if (code === 'busy') {
        // Bugungi umumiy jonli vaqt tugagan: keyingi bosishda sfera oddiy ovozli rejimda ishlaydi (yozib, matnga aylantirib javob beradi),
        // har bosishda yana shu oyna chiqavermaydi
        liveOffUntil.current = Infinity;
        dispatch({ t: 'paywall', tier: 'busy' });
      }
      else if (code === 'mic') dispatch({ t: 'error', error: t('Mikrofonga ruxsat bering yoki yozib yuboring.') });
      else {
        // Texnik uzilish — bir daqiqa, juda tez-tez boshlangan — ikki daqiqa, bugungi boshlashlar tugagan — sahifa ochiq turguncha
        liveOffUntil.current = code === 'daily' ? Infinity : Date.now() + (code === 'rate' ? 120_000 : 60_000);
        const why =
          code === 'daily'
            ? t('Bugungi jonli suhbatlar tugadi — ertaga yana ochiladi. Sferani yana bosing — oddiy ovozli rejimda ishlaydi.')
            : code === 'rate'
              ? t('Jonli suhbat juda tez-tez boshlandi. Sferani yana bosing — hozircha oddiy ovozli rejimda ishlaydi.')
              : t("Jonli suhbat hozir ulanmadi. Sferani yana bosing — oddiy ovozli rejimda ishlaydi.");
        dispatch({ t: 'error', error: why });
      }
    }
  }, [applyAction, dispatch, toggleMic]);

  // Sahifa yopilsa yoki yashirilsa (boshqa ilova, ekran qulfi, Mini App yopilishi) suhbat tugaydi:
  // "end" sahifa hali tirikligida ketadi — ishlatilmagan vaqt qaytadi va pullik suhbat orqa fonda davom etmaydi
  useEffect(() => {
    const bye = () => liveRef.current?.stop('user');
    // Hali ulanayotgan suhbat yashirilganda to'xtatilmaydi: tizimning mikrofon ruxsati oynasi sahifani vaqtincha yashirishi mumkin
    const onHide = () => {
      if (document.visibilityState === 'hidden' && liveRef.current?.running) bye();
    };
    window.addEventListener('pagehide', bye);
    document.addEventListener('visibilitychange', onHide);
    // Telegram Mini App yig'ilsa yoki boshqa chatga o'tilsa sahifa ko'rinadigan bo'lib qolishi mumkin: Telegram'ning o'z hodisasi.
    // Uni miniapp.ts ulaydi (Telegram skripti shu effektdan keyin yuklanadi) va window'ga uzatadi
    const onDeactivated = () => {
      if (liveRef.current?.running) bye();
    };
    window.addEventListener(MINIAPP_DEACTIVATED, onDeactivated);
    return () => {
      window.removeEventListener('pagehide', bye);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener(MINIAPP_DEACTIVATED, onDeactivated);
    };
  }, []);

  return { state, dispatch, send, toggleVoice, stopVoice };
}
