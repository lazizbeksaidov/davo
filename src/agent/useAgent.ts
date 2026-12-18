// Agent bilan suhbat: matn → /api/agent → ekranda vositalarni ochish va maydonlarni ko'z oldida to'ldirish → ovozli javob.
import { useCallback, useRef } from 'react';
import { useStore, type WorkspaceKind } from '../store';
import type { Action } from './tools';
import { track } from '../analytics';
import { speak, startRecording, stopSpeaking, transcribe, type Recording } from '../voice/voice';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const KIND: Record<Action['type'], WorkspaceKind> = {
  open_calculator: 'calculator',
  draft_document: 'document',
  open_service: 'service',
  connect_lawyer: 'lawyer',
};

export function useAgent() {
  const [state, dispatch] = useStore();
  const stateRef = useRef(state);
  stateRef.current = state;
  const recRef = useRef<Recording | null>(null);
  const voiceModeRef = useRef(false);

  const applyAction = useCallback(
    async (a: Action) => {
      const kind = KIND[a.type];
      if (a.type === 'open_calculator' || a.type === 'draft_document') {
        const cur = stateRef.current.workspace;
        const sameTool = cur && cur.kind === kind && cur.id === a.id;
        dispatch({ t: 'open', ws: { kind, id: a.id, values: sameTool ? {} : {} } });
        await wait(sameTool ? 50 : 450);
        for (const [key, value] of Object.entries(a.values || {})) {
          if (String(stateRef.current.workspace?.values[key] ?? '') === String(value)) continue;
          dispatch({ t: 'set', key, value, byAgent: true });
          await wait(380);
        }
      } else if (a.type === 'open_service') {
        dispatch({ t: 'open', ws: { kind, id: a.id, values: {} } });
      } else {
        dispatch({ t: 'open', ws: { kind, id: a.area, values: {}, summary: a.summary } });
      }
    },
    [dispatch],
  );

  const send = useCallback(
    async (text: string, opts: { voice?: boolean } = {}) => {
      const clean = text.trim();
      if (!clean) return;
      stopSpeaking();
      voiceModeRef.current = !!opts.voice;
      dispatch({ t: 'msg', role: 'user', text: clean });
      track(opts.voice ? 'message_voice' : 'message_text');
      dispatch({ t: 'status', status: 'thinking' });
      const s = stateRef.current;
      const messages = [...s.messages, { role: 'user', text: clean }].map(({ role, text }) => ({ role, text }));
      const ws = s.workspace && (s.workspace.kind === 'calculator' || s.workspace.kind === 'document') ? { kind: s.workspace.kind, id: s.workspace.id, values: s.workspace.values } : undefined;
      try {
        const res = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, workspace: ws }) });
        if (res.status === 429) {
          dispatch({ t: 'error', error: "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring." });
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const out: { reply: string; actions: Action[] } = await res.json();
        for (const a of out.actions || []) {
          track(a.type === 'connect_lawyer' ? 'lawyer_request' : a.type === 'open_service' ? 'service_open' : 'tool_open', a.type === 'connect_lawyer' ? a.area : a.id);
          await applyAction(a);
        }
        const reply = out.reply || 'Tayyor. Ekranga qarang.';
        dispatch({ t: 'msg', role: 'assistant', text: reply });
        if (opts.voice) {
          dispatch({ t: 'status', status: 'speaking' });
          await speak(reply).catch(() => {});
        }
        dispatch({ t: 'status', status: 'idle' });
      } catch {
        dispatch({ t: 'error', error: "Aloqa uzildi. Qaytadan urinib ko'ring." });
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
      dispatch({ t: 'status', status: 'listening' });
      recRef.current = await startRecording({
        // Ovoz darajasi to'g'ridan-to'g'ri CSS o'zgaruvchisiga yoziladi: React har kadrda qayta chizmaydi
        onLevel: (level) => document.documentElement.style.setProperty('--mic', level.toFixed(3)),
        onDone: async (blob) => {
          dispatch({ t: 'status', status: 'transcribing' });
          try {
            const text = await transcribe(blob);
            if (!text) return dispatch({ t: 'error', error: "Ovozingiz eshitilmadi. Yana bir bor gapiring." });
            await send(text, { voice: true });
          } catch (e) {
            const why = (e as Error).message;
            dispatch({
              t: 'error',
              error:
                why === 'short'
                  ? "Juda qisqa yozildi. Sferani bosing, gapiring va gapirib bo'lgach biroz jim turing."
                  : why === 'rate'
                    ? "Juda ko'p so'rov yuborildi. Bir necha daqiqadan keyin qayta urinib ko'ring."
                    : "Ovozni tanib bo'lmadi. Yana bir bor gapirib ko'ring yoki yozib yuboring.",
            });
          }
        },
      });
    } catch {
      dispatch({ t: 'error', error: 'Mikrofonga ruxsat bering yoki yozib yuboring.' });
    }
  }, [dispatch, send]);

  return { state, dispatch, send, toggleMic };
}
