/**
 * One question: the certain facts are computed first; the model in the browser, when the player turned it on,
 * words them and keeps the conversation. Without it, the facts are the answer.
 */
import type { Level } from '../prefs';
import { views } from './bus';
import { chosen, generate, isReady, load, type Chat } from './local';
import { compute } from './offline';
import { systemPrompt, unverifiedMoves } from './prompt';
import { contextOf, type Action } from './tools';

export interface Message { role: 'user' | 'assistant'; text: string; actions?: Action[]; error?: boolean; }

export async function answer(history: Message[], question: string, level: Level, signal: AbortSignal, onStep: (label: string) => void, onText: (sofar: string) => void): Promise<Message> {
  onStep('Neuille vérifie tes données…');
  const facts = await compute(question, views, level, signal);
  const computed: Message = { role: 'assistant', text: facts.text, actions: facts.actions.length ? facts.actions.slice(0, 5) : undefined };
  const model = chosen();
  if (!model) return computed;
  try {
    if (!isReady(model)) await load(model, onStep);
    onStep('Neuille réfléchit…');
    const data = `DONNÉES :\n${JSON.stringify(contextOf(views)).slice(0, 3500)}\n\nFAITS VÉRIFIÉS :\n${facts.known ? facts.text : 'aucun calcul spécifique pour cette question'}`;
    const past = history.filter((m) => !m.error).slice(-6).map((m) => ({ role: m.role, content: m.text.slice(0, 600) }));
    const messages: Chat = [{ role: 'system', content: `${systemPrompt(level)}\n\n${data}` }, ...past, { role: 'user', content: question.slice(0, 1000) }];
    const text = await generate(messages, signal, onText);
    if (!text) return computed;
    const unsure = unverifiedMoves(text, data + question);
    return { ...computed, text: unsure.length ? `${text}\n\n⚠ Non vérifié par Stockfish : ${unsure.join(', ')}. Fie-toi aux faits calculés :\n${facts.text}` : text };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { ...computed, text: `${facts.text}\n\n(L’IA locale n’a pas pu démarrer : ${(e as Error).message.slice(0, 160)} Je réponds en mode calculé.)` };
  }
}
