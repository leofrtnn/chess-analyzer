/** Arrows and highlighted squares drawn by the player, remembered per position on this device. */
export interface Note { from: number; to: number; color: string; }
export const NOTE_COLORS: [string, string][] = [['#22c55e', 'Vert'], ['#ef4444', 'Rouge'], ['#3b82f6', 'Bleu'], ['#f59e0b', 'Orange']];

const KEY = 'annotations';
const read = (): Record<string, Note[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
const position = (fen: string) => fen.split(' ').slice(0, 2).join(' ');
export const notesFor = (fen: string): Note[] => read()[position(fen)] ?? [];
/** Drawing the same arrow or square again removes it; another colour recolours it. */
export function toggle(list: Note[], n: Note): Note[] {
  const rest = list.filter((x) => x.from !== n.from || x.to !== n.to);
  return rest.length < list.length && list.some((x) => x.from === n.from && x.to === n.to && x.color === n.color) ? rest : [...rest, n];
}
export function saveNotes(fen: string, list: Note[]) {
  const all = read(), key = position(fen);
  delete all[key];
  if (list.length) all[key] = list;
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-300)))); } catch { /* ignore */ }
}
