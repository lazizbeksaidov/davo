// Savolga javob: sayt (/api/agent) va Telegram bot bir xil mantiqdan foydalanadi.
import { fallbackAgent, SUBMIT_TO } from '../agent/fallback.js';
import { executeTool, type Action } from '../agent/tools.js';
import { chatLang, type Lang } from '../domain/lang.js';
import { runAgent, type ChatTurn } from './llm.js';
import { maskPII } from './pii.js';

export interface OpenTool {
  kind: string;
  id: string;
  values?: Record<string, unknown>;
}

const MAX_TURNS = 16;
const MAX_LEN = 2000;

/** Kiruvchi yozishmani tozalaydi: faqat matnli navbatlar, oxirgi 16 tasi, shaxsiy identifikatorlar yashirilgan */
export function cleanTurns(raw: unknown): ChatTurn[] {
  return (Array.isArray(raw) ? (raw as ChatTurn[]) : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: maskPII(m.text.slice(0, MAX_LEN)) }));
}

const PRO_ONLY: Record<Lang, string> = {
  uz: "Ta'til kalkulyatori Davo PRO tarifida ochiladi. Obunani Telegram botda yoqishingiz mumkin.",
  ru: 'Калькулятор отпускных доступен в тарифе Davo PRO. Подписку можно оформить в Telegram-боте.',
  en: 'The vacation calculator is part of Davo PRO. You can subscribe in the Telegram bot.',
};

/** PRO bo'lmagan foydalanuvchiga pullik vosita natijasi berilmaydi: javob almashtiriladi, ekranda qulflangan oyna ochiladi */
function gate<T extends { reply: string; actions: Action[] }>(out: T, lang: Lang, pro: boolean): T {
  if (pro || !out.actions.some((a) => a.type === 'open_calculator' && a.id === 'tatil')) return out;
  return { ...out, reply: PRO_ONLY[lang], actions: out.actions.map((a) => (a.type === 'open_calculator' && a.id === 'tatil' ? { ...a, values: {} } : a)) };
}

export async function answer(messages: ChatTurn[], ws?: OpenTool, preferred?: Lang, pro = false): Promise<{ reply: string; actions: Action[]; source: 'llm' | 'fallback'; lang: Lang }> {
  const lang = chatLang(messages.filter((m) => m.role === 'user').map((m) => m.text), preferred);
  const context = ws?.id
    ? `\n\nHozir ekranda ochiq: ${ws.kind} "${ws.id}", maydonlar: ${maskPII(JSON.stringify(ws.values || {})).slice(0, 1500)}. Yangi ma'lumot kelsa, shu vositani yangi qiymatlar bilan qayta chaqir.`
    : '';
  const last = messages[messages.length - 1].text;
  try {
    const out = await runAgent(messages, context, ws?.id ? { id: ws.id, values: ws.values } : undefined, lang);
    // Model "qayerga topshiraman" savoliga javob berib, xizmat oynasini ochmagan bo'lsa — kod ochadi
    if (ws?.kind === 'document' && /qayer|topshir/.test(last.toLowerCase()) && !out.actions.some((a) => a.type === 'open_service')) {
      const r = executeTool('open_service', { id: SUBMIT_TO[ws.id] ?? 'e_sud' });
      if (r.action) out.actions.push(r.action);
    }
    if (!out.reply && !out.actions.length) throw new Error('empty');
    return { ...gate(out, lang, pro), source: 'llm', lang };
  } catch (e) {
    console.error('agent llm failed:', String(e).slice(0, 300));
    const userText = messages.filter((m) => m.role === 'user').map((m) => m.text).join('. ');
    return { ...gate(fallbackAgent(userText, last, ws), lang, pro), source: 'fallback', lang };
  }
}
