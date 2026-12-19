// Savolga javob: sayt (/api/agent) va Telegram bot bir xil mantiqdan foydalanadi.
import { fallbackAgent, SUBMIT_TO } from '../agent/fallback.js';
import { executeTool, PRO_ONLY, type Action } from '../agent/tools.js';
import { chatLang, type Lang } from '../domain/lang.js';
import { runAgent, type ChatTurn } from './llm.js';
import { maskPII } from './pii.js';

export interface OpenTool {
  kind: string;
  id: string;
  values?: Record<string, unknown>;
}

const MAX_TURNS = 16;
// "Qayerga topshiraman?" savoli (uch tilda). So'zning o'zi emas, savol shakli qidiriladi: "The shop where I bought..." kabi gaplar bunga kirmaydi.
const ASKS_WHERE = /qa(?:y)?erga|topshir(?:a|sa|ish|il)|(^|[^а-яё])куда\s+(?:[а-яё]+\s+){0,2}(подать|подавать|обращаться|обратиться|нести|отправить|отправлять|сдать|сдавать|идти)|\bwhere (do|can|should|must) (i|we) (?:need to |have to )?(submit|file|send|take|bring|go|apply|hand|lodge)|\bwhere to (submit|file|send|go|apply)|\bhow (do|can|should) (i|we) (submit|file|send)/;
const MAX_LEN = 2000;

/** Kiruvchi yozishmani tozalaydi: faqat matnli navbatlar, oxirgi 16 tasi, shaxsiy identifikatorlar yashirilgan */
export function cleanTurns(raw: unknown): ChatTurn[] {
  return (Array.isArray(raw) ? (raw as ChatTurn[]) : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: maskPII(m.text.slice(0, MAX_LEN)) }));
}

/** Pullik vosita PRO bo'lmagan foydalanuvchiga ochilganmi (bot va sayt qulf tugmasini ko'rsatishi uchun) */
export const lockedFor = (actions: Action[], pro: boolean) => !pro && actions.some((a) => a.type === 'open_calculator' && a.id === 'tatil');

/**
 * Ikkinchi himoya qatlami: vosita o'zi hisoblamaydi (executeTool, pro: false), bu yerda esa javob matni ham almashtiriladi —
 * model yoki zaxira yo'l qulflangan vosita haqida boshqa gap aytgan bo'lsa ham foydalanuvchi faqat obuna haqidagi gapni ko'radi.
 */
function gate<T extends { reply: string; actions: Action[] }>(out: T, lang: Lang, pro: boolean): T {
  if (!lockedFor(out.actions, pro)) return out;
  return { ...out, reply: PRO_ONLY[lang], actions: out.actions.map((a) => (a.type === 'open_calculator' && a.id === 'tatil' ? { ...a, values: {} } : a)) };
}

export async function answer(messages: ChatTurn[], ws?: OpenTool, preferred?: Lang, pro = false): Promise<{ reply: string; actions: Action[]; source: 'llm' | 'fallback'; lang: Lang }> {
  const lang = chatLang(messages.filter((m) => m.role === 'user').map((m) => m.text), preferred);
  // Qulflangan vosita "ochiq vosita" sifatida modelga aytilmaydi: aks holda model uni har xabarda qayta chaqiraverardi
  if (!pro && ws?.kind === 'calculator' && ws.id === 'tatil') ws = undefined;
  const context = ws?.id
    ? `\n\nHozir ekranda ochiq: ${ws.kind} "${ws.id}", maydonlar: ${maskPII(JSON.stringify(ws.values || {})).slice(0, 1500)}. Yangi ma'lumot kelsa, shu vositani yangi qiymatlar bilan qayta chaqir.`
    : '';
  const last = messages[messages.length - 1].text;
  try {
    const out = await runAgent(messages, context, ws?.id ? { id: ws.id, values: ws.values } : undefined, lang, pro);
    // Model "qayerga topshiraman" savoliga faqat matn bilan javob bergan bo'lsa — xizmat oynasini kod ochadi.
    // Model shu navbatda o'zi biror vosita chaqirgan bo'lsa (masalan, arizani to'ldirishda davom etsa), ustiga oyna ochilmaydi.
    if (ws?.kind === 'document' && ASKS_WHERE.test(last.toLowerCase()) && !out.actions.length) {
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
