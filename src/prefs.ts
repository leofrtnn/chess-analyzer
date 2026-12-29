/** Every display choice in one place, saved on the device and carried by the sync code. */

export const BOARD_THEMES = {
  violet: ['#e4e2f2', '#77699f', 'Violet NeuilleChess'], wood: ['#efd9b4', '#a87650', 'Bois classique'], green: ['#ecedd1', '#6f9153', 'Vert traditionnel'],
  blue: ['#dce7f2', '#56799f', 'Bleu'], grey: ['#dcdde0', '#84878f', 'Gris'], dark: ['#767b8c', '#3c4052', 'Sombre'], light: ['#faf8f2', '#cfc9ba', 'Clair'],
  walnut: ['#e3c79c', '#6e4630', 'Noyer'], emerald: ['#d9e6dc', '#2f6b55', 'Émeraude'], marble: ['#ece9e4', '#8d9099', 'Marbre'], sand: ['#f2e3c4', '#c19a6b', 'Sable'],
} as const;
export type BoardTheme = keyof typeof BOARD_THEMES;
export const PIECE_SET_IDS = ['cburnett', 'merida', 'celtic', 'spatial', 'fantasy', 'mpchess', 'chessnut', 'rhosgfx'] as const;
export type PieceSet = (typeof PIECE_SET_IDS)[number];
export type Level = 'simple' | 'strategic' | 'expert';
export interface Prefs {
  theme: BoardTheme; pieces: PieceSet; arrow: string; selection: string; lastMove: string; coords: boolean; legal: boolean;
  size: number; flip: boolean; animations: boolean; speed: number; level: Level;
  /** sounds of the moves, and their volume from 0 to 1 */
  sound: boolean; volume: number;
}
export const DEFAULTS: Prefs = { theme: 'violet', pieces: 'cburnett', arrow: '#22c55e', selection: '#3b82f6', lastMove: '#f5d94e', coords: true, legal: true, size: 100, flip: false, animations: true, speed: 220, level: 'simple', sound: true, volume: 0.7 };

const colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/** Anything unknown or out of range (old version, another device) falls back to the default. */
export function clean(v: unknown): Prefs {
  const p = (v && typeof v === 'object' ? v : {}) as Partial<Prefs>, out = { ...DEFAULTS };
  if (p.theme && p.theme in BOARD_THEMES) out.theme = p.theme;
  // the drawn sets of the first versions are gone: whoever had one gets the new default
  if (p.pieces && (PIECE_SET_IDS as readonly string[]).includes(p.pieces)) out.pieces = p.pieces;
  for (const k of ['arrow', 'selection', 'lastMove'] as const) if (colour(p[k])) out[k] = p[k]!;
  for (const k of ['coords', 'legal', 'flip', 'animations', 'sound'] as const) if (typeof p[k] === 'boolean') out[k] = p[k]!;
  if (typeof p.volume === 'number' && Number.isFinite(p.volume)) out.volume = Math.min(1, Math.max(0, p.volume));
  if (typeof p.size === 'number') out.size = Math.min(100, Math.max(60, p.size));
  if (typeof p.speed === 'number') out.speed = Math.min(600, Math.max(80, p.speed));
  if (p.level === 'simple' || p.level === 'strategic' || p.level === 'expert') out.level = p.level;
  return out;
}

const listeners = new Set<() => void>();
let current: Prefs | null = null;
export function getPrefs(): Prefs {
  if (current) return current;
  try { current = clean(JSON.parse(localStorage.getItem('prefs') ?? 'null')); } catch { current = { ...DEFAULTS }; }
  return current!;
}
export function setPrefs(change: Partial<Prefs>) {
  current = clean({ ...getPrefs(), ...change });
  try { localStorage.setItem('prefs', JSON.stringify(current)); localStorage.setItem('prefs.at', String(Date.now())); } catch { /* ignore */ }
  for (const l of listeners) l();
}
/** Read again after another device's settings arrived. */
export function reloadPrefs() { current = null; for (const l of listeners) l(); }
export const onPrefs = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
