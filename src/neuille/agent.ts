/** One question: ask the model, run the reading tools it requests (twice at most), collect its actions. */
import { apiUrl } from '../library/server';
import type { Level } from '../prefs';
import { views } from './bus';
import { contextOf, parseReply, runTool, type Action } from './tools';

export interface Turn { role: 'user' | 'assistant' | 'tool'; text: string; }
export interface Message { role: 'user' | 'assistant'; text: string; actions?: Action[]; error?: boolean; }

export async function aiAvailable(): Promise<boolean> {
  const url = await apiUrl();
  if (!url) return false;
  try { return !!((await (await fetch(`${url}/api/health`)).json()) as { ai?: boolean }).ai; } catch { return false; }
}

async function model(turns: Turn[], level: Level, context: unknown, signal: AbortSignal): Promise<string> {
  const res = await fetch(`${await apiUrl()}/api/coach`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ level, context, turns }) });
  const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok || !body.text) throw new Error(body.error ?? 'Neuille ne répond pas, réessaie dans un instant.');
  return body.text;
}

export async function answer(history: Message[], question: string, level: Level, signal: AbortSignal, onStep: (label: string) => void): Promise<Message> {
  const turns: Turn[] = [...history.filter((m) => !m.error).slice(-8).map((m): Turn => ({ role: m.role, text: m.text.slice(0, 1200) })), { role: 'user', text: question.slice(0, 1000) }];
  const context = contextOf(views), actions: Action[] = [];
  for (let round = 0; ; round++) {
    onStep(round ? 'Neuille vérifie tes données…' : 'Neuille réfléchit…');
    const reply = await model(turns, level, context, signal);
    const { text, calls } = parseReply(reply);
    const results: string[] = [];
    for (const call of calls) {
      const out = await runTool(call, { views, signal });
      if (out.action) actions.push(out.action);
      else results.push(`${call.name} : ${out.refused ?? JSON.stringify(out.result)}`);
    }
    if (!results.length || round === 2) return { role: 'assistant', text: text || (actions.length ? 'Voilà ce que je peux te montrer :' : 'Je n’ai pas réussi à répondre avec les données disponibles.'), actions: actions.length ? actions.slice(0, 5) : undefined };
    turns.push({ role: 'assistant', text: reply.slice(0, 1500) }, { role: 'tool', text: results.join('\n') });
  }
}
