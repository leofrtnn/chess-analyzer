/** Teaching comments in French. Every sentence is derived from the position or from Stockfish's lines. */
import { VALUE, attackers, colorOf, exchangeGain, fromSan, fromUci, inCheck, makeMove, parseFen, squareIndex, squareName, typeOf, type Color, type Move, type PieceType, type Position } from '../chess/chess';
import type { AnalyzedMove, Category } from './analyze';
import type { Mood } from '../components/Mascot';

export const PIECE_FR: Record<PieceType, string> = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' };
const article = (t: PieceType) => (t === 'r' || t === 'q' ? 'la ' : 'le ') + PIECE_FR[t];
const yours = (t: PieceType, mine: boolean) => (mine ? (t === 'r' || t === 'q' ? 'ta ' : 'ton ') : t === 'r' || t === 'q' ? 'sa ' : 'son ') + PIECE_FR[t];
/** SAN with French piece letters (R roi, D dame, T tour, F fou, C cavalier). */
export const frSan = (san: string) => san.replace(/[KQRBN]/g, (c) => ({ K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' })[c]!);
const points = (n: number) => `${n} point${n > 1 ? 's' : ''}`;
const CENTER = ['d4', 'd5', 'e4', 'e5'].map(squareIndex);

/** Net material for the side to move in `fen` after following the engine line, measured at a quiet point. */
export function lineMaterial(fen: string, sans: string[], max = 6): number {
  let pos = parseFen(fen), balance = 0, settled = 0;
  const me = pos.turn;
  for (const [i, san] of sans.slice(0, max + 1).entries()) {
    const m = fromSan(pos, san);
    if (!m) break;
    const gain = (m.captured ? VALUE[typeOf(m.captured)] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0);
    balance += pos.turn === me ? gain : -gain;
    pos = makeMove(pos, m);
    if (!m.captured && !m.promotion) settled = balance; // a quiet move closes the exchange
  }
  return settled;
}

/** Enemy pieces the moved piece now attacks that are worth more than it, or are undefended. */
export function newTargets(after: Position, square: number, mover: Color): PieceType[] {
  const me = typeOf(after.board[square]), out: PieceType[] = [];
  after.board.forEach((p, i) => {
    if (!p || colorOf(p) === mover || typeOf(p) === 'p' || !attackers(after.board, i, mover).includes(square)) return;
    const t = typeOf(p), defended = attackers(after.board, i, colorOf(p)).length > 0;
    if (t === 'k' || VALUE[t] > VALUE[me] || !defended) out.push(t);
  });
  return out;
}

export function hanging(after: Position): { square: number; type: PieceType; loss: number } | null {
  let worst: { square: number; type: PieceType; loss: number } | null = null;
  after.board.forEach((p, square) => {
    if (!p || colorOf(p) === after.turn || typeOf(p) === 'k') return;
    const loss = exchangeGain(after, square);
    if (loss > 0 && (!worst || loss > worst.loss)) worst = { square, type: typeOf(p), loss };
  });
  return worst;
}

const pawnFiles = (p: Position, c: Color) => p.board.flatMap((x, i) => (x && typeOf(x) === 'p' && colorOf(x) === c ? [i % 8] : []));
const weakPawns = (p: Position, c: Color) => {
  const files = pawnFiles(p, c);
  return { doubled: files.length - new Set(files).size, isolated: files.filter((f) => !files.includes(f - 1) && !files.includes(f + 1)).length };
};

export function ideas(pos: Position, m: Move, ply: number): string[] {
  const after = makeMove(pos, m), me = pos.turn, t = typeOf(m.piece), out: string[] = [];
  if (inCheck(after)) out.push('donne échec au roi adverse');
  if (m.captured) out.push(`prend ${article(typeOf(m.captured))} en ${squareName(m.to)}`);
  const targets = newTargets(after, m.to, me).filter((x) => x !== 'k');
  if (targets.length >= 2) out.push(`attaque deux cibles à la fois (${targets.slice(0, 2).map(article).join(' et ')})`);
  else if (targets.length === 1) out.push(`met la pression sur ${article(targets[0])} adverse`);
  if (m.flag === 'castle') out.push('met ton roi à l’abri et active une tour');
  if (m.promotion) out.push(`transforme un pion en ${PIECE_FR[m.promotion]}`);
  if (ply <= 24 && (t === 'n' || t === 'b') && m.from >> 3 === (me === 'w' ? 7 : 0)) out.push(`développe ton ${PIECE_FR[t]}`);
  if (ply <= 24 && (CENTER.includes(m.to) && t === 'p' || t !== 'k' && CENTER.some((s) => attackers(after.board, s, me).includes(m.to)))) out.push('agit sur le centre');
  return out;
}

export interface Explanation {
  mood: Mood; headline: string; simple: string; strategic: string[]; expert: string[];
  advice: string; marks: { square: number; color: string }[];
}

const HEAD: Record<Category, [Mood, string, string]> = {
  brilliant: ['proud', 'Brillant ! Un sacrifice que Stockfish approuve.', 'Coup brillant.'],
  great: ['happy', 'Très bien joué ! C’était le coup à trouver.', 'Très bon coup de l’adversaire.'],
  best: ['happy', 'Bien joué ! Tu as trouvé le meilleur coup.', 'Ton adversaire joue le meilleur coup.'],
  excellent: ['happy', 'Excellent coup.', 'Excellent coup adverse.'],
  good: ['neutral', 'Un bon coup, solide.', 'Un coup correct de l’adversaire.'],
  inaccuracy: ['teacher', 'Petite imprécision.', 'Ton adversaire est imprécis.'],
  mistake: ['surprised', 'Oups, c’est une erreur.', 'Ton adversaire se trompe.'],
  blunder: ['sad', 'Aïe ! Grosse gaffe.', 'Ton adversaire fait une gaffe : à toi d’en profiter !'],
};
const zone = (w: number) => (w >= 80 ? 'gagnante' : w >= 62 ? 'favorable' : w > 38 ? 'équilibrée' : w > 20 ? 'difficile' : 'perdante');

export function explain(move: AnalyzedMove, mine: boolean): Explanation {
  const pos = parseFen(move.fenBefore), played = fromUci(pos, move.uci)!, after = makeMove(pos, played);
  const best = fromUci(pos, move.bestUci);
  const bad = move.category === 'inaccuracy' || move.category === 'mistake' || move.category === 'blunder';
  const [mood, forMe, forThem] = HEAD[move.category];
  const who = mine ? 'tu' : 'il';
  const pov = (w: number) => (move.color === 'w' ? w : 100 - w);
  const winBefore = pov(move.winBefore), winAfter = pov(move.winAfter);
  const san = frSan(move.san), bestSan = frSan(move.bestSan);
  const mateAllowed = move.after.mate !== undefined && (move.after.mate > 0) !== (move.color === 'w');
  const hung = bad ? hanging(after) : null;
  const reply = move.replyPv ?? [];
  const taken = played.captured ? VALUE[typeOf(played.captured)] : 0;
  const replyLoss = bad && reply.length ? lineMaterial(move.fenAfter, reply) - taken : 0;
  const bestGain = bad ? lineMaterial(move.fenBefore, move.pv) - taken : 0;
  const played_ = ideas(pos, played, move.ply);
  const bestIdeas = best && move.bestUci !== move.uci ? ideas(pos, best, move.ply) : [];
  const marks: Explanation['marks'] = [];

  let why: string, advice: string;
  if (!bad) {
    const facts = played_.slice(0, 2).join(' et ');
    why = facts ? `${san} ${facts}.` : move.category === 'best' || move.category === 'great' ? `${san} est le premier choix de Stockfish dans cette position.` : `${san} garde une position ${zone(winAfter)}.`;
    if (!mine) why = why.replace('ton roi', 'son roi').replace('développe ton', 'développe un');
    advice = move.category === 'good' ? `Il y avait un peu mieux : ${bestSan}. Compare les deux idées.` : 'Continue comme ça : avant chaque coup, cherche les échecs, les captures et les menaces.';
  } else if (mateAllowed) {
    why = `${san} permet un mat en ${Math.abs(move.after.mate!)}.`;
    advice = 'Avant de jouer, vérifie tous les échecs que l’adversaire pourra donner ensuite.';
  } else if (move.missedMate) {
    why = `Il y avait un mat forcé commençant par ${bestSan}, et ${who} ${mine ? 'joues' : 'joue'} ${san}.`;
    advice = 'Quand le roi adverse est exposé, examine d’abord tous les échecs.';
  } else if (hung && hung.loss - taken >= 2) {
    why = `Après ${san}, ${yours(hung.type, mine)} en ${squareName(hung.square)} peut être pris avec un gain de ${points(hung.loss)} pour ${mine ? 'ton adversaire' : 'toi'}.`;
    marks.push({ square: hung.square, color: '#f43f5e' });
    advice = 'Avant de jouer, regarde chaque pièce attaquée et compte ses défenseurs.';
  } else if (replyLoss >= 2) {
    why = `La suite ${reply.slice(0, 4).map(frSan).join(' ')} coûte environ ${points(replyLoss)} de matériel.`;
    advice = 'Calcule la meilleure réponse adverse, coup par coup, avant de te décider.';
  } else if (bestGain >= 2) {
    why = `Occasion manquée : avec ${bestSan}, la variante de Stockfish gagne environ ${points(bestGain)} de matériel.`;
    advice = 'Cherche les captures et les attaques doubles à chaque coup.';
  } else {
    why = `${san} laisse filer une partie de l’avantage : la position passe de ${zone(winBefore)} à ${zone(winAfter)}.`;
    if (zone(winBefore) === zone(winAfter)) why = `${san} est moins précis que ${bestSan}, même si la position reste ${zone(winAfter)}.`;
    advice = bestIdeas.length ? `Préfère ${bestSan}, qui ${bestIdeas[0]}.` : 'Demande-toi quelle pièce est la moins active et ce que veut l’adversaire.';
  }
  if (bad && best) marks.push({ square: best.to, color: '#34d399' });

  const strategic = [
    `Évaluation : position ${zone(winBefore)} avant, ${zone(winAfter)} après (chances de gain ${Math.round(winBefore)} % → ${Math.round(winAfter)} %).`,
  ];
  if (move.bestUci !== move.uci) strategic.push(`Meilleur coup : ${bestSan}${bestIdeas.length ? `, qui ${bestIdeas.slice(0, 2).join(' et ')}` : ''}.`);
  if (move.pv.length > 1) strategic.push(`Plan proposé par Stockfish : ${move.pv.slice(0, 5).map(frSan).join(' ')}.`);
  if (bad && reply.length) strategic.push(`Réponse attendue après ton coup : ${reply.slice(0, 4).map(frSan).join(' ')}.`.replace('ton coup', mine ? 'ton coup' : 'ce coup'));
  const a = weakPawns(pos, move.color), b = weakPawns(after, move.color);
  if (b.doubled > a.doubled) strategic.push('Structure : ce coup crée des pions doublés.');
  if (b.isolated > a.isolated) strategic.push('Structure : ce coup crée un pion isolé, plus difficile à défendre.');

  const expert = [
    `Perte : ${move.cpLoss} centipions. Précision du coup : ${Math.round(move.accuracy)} %.`,
    `Meilleure ligne : ${move.pv.map(frSan).join(' ') || '—'}`,
    `Deuxième choix : ${move.altPv.map(frSan).join(' ') || '—'}`,
  ];
  if (reply.length) expert.push(`Après le coup joué : ${reply.map(frSan).join(' ')}`);

  return { mood, headline: mine ? forMe : forThem, simple: why, strategic, expert, advice, marks };
}
