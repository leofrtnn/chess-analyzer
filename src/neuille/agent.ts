/** One question, one answer computed in the page. */
import type { Level } from '../prefs';
import { views } from './bus';
import { compute } from './offline';
import type { Action } from './tools';

export interface Message { role: 'user' | 'assistant'; text: string; actions?: Action[]; error?: boolean; }

export async function answer(history: Message[], question: string, level: Level, signal: AbortSignal): Promise<Message> {
  const facts = await compute(question.slice(0, 1000), views, level, signal, history.filter((m) => !m.error));
  return { role: 'assistant', text: facts.text, actions: facts.actions.length ? facts.actions.slice(0, 6) : undefined };
}
