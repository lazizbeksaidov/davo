// Fuqaro va advokat o'rtasidagi Davo ichidagi yozishma (Mini App): server (api/lawyers.ts) va ilova bir xil turlardan foydalanadi.
// Yozishma advokat so'rovni qabul qilgandan keyin ochiladi. Xabarlar so'rov ichida saqlanadi: leads/{id}/messages/{xabar}.

/** Kim yozgan: so'rov egasi (fuqaro) yoki uni qabul qilgan advokat */
export type ChatRole = 'client' | 'lawyer';

/** Bitta xabar matnining eng katta uzunligi (belgi). Server kesadi, ilova ham shundan uzun yozdirmaydi */
export const CHAT_TEXT_MAX = 1500;
/** Ochiq yozishma shuncha millisoniyada bir yangilanadi (sahifa ko'rinib turganda) */
export const CHAT_POLL_MS = 4000;
/** AI xulosasining eng katta uzunligi (belgi) */
export const SUMMARY_MAX = 900;
/** Xulosa uchun ilova yuboradigan suhbat: eng ko'pi shuncha navbat, har biri shuncha belgigacha */
export const SUMMARY_TURNS_MAX = 12;
export const SUMMARY_TURN_CHARS = 1000;

export interface ChatMessage {
  id: string;
  from: ChatRole;
  text: string;
  /** Yozilgan vaqt (ms) */
  at: number;
}

/** Yozishmalar ro'yxatidagi bitta suhbat — o'qiyotgan odam nuqtai nazaridan */
export interface ChatThread {
  /** So'rov ID'si (leads/{id}) */
  id: string;
  /** Men kimman shu suhbatda */
  role: ChatRole;
  /** open — hali hech bir advokat qabul qilmagan (yozish mumkin emas); taken — qabul qilingan, yozishma ochiq */
  status: 'open' | 'taken';
  area: string | null;
  region: string | null;
  /** Fuqaroning o'z so'zi bilan yozgan muammo matni (shaxsiy raqamlar yashirilgan) */
  text: string;
  /** Davo suhbatidan tayyorlangan qisqa AI xulosasi; bo'lmasa null */
  summary: string | null;
  createdAt: number;
  takenAt: number | null;
  /** Suhbatdosh: fuqaro uchun — advokat (qabul qilingan bo'lsa), advokat uchun — mijoz. Qabul qilinmagan bo'lsa null */
  peer: { name: string; username: string | null; verified: boolean } | null;
  lastMsgAt: number | null;
  lastFrom: ChatRole | null;
}

/** Xulosa uchun ilovadan keladigan suhbat navbati */
export interface SummaryTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Botdagi tugma Mini App'ni shu yozishma ochiq holda ochadi: /app?open=chat&lead=<id> */
export const chatQuery = (leadId: string) => `open=chat&lead=${encodeURIComponent(leadId)}`;
