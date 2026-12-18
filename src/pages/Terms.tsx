// Foydalanish shartlari va maxfiylik: /shartlar. Matn mahsulot haqiqatda nima qilishiga mos yozilgan —
// limit yoki saqlash tartibi o'zgarsa, shu sahifa ham yangilanishi kerak.
import { ArrowLeft } from 'lucide-react';
import { BOT_USERNAME } from '../account';

const UPDATED = '19.12.2026';

const SECTIONS: { title: string; items: string[] }[] = [
  {
    title: '1. Davo nima',
    items: [
      "Davo — sun'iy intellektga asoslangan huquqiy yordamchi. U savolingizni tushunadi, hisob-kitob qiladi, ariza qoralamasini tayyorlaydi, hujjatni tahlil qiladi va qadam-baqadam yo'l ko'rsatadi.",
      "Davo bergan javoblar ma'lumot uchun. Bu yuridik maslahat emas va advokat yordamining o'rnini bosmaydi.",
      "Davo davlat organi emas va ular nomidan ish yuritmaydi. Rasmiy xizmatlarga (my.gov.uz, my.sud.uz va boshqalar) faqat havola beradi.",
    ],
  },
  {
    title: "2. Sun'iy intellekt xato qilishi mumkin",
    items: [
      "Javob, hisob yoki tahlil noto'g'ri yoki eskirgan bo'lishi mumkin. Qonunlar o'zgarib turadi.",
      "Muhim qadamdan oldin (hujjatni imzolash, sudga topshirish, pul to'lash) ko'rsatilgan manbani oching yoki advokat bilan tekshiring.",
      "Kalkulyator natijalari taxminiy. Yakuniy summani sud, ish beruvchi yoki vakolatli organ belgilaydi.",
      "Ariza qoralamasi siz kiritgan ma'lumot asosida tuziladi. Uning to'g'riligi uchun o'zingiz javobgarsiz: topshirishdan oldin o'qib chiqing.",
    ],
  },
  {
    title: '3. Sizdan nima kutiladi',
    items: [
      "Davodan qonuniy maqsadda foydalaning.",
      "Boshqa odamlarning shaxsiy ma'lumotlarini zaruratsiz kiritmang.",
      "Xizmatni buzishga, cheklovlarni aylanib o'tishga yoki avtomatik so'rovlar bilan yuklashga urinmang. Bunday holatda kirish cheklanishi mumkin.",
    ],
  },
  {
    title: '4. Bepul foydalanish va obuna',
    items: [
      "Bepul: aliment, davlat boji, qarz foizi va penya kalkulyatorlari, ariza shablonlari, yozma savollar, qo'llanmalar, 3 daqiqa jonli ovozli suhbat (Telegram orqali kirgach yana 5 daqiqa), hujjat tahlilining qisqa ko'rinishi. Botda kuniga 5 ta yozma va 3 ta ovozli savol.",
      "Davo PRO: 30 kun uchun 29 000 so'm. 30 daqiqa jonli ovozli suhbat, hujjat tahlilining to'liq ko'rinishi, ta'til kalkulyatori, botda kengaytirilgan kunlik limitlar. 3 ta do'stingiz taklif havolangiz orqali botni ishga tushirsa, bir marta 50% chegirma beriladi.",
      "Advokatlar ro'yxatiga qo'shilgan va tasdiqlangan advokatga 1 oylik Davo PRO bepul beriladi. Ro'yxatdagi advokatlar mustaqil: Davo ularning xizmati uchun javob bermaydi va ular nomidan kafolat bermaydi.",
      "To'lov Telegram botda ko'rsatilgan kartaga o'tkaziladi, chek botga yuboriladi. Obuna chek tekshirilgandan keyin yoqiladi.",
      "Obuna o'zi uzaymaydi va kartangizdan avtomatik pul yechilmaydi.",
      "To'lovni qaytarish bo'yicha botga yozing: har bir murojaat alohida ko'rib chiqiladi.",
      "Xizmat sifatini saqlash uchun kunlik cheklovlar bor. Narx va limitlar o'zgarishi mumkin; to'langan davr shartlari o'zgarmaydi.",
    ],
  },
  {
    title: "5. Qanday ma'lumot saqlanadi",
    items: [
      "Telegram orqali kirsangiz: Telegram ID, ism va username, tanlagan toifangiz (fuqaro, advokat, tadbirkor), obuna holati.",
      "Anonim statistika: tashriflar va qaysi vosita ochilgani. Bunda savol matni yozilmaydi.",
      "Saytdagi savollaringiz matni saqlanmaydi. Telegram botdagi suhbat javob berish uchun vaqtincha saqlanadi va bir sutkadan keyin o'chiriladi.",
      "Yuklangan hujjatlar va ovoz yozuvlari Davo serverida saqlanmaydi.",
      "To'lov cheki rasmi tekshirish uchun Davo adminlariga yuboriladi.",
    ],
  },
  {
    title: "6. Ma'lumot kimga uzatiladi",
    items: [
      "Javob tayyorlash uchun savolingiz, ovozingiz va yuklagan hujjatingiz sun'iy intellekt xizmatlariga yuboriladi: Google Gemini (matn, tahlil, jonli suhbat) va ElevenLabs (nutqni tanish va ovozli javob).",
      "Matnda uchragan pasport, JShShIR va karta raqamlari yuborishdan oldin yashiriladi. Ovoz va rasmda buni qilib bo'lmaydi: bunday ma'lumotni aytmang, hujjatdagi raqamlarning ustini yopib yuboring.",
      "Ma'lumotlaringiz reklama uchun sotilmaydi va uchinchi shaxslarga berilmaydi, qonunda ko'rsatilgan hollar bundan mustasno.",
    ],
  },
  {
    title: '7. Huquqlaringiz',
    items: [
      "Hisobingiz va unga bog'liq ma'lumotlarni o'chirishni so'rashingiz mumkin: botga yozing.",
      "Saytdan chiqish uchun Profil → «Hisobdan chiqish».",
    ],
  },
  {
    title: '8. Javobgarlik',
    items: [
      "Davo javoblariga tayanib qabul qilingan qarorlar uchun javobgarlik foydalanuvchida qoladi.",
      "Xizmat «boricha» taqdim etiladi: uzilishlar va xatolar bo'lishi mumkin.",
    ],
  },
];

