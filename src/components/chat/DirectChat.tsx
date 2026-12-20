// Ro'yxatdagi advokatga «Yozish»: Telegram shaxsiy chatiga chiqmaydi — Davo ichidagi yozishma ochiladi (/api/lawyers, action: 'direct').
// Kirilmagan bo'lsa avval Telegram orqali kirish so'raladi. Davo bilan suhbat bo'lsa, undan advokat uchun qisqa AI xulosa tayyorlanadi.
import { useState } from 'react';
import { requestLogin, useAccount } from '../../account';
import type { Lang } from '../../domain/lang';
import { useStore } from '../../store';
import { summaryTurns } from '../cabinet/logic';
import { startDirect, type DirectOutcome } from './api';
import { ChatScreen, type ChatRoute } from './ChatScreen';

const FAIL: Record<Lang, Record<Exclude<DirectOutcome['kind'], 'ok' | 'session'>, string>> = {
  uz: {
    lawyer: "Bu advokat hozir ro'yxatda yo'q. Boshqasini tanlang yoki so'rov qoldiring.",
    self: "O'zingizga yozib bo'lmaydi.",
    busy: 'Juda tez-tez bosildi. Bir daqiqadan keyin qayta urinib ko‘ring.',
    network: "Yozishmani ochib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.",
  },
  ru: {
    lawyer: 'Этого адвоката сейчас нет в списке. Выберите другого или оставьте запрос.',
    self: 'Нельзя написать самому себе.',
    busy: 'Слишком часто. Попробуйте через минуту.',
    network: 'Не удалось открыть переписку. Проверьте интернет и попробуйте ещё раз.',
  },
  en: {
    lawyer: 'This lawyer is not in the list right now. Choose another one or leave a request.',
    self: 'You cannot message yourself.',
    busy: 'Too many taps. Please try again in a minute.',
    network: 'Could not open the chat. Check your connection and try again.',
  },
};
const LOGIN: Record<Lang, string> = {
  uz: 'Advokatga Davo ichida yozish uchun Telegram orqali kiring',
  ru: 'Войдите через Telegram, чтобы написать адвокату в Davo',
  en: 'Sign in with Telegram to message the lawyer inside Davo',
};

/** `start(username)` — yozishmani ochadi; `busy` — hozir ochilayotgan advokat; `node` — sahifaga qo'yiladigan chat qatlami va xato xabari */
export function useDirectChat(lang: Lang) {
  const account = useAccount();
  const [{ messages }] = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [route, setRoute] = useState<ChatRoute | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (username: string) => {
    if (busy) return;
    setError(null);
    if (!account?.session) return requestLogin(LOGIN[lang]);
    setBusy(username);
    const out = await startDirect(account.session, username, lang, summaryTurns(messages));
    setBusy(null);
    if (out.kind === 'ok') return setRoute({ view: 'chat', id: out.id, back: 'close' });
    if (out.kind === 'session') return requestLogin(LOGIN[lang]);
    setError(FAIL[lang][out.kind]);
  };

  const node = (
    <>
      {error && (
        <p role="alert" className="card mt-2 border-l-4 border-l-gold p-3 text-[0.92rem] leading-snug">
          {error}
        </p>
      )}
      {route && <ChatScreen route={route} lang={lang} onRoute={setRoute} />}
    </>
  );
  return { start: (username: string) => void start(username), busy, node };
}
