/** One question, one answer computed in the page. */
import type { Level } from '../prefs';
import { views, type Command } from './bus';
import { compute, type Ctx } from './offline';
import type { Demo } from './knowledge';
import type { Action } from './tools';

export interface Message { role: 'user' | 'assistant'; text: string; actions?: Action[]; error?: boolean; ctx?: Ctx; diagram?: Demo; chips?: string[]; }

export async function answer(history: Message[], question: string, level: Level, signal: AbortSignal): Promise<{ message: Message; auto?: Command }> {
  const f = await compute(question.slice(0, 1000), views, level, signal, history.filter((m) => !m.error));
  return { message: { role: 'assistant', text: f.text, actions: f.actions.length ? f.actions.slice(0, 6) : undefined, ctx: f.ctx, diagram: f.diagram, chips: f.chips }, auto: f.auto };
}