export default function Terms() {
  return (
    <div className="grain tg-top min-h-dvh">
      <main className="mx-auto w-full max-w-2xl px-5 pt-4 pb-12">
        <a
          href="/"
          onClick={(e) => {
            // Ilovadan kelingan bo'lsa — orqaga: Telegram Mini App holati (to'liq ekran, kirish) saqlanadi
            if (history.length > 1 && document.referrer.startsWith(location.origin)) {
              e.preventDefault();
              history.back();
            }
          }}
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-leaf"
        >
          <ArrowLeft className="size-5" aria-hidden /> Davoga qaytish
        </a>
        <h1 className="mt-3 font-display text-[2rem] leading-tight font-bold tracking-tight">Foydalanish shartlari va maxfiylik</h1>
        <p className="mt-2 text-muted">Yangilangan: {UPDATED}. Davodan foydalanish orqali shu shartlarga rozilik bildirasiz.</p>

        {SECTIONS.map((s) => (
          <section key={s.title} className="mt-7">
            <h2 className="font-display text-xl font-bold tracking-tight">{s.title}</h2>
            <ul className="mt-2.5 grid gap-2">
              {s.items.map((x) => (
                <li key={x} className="flex gap-2.5 leading-relaxed">
                  <span className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-leaf" aria-hidden /> {x}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section className="card mt-8 p-5">
          <h2 className="font-display text-xl font-bold tracking-tight">Aloqa</h2>
          <p className="mt-1.5 leading-relaxed">
            Savol, shikoyat yoki ma'lumotni o'chirish so'rovi uchun:{' '}
            <a className="font-bold text-leaf underline underline-offset-4" href={`https://t.me/${BOT_USERNAME}`} target="_blank" rel="noreferrer">
              @{BOT_USERNAME}
            </a>
          </p>
        </section>
      </main>
    </div>
  );
}
