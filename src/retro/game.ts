/**
 * RetroChess as a game: six worlds with their own rule, stars, experience, titles, achievements, a daily puzzle with a
 * streak, and a three-minute rush. Everything is kept on this device. Puzzles themselves are verified offline
 * (scripts/retro): the game layer only decides how they are played and scored.
 */
import PUZZLES from './puzzles.json';
import LESSON_DATA from './lessons.json';
import { readProgress, type Puzzle, type Result } from './retro';

export const ALL = PUZZLES as Puzzle[];

export type Rule = 'none' | 'chrono' | 'memory' | 'nonet';
export interface World { level: Puzzle['level']; n: number; name: string; label: string; emoji: string; from: string; to: string; rule: Rule; ruleText: string }
export const WORLDS: World[] = [
  { level: 'facile', n: 1, name: 'Les Premiers Pas', label: 'Facile', emoji: '🌱', from: '#065f46', to: '#10b981', rule: 'none', ruleText: 'Prenez votre temps.' },
  { level: 'intermediaire', n: 2, name: 'La Forêt des Cavaliers', label: 'Intermédiaire', emoji: '🌲', from: '#1e3a8a', to: '#3b82f6', rule: 'none', ruleText: 'Des pièces qui reviennent sur leurs pas.' },
  { level: 'difficile', n: 3, name: 'La Tour du Roque', label: 'Difficile', emoji: '🏰', from: '#581c87', to: '#a855f7', rule: 'none', ruleText: 'Roques, prises et droits perdus.' },
  { level: 'expert', n: 4, name: 'Le Sablier', label: 'Expert', emoji: '⏳', from: '#9a3412', to: '#f97316', rule: 'chrono', ruleText: 'Contre la montre : 20 s par demi-coup.' },
  { level: 'maitre', n: 5, name: 'Le Palais de la Mémoire', label: 'Maître', emoji: '🧠', from: '#831843', to: '#ec4899', rule: 'memory', ruleText: 'La cible disparaît dès votre premier coup.' },
  { level: 'legende', n: 6, name: 'Sans Filet', label: 'Légende', emoji: '👑', from: '#713f12', to: '#facc15', rule: 'nonet', ruleText: 'Ni annulation, ni indice : un seul essai par partie.' },
];
/** The school: openings, traps and techniques to rebuild (scripts/retro/lessons.source.ts). */
export interface Lesson extends Puzzle { kind: 'ouverture' | 'piege' | 'technique'; group: string; name: string; eco?: string; san: string; idea: string; tips: string[] }
export const LESSONS = LESSON_DATA as Lesson[];
export const isLesson = (p: Puzzle): p is Lesson => p.level === 'ecole';
export const SCHOOL: World = { level: 'ecole', n: 1, name: 'L’école', label: 'École', emoji: '📚', from: '#0f766e', to: '#14b8a6', rule: 'none', ruleText: 'Rejouez les ouvertures, pièges et techniques à connaître.' };
export const findPuzzle = (id: string): Puzzle | undefined => ALL.find((p) => p.id === id) ?? LESSONS.find((p) => p.id === id);
export const worldOf = (p: Puzzle) => (isLesson(p) ? SCHOOL : WORLDS.find((w) => w.level === p.level)!);
export const puzzlesOf = (w: World) => ALL.filter((p) => p.level === w.level);
export const timeLimit = (p: Puzzle) => (worldOf(p).rule === 'chrono' ? p.plies * 20_000 : null);
/** Par time for the third star. */
export const par = (p: Puzzle) => p.plies * 12_000;

/** 1 ★ solved, 2 ★ without hint or shown solution and at most 2 undos, 3 ★ also within par time. */
export function starsFor(p: Puzzle, o: { hints: number; undos: number; ms: number }) {
  if (o.hints > 0) return 1;
  return o.undos <= 2 ? (o.ms <= par(p) ? 3 : 2) : 1;
}
export const starsOf = (r?: Result) => (r?.solved ? r.stars ?? 1 : 0);


export function xpOf(progress: Record<string, Result>) {
  return [...ALL, ...LESSONS].reduce((s, p) => s + starsOf(progress[p.id]) * 10 * worldOf(p).n, 0) + readDaily().total * 25 + Math.max(0, readRush().best) * 5;
}
const TITLES = ['Pion curieux', 'Apprenti historien', 'Détective des cases', 'Archiviste', 'Archéologue des parties', 'Maître du temps', 'Légende rétro'];
export function rank(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 40)) + 1, floor = 40 * (level - 1) ** 2, next = 40 * level ** 2;
  return { level, title: TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 3))], progress: (xp - floor) / (next - floor), next: next - xp };
}

