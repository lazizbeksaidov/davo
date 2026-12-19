// Xato to'sig'i: biror ekran chizilayotganda yiqilsa yoki sahifaning alohida bo'lagi (admin, shartlar) yuklanmasa,
// oq ekran qolmaydi — qisqa xabar va «Qayta yuklash» tugmasi chiqadi. Telegram ichida brauzerning yangilash tugmasi yo'q.
// Xatoning o'zi konsolda qoladi (React yozadi); serverga yuborilmaydi — matnida odam yozgan ma'lumot bo'lishi mumkin.
import { Component, type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import type { Lang } from '../domain/lang';
import { getLang } from '../lang';

const TEXT: Record<Lang, { title: string; hint: string; reload: string }> = {
  uz: { title: 'Nimadir xato ketdi', hint: "Sahifani ko'rsatib bo'lmadi. Internetni tekshirib, qayta yuklang.", reload: 'Qayta yuklash' },
  ru: { title: 'Что-то пошло не так', hint: 'Не удалось показать страницу. Проверьте интернет и перезагрузите её.', reload: 'Перезагрузить' },
  en: { title: 'Something went wrong', hint: 'The page could not be shown. Check your connection and reload it.', reload: 'Reload' },
};

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const T = TEXT[getLang()];
    return (
      <div role="alert" className="tg-top grid min-h-dvh place-items-center px-5 py-10 text-center">
        <div className="grid w-full max-w-sm justify-items-center gap-3">
          <h1 className="font-display text-2xl leading-tight font-bold">{T.title}</h1>
          <p className="text-lg leading-snug text-muted">{T.hint}</p>
          {/* Yuklanmagan bo'lak qayta so'ralmaydi (React rad javobini eslab qoladi) — faqat sahifani to'liq qayta yuklash yordam beradi */}
          <button type="button" onClick={() => location.reload()} className="on-deep mt-3 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-deep px-5 text-lg font-bold">
            <RotateCw className="h-5 w-5 shrink-0" aria-hidden /> {T.reload}
          </button>
        </div>
      </div>
    );
  }
}
