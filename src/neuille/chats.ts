/** Conversations kept on this device (and carried by the sync code). Deletions are remembered so they do not come back. */
import type { Message } from './agent';

export interface Chat { id: string; title: string; at: number; messages: Message[]; }
export interface Store { chats: Chat[]; deleted: string[]; }
export const MAX_CHATS = 30, MAX_MESSAGES = 60;

export const merge = (a: Store, b: Partial<Store> | undefined): Store => {
  const deleted = [...new Set([...a.deleted, ...(b?.deleted ?? [])])].slice(-200);
  const map = new Map<string, Chat>();
  for (const c of [...a.chats, ...(b?.chats ?? [])]) {
    if (!c || typeof c.id !== 'string' || !Array.isArray(c.messages) || deleted.includes(c.id)) continue;
    const old = map.get(c.id);
    if (!old || c.at > old.at) map.set(c.id, c);
  }
  return { chats: [...map.values()].sort((x, y) => y.at - x.at).slice(0, MAX_CHATS), deleted };
};
export function loadChats(): Store {
  try { return merge({ chats: [], deleted: [] }, JSON.parse(localStorage.getItem('neuille.chats') ?? '{}')); } catch { return { chats: [], deleted: [] }; }
}
export function saveChats(s: Store) { try { localStorage.setItem('neuille.chats', JSON.stringify(s)); } catch { /* ignore */ } }
export function upsert(s: Store, chat: Chat): Store {
  const next = merge({ chats: [{ ...chat, messages: chat.messages.slice(-MAX_MESSAGES) }, ...s.chats.filter((c) => c.id !== chat.id)], deleted: s.deleted }, undefined);
  saveChats(next);
  return next;
}
export function remove(s: Store, id: string): Store {
  const next = { chats: s.chats.filter((c) => c.id !== id), deleted: [...s.deleted, id] };
  saveChats(next);
  return next;
}