// ---------- daily puzzle ----------
const DAILY = 'retrochess-daily';
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
/** Same puzzle for everyone on a given day, from the middle worlds. */
export function dailyPuzzle(day = today()) {
  const pool = ALL.filter((p) => ['intermediaire', 'difficile', 'expert'].includes(p.level));
  return pool[hash(day) % pool.length];
}
export interface Daily { last: string | null; streak: number; best: number; total: number }
export function readDaily(): Daily {
  try { return { last: null, streak: 0, best: 0, total: 0, ...JSON.parse(localStorage.getItem(DAILY) ?? '{}') }; } catch { return { last: null, streak: 0, best: 0, total: 0 }; }
}
export function recordDaily(day = today()) {
  const d = readDaily();
  if (d.last === day) return d;
  const y = new Date(day); y.setDate(y.getDate() - 1);
  const streak = d.last === today(y) ? d.streak + 1 : 1, next = { last: day, streak, best: Math.max(d.best, streak), total: d.total + 1 };
  try { localStorage.setItem(DAILY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}
/** Streak still alive today (solved yesterday or today). */
export function liveStreak(d = readDaily(), day = today()) {
  const y = new Date(day); y.setDate(y.getDate() - 1);
  return d.last === day || d.last === today(y) ? d.streak : 0;
}

// ---------- rush: three minutes, as many puzzles as possible ----------
const RUSH = 'retrochess-rush';
export const RUSH_MS = 180_000, SKIP_MS = 10_000;
export const rushPool = () => ALL.filter((p) => p.level === 'facile' || (p.level === 'intermediaire' && p.plies <= 7));
export function readRush(): { best: number; games: number } {
  try { return { best: 0, games: 0, ...JSON.parse(localStorage.getItem(RUSH) ?? '{}') }; } catch { return { best: 0, games: 0 }; }
}
export function recordRush(score: number) {
  const r = readRush(), next = { best: Math.max(r.best, score), games: r.games + 1 };
  try { localStorage.setItem(RUSH, JSON.stringify(next)); } catch { /* private mode */ }
  return { ...next, record: score > r.best };
}

// ---------- achievements ----------
export interface Achievement { key: string; emoji: string; name: string; text: string; done: boolean }
export function achievements(progress: Record<string, Result>): Achievement[] {
  const solved = ALL.filter((p) => progress[p.id]?.solved), three = ALL.filter((p) => starsOf(progress[p.id]) === 3);
  const daily = readDaily(), rush = readRush();
  const world = (w: World) => puzzlesOf(w).length > 0 && puzzlesOf(w).every((p) => progress[p.id]?.solved);
  const perfect = (w: World) => puzzlesOf(w).length > 0 && puzzlesOf(w).every((p) => starsOf(progress[p.id]) === 3);
  return [
    { key: 'first', emoji: '🎉', name: 'Premier voyage', text: 'Résoudre un défi', done: solved.length >= 1 },
    { key: 'ten', emoji: '🔟', name: 'Dix retours en arrière', text: 'Résoudre 10 défis', done: solved.length >= 10 },
    { key: 'fifty', emoji: '📜', name: 'Historien', text: 'Résoudre 50 défis', done: solved.length >= 50 },
    { key: 'stars', emoji: '⭐', name: 'Étoilé', text: '10 défis à 3 étoiles', done: three.length >= 10 },
    { key: 'castle', emoji: '🏰', name: 'Bâtisseur', text: 'Un défi avec un roque', done: solved.some((p) => p.themes?.includes('roque')) },
    { key: 'tempo', emoji: '⏸️', name: 'Maître du tempo', text: 'Un défi avec des coups d’attente', done: solved.some((p) => p.themes?.includes('tempo')) },
    { key: 'unique', emoji: '🎯', name: 'Chemin unique', text: 'Un défi à une seule solution', done: solved.some((p) => p.solutions === 1) },
    { key: 'long', emoji: '🧗', name: 'Longue route', text: 'Un défi de 12 demi-coups ou plus', done: solved.some((p) => p.plies >= 12) },
    ...WORLDS.map((w) => ({ key: `w${w.n}`, emoji: w.emoji, name: w.name, text: `Finir le monde ${w.n}`, done: world(w) })),
    { key: 'open5', emoji: '📖', name: 'Répertoire', text: '5 ouvertures rejouées', done: LESSONS.filter((l) => l.kind === 'ouverture' && progress[l.id]?.solved).length >= 5 },
    { key: 'open-all', emoji: '📚', name: 'Bibliothécaire', text: 'Toutes les ouvertures', done: LESSONS.filter((l) => l.kind === 'ouverture').every((l) => progress[l.id]?.solved) },
    { key: 'traps', emoji: '🪤', name: 'Rusé', text: 'Tous les pièges', done: LESSONS.filter((l) => l.kind === 'piege').every((l) => progress[l.id]?.solved) },
    { key: 'tech', emoji: '🛠️', name: 'Technicien', text: 'Toutes les techniques', done: LESSONS.filter((l) => l.kind === 'technique').every((l) => progress[l.id]?.solved) },
    { key: 'perfect', emoji: '💎', name: 'Perfection', text: 'Un monde entier à 3 étoiles', done: WORLDS.some(perfect) },
    { key: 'daily3', emoji: '🔥', name: 'En feu', text: '3 défis du jour d’affilée', done: daily.best >= 3 },
    { key: 'daily7', emoji: '📅', name: 'Une semaine', text: '7 défis du jour d’affilée', done: daily.best >= 7 },
    { key: 'rush5', emoji: '⚡', name: 'Éclair', text: '5 défis en un Rush', done: rush.best >= 5 },
    { key: 'rush10', emoji: '🌩️', name: 'Tempête', text: '10 défis en un Rush', done: rush.best >= 10 },
  ];
}

export const totalStars = (progress: Record<string, Result>) => [...ALL, ...LESSONS].reduce((s, p) => s + starsOf(progress[p.id]), 0);
export const allProgress = readProgress;
