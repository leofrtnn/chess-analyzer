/**
 * The only things the model can read or do. Every argument is checked against the real data before use;
 * anything unknown or out of range is refused. Reading tools answer the model, actions become buttons.
 */
import { formatScore, toEvaluated, type AnalyzedMove } from '../analysis/analyze';
import { mateNote, mateThreat } from '../analysis/mate';
import type { Game } from '../api/chesscom';
import { fromSan, lineToSan, makeMove, parseFen, squareIndex } from '../chess/chess';
import { coach } from '../stats/coach';
import { aggregate, openings, record, type Analyzed } from '../stats/stats';
import { weaknesses } from '../stats/weaknesses';
import type { Command, Views } from './bus';

export interface ToolCall { name: string; args: Record<string, unknown>; }
export type Action = { label: string; command: Command } | { label: string; hash: string };

/** Splits a reply into its text and the tool lines it contains (at most eight). */
export function parseReply(reply: string): { text: string; calls: ToolCall[] } {
  const calls: ToolCall[] = [], text: string[] = [];
  for (const line of reply.split('\n')) {
    const found = [...line.matchAll(/@@\s*([a-zéè]+)\s*(\{[^{}]*\})?/gi)];
    if (!found.length) { text.push(line); continue; }
    for (const m of found) {
      try { calls.push({ name: m[1].toLowerCase(), args: m[2] ? JSON.parse(m[2]) : {} }); } catch { /* a malformed call is ignored */ }
    }
    const rest = line.replace(/@@\s*[a-zéè]+\s*(\{[^{}]*\})?/gi, '').replace(/[`*]/g, '').trim();
    if (rest) text.push(rest);
  }
  return { text: text.join('\n').replace(/```\w*\s*```/g, '').trim(), calls: calls.slice(0, 8) };
}

/** Imported names are untrusted text: keep what a chess username can contain, nothing that reads as a sentence. */
export const safe = (s: unknown, n = 30) => String(s ?? '').replace(/[^\p{L}\p{N}_' .:()-]/gu, '').slice(0, n);
const RESULT_FR = { win: 'gagnée', loss: 'perdue', draw: 'nulle' } as const;
export const brief = (g: Game) => ({ partie: g.id.slice(0, 60), adversaire: safe(g.opponent), couleur: g.color === 'w' ? 'Blancs' : 'Noirs', resultat: g.unfinished ? 'inachevée' : RESULT_FR[g.result], cadence: g.timeClass, ouverture: safe(g.opening, 50), date: new Date(g.endTime * 1000).toISOString().slice(0, 10), elo: g.rating });
export const moveFacts = (m: AnalyzedMove) => {
  const mate = mateNote(m);
  return {
    ply: m.ply, coup: `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`, camp: m.color === 'w' ? 'Blancs' : 'Noirs', verdict: m.category,
    evaluation: `${formatScore(m.before)} -> ${formatScore(m.after)}`, perte_centipions: m.cpLoss, meilleur: m.bestSan, ligne_meilleure: m.pv.slice(0, 6),
    reponse_adverse: m.replyPv?.slice(0, 5), second_choix: m.altSan, tactique_manquee: m.missedTactic || undefined, mat: mate ? `${mate.title}. ${mate.detail}` : undefined,
  };
};

const PAGES: Record<string, string> = { dashboard: 'Tableau de bord', games: 'Parties', progress: 'Progrès', openings: 'Ouvertures', training: 'Entraînement', compare: 'Comparer' };
const num = (v: unknown, min: number, max: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : or);
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? 'inconnu' : Math.round(v * 10) / 10);

export function statsOf(games: Game[], analyzed: Analyzed[]) {
  const ids = new Set(games.map((g) => g.id)), list = analyzed.filter((a) => ids.has(a.game.id));
  const r = record(games), a = aggregate(list);
  return {
    parties: r.total, victoires: r.win, defaites: r.loss, nulles: r.draw, taux_victoire: fmt(r.winRate),
    elo_premier_dernier: games.length ? [games[games.length - 1].rating, games[0].rating] : [],
    avec_blancs: fmt(record(games.filter((g) => g.color === 'w')).winRate), avec_noirs: fmt(record(games.filter((g) => g.color === 'b')).winRate),
    parties_analysees: list.length, precision: fmt(a.accuracy), perte_moyenne_cp: fmt(a.acpl), gaffes_et_erreurs: a.errors,
    precision_par_phase: Object.fromEntries(a.phases.map((p) => [p.phase, fmt(p.accuracy)])),
    conversion_positions_gagnantes: fmt(a.conversion.rate), finales_gagnees: fmt(a.endgame.rate), tactiques_manquees: a.missedTactics, mats_manques: a.missedMates,
  };
}

export function compareRecent(games: Game[], analyzed: Analyzed[], n: number) {
  return { recentes: statsOf(games.slice(0, n), analyzed), precedentes: statsOf(games.slice(n, 2 * n), analyzed), note: games.length < 2 * n ? `Seulement ${games.length} parties chargées : la comparaison est partielle.` : undefined };
}

export interface Context { views: Views; signal: AbortSignal; }

/** Runs a reading tool, or turns an action into a button. */
export async function runTool({ name, args }: ToolCall, { views, signal }: Context): Promise<{ result?: unknown; action?: Action; refused?: string }> {
  const app = views.app, review = views.review;
  const games = app?.games ?? [], analyzed = app?.analyzed ?? [];
  const needReview = () => ({ refused: `${name} : aucune partie n'est ouverte en revue.` });
  switch (name) {
    case 'coup': {
      if (!review) return needReview();
      const m = review.moves[num(args.ply, 1, review.moves.length, review.ply || 1) - 1];
      return { result: moveFacts(m) };
    }
    case 'moteur': {
      const fen = review?.fen ?? views.exercise?.fen;
      if (!fen || !app?.search) return { refused: 'moteur : aucune position affichée.' };
      if (views.exercise && !views.exercise.solved) return { refused: 'moteur : exercice non résolu, pas de solution.' };
      if (args.menaces === true) {
        const p = fen.split(' ');
        const passed = [p[0], p[1] === 'w' ? 'b' : 'w', p[2], '-', '0', p[5] ?? '1'].join(' ');
        const mate = mateThreat(fen);
        let line: string[] = [];
        try { const r = await app.search(passed, signal); line = lineToSan(passed, r.lines[0]?.pv ?? [], 4); } catch (e) { if ((e as Error).name === 'AbortError') throw e; }
        return { result: { menaces_de: p[1] === 'w' ? 'Noirs' : 'Blancs', mat_en_un: mate ?? 'aucun', si_rien_nest_fait: line } };
      }
      const r = await app.search(fen, signal);
      return { result: { evaluation: formatScore(toEvaluated(fen, r).scores[0]), profondeur: r.depth, lignes: r.lines.filter(Boolean).slice(0, 2).map((l) => lineToSan(fen, l.pv, 6)) } };
    }
    case 'stats': {
      let list = games;
      if (args.couleur === 'w' || args.couleur === 'b') list = list.filter((g) => g.color === args.couleur);
      if (typeof args.cadence === 'string') list = list.filter((g) => g.timeClass === args.cadence);
      if (args.dernieres !== undefined) list = list.slice(0, num(args.dernieres, 1, 1000, 30));
      return { result: statsOf(list, analyzed) };
    }
    case 'comparer': return { result: compareRecent(games, analyzed, num(args.n, 3, 200, 30)) };
    case 'parties': {
      const list = games.filter((g) => !args.resultat || g.result === args.resultat).slice(0, num(args.nombre, 1, 10, 5));
      return { result: list.map(brief) };
    }
    case 'faiblesses': return {
      result: {
        conseils: coach(games, analyzed).weaknesses.map((i) => `${i.title} : ${i.detail}`),
        defauts: weaknesses(analyzed).slice(0, 4).map((w) => ({ defaut: w.title, constat: w.problem, frequence: `${w.hits} sur ${w.chances}`, exemple: w.examples[0] ? { partie: w.examples[0].gameId.slice(0, 60), ply: w.examples[0].ply } : undefined })),
        ouvertures: openings(games, analyzed).slice(0, 5),
      },
    };
    case 'similaires': {
      if (!review) return needReview();
      const key = review.fen.split(' ').slice(0, 2).join(' ');
      const same = analyzed.filter((a) => a.game.id !== review.game.id && a.analysis.moves.some((m) => m.fenAfter.startsWith(key + ' '))).slice(0, 5);
      return { result: { meme_position: same.map((a) => brief(a.game)), meme_ouverture: games.filter((g) => g.id !== review.game.id && g.opening === review.game.opening).slice(0, 5).map(brief) } };
    }
    case 'aller': {
      if (!review) return needReview();
      const ply = num(args.ply, 0, review.moves.length, -1);
      return ply < 0 ? { refused: 'aller : ply manquant.' } : { action: { label: ply ? `Aller au coup ${Math.ceil(ply / 2)}${review.moves[ply - 1].color === 'w' ? '.' : '…'} ${review.moves[ply - 1].san}` : 'Aller au début', command: { kind: 'goto', ply } } };
    }
    case 'fleches': {
      const fen = review?.fen;
      if (!fen) return needReview();
      const moves = (Array.isArray(args.coups) ? args.coups : []).filter((u): u is string => typeof u === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)).slice(0, 4);
      return moves.length ? { action: { label: 'Dessiner les flèches', command: { kind: 'arrows', moves } } } : { refused: 'fleches : cases invalides.' };
    }
    case 'cases': {
      if (!review) return needReview();
      const squares = (Array.isArray(args.cases) ? args.cases : []).filter((s): s is string => typeof s === 'string' && /^[a-h][1-8]$/.test(s)).slice(0, 8);
      return squares.length ? { action: { label: `Surligner ${squares.join(', ')}`, command: { kind: 'squares', squares } } } : { refused: 'cases : invalides.' };
    }
    case 'variante': {
      if (!review) return needReview();
      const ply = num(args.ply, 1, review.moves.length, review.ply || 1);
      // only moves that are legal, one after the other, are kept
      let pos = parseFen(review.moves[ply - 1].fenBefore);
      const sans: string[] = [];
      for (const s of Array.isArray(args.coups) ? args.coups.slice(0, 10) : []) {
        const m = typeof s === 'string' ? fromSan(pos, s) : undefined;
        if (!m) break;
        sans.push(s as string); pos = makeMove(pos, m);
      }
      return sans.length ? { action: { label: `Voir la suite ${sans.slice(0, 4).join(' ')}`, command: { kind: 'variation', ply, sans } } } : { refused: 'variante : coups illégaux dans cette position.' };
    }
    case 'ouvrir': {
      const g = games.find((x) => x.id.slice(0, 60) === args.partie);
      if (!g || !app) return { refused: 'ouvrir : partie inconnue.' };
      const ply = num(args.ply, 0, 600, 0);
      return { action: { label: `Ouvrir la partie contre ${safe(g.opponent)}`, hash: `#/${encodeURIComponent(app.username)}/review/${encodeURIComponent(g.id)}/${ply}` } };
    }
    case 'page': {
      const page = String(args.nom);
      return app?.username && PAGES[page] ? { action: { label: `Ouvrir : ${PAGES[page]}`, hash: `#/${encodeURIComponent(app.username)}/${page}` } } : { refused: 'page : inconnue.' };
    }
    default: return { refused: `outil inconnu : ${safe(name)}` };
  }
}

/** The data block sent with every question: only what the current screen needs. */
export function contextOf(views: Views) {
  const { app, review, exercise } = views;
  const out: Record<string, unknown> = { page: app?.page, joueur: safe(app?.username), parties_chargees: app?.games.length, parties_analysees: app?.analyzed.length };
  if (review) {
    const g = review.game, m = review.ply ? review.moves[review.ply - 1] : undefined;
    out.partie = { ...brief(g), ton_camp: g.color === 'w' ? 'Blancs' : 'Noirs', coups_san: review.moves.map((x) => x.san).join(' ').slice(0, 1800) };
    out.position = { ply: review.ply, fen: review.fen, variante_essayee: review.variation, dessins_du_joueur: review.drawings };
    out.coup_selectionne = m && moveFacts(m);
    out.coup_precedent = review.ply > 1 ? moveFacts(review.moves[review.ply - 2]) : undefined;
    out.coup_suivant = review.moves[review.ply] && moveFacts(review.moves[review.ply]);
    out.tes_erreurs = review.moves.filter((x) => x.color === g.color && (x.category === 'blunder' || x.category === 'mistake')).map((x) => ({ ply: x.ply, coup: x.san, meilleur: x.bestSan }));
  }
  if (exercise) out.exercice = { theme: exercise.theme, fen: exercise.fen, resolu: exercise.solved, essais_rates: exercise.wrong, indices_vus: exercise.hints, indice_piece: exercise.piece, solution: exercise.solved ? exercise.solution : undefined };
  if (app && !review && !exercise && app.games.length) out.resume = statsOf(app.games.slice(0, 100), app.analyzed);
  return out;
}

/** Squares named in a command, for the board. */
export const toSquares = (names: string[]) => names.map(squareIndex);
