/**
 * Neuille's answers. Her own classifier (brain.ts) reads the question, the conversation memory (`Ctx`, saved with each
 * answer) gives it its subject, and the answer is computed from Stockfish, the board and the player's games.
 * No language model and nothing to download: what she cannot compute or was not taught, she says so.
 */
import { formatScore, terminal, toEvaluated, winChance, type AnalyzedMove } from '../analysis/analyze';
import { KIND_FR, difficulty, kinds, why } from '../analysis/diagnose';
import { PIECE_FR, explain, frSan, ideas } from '../analysis/explain';
import { mateNote } from '../analysis/mate';
import { colorOf, fromSan, fromUci, legalMoves, lineToSan, makeMove, parseFen, squareName, toFen, toSan, toUci, typeOf, type PieceType } from '../chess/chess';
import type { Level } from '../prefs';
import { coach } from '../stats/coach';
import { fmt, openings, record } from '../stats/stats';
import { weaknesses } from '../stats/weaknesses';
import { classify, type Intent } from './brain';
import { core, resolve } from './dialog';
import { outside } from './domain';
import type { Command, Views } from './bus';
import { lessonById, lessonFor, type Demo, type Lesson } from './knowledge';
import { flip, king, loose, material, pawns, plan } from './look';
import { findMove } from './move';
import { OPENINGS, openingFor, recognise, type Opening } from './openings';
import { normalize } from './text';
import { compareRecent, runTool, safe, statsOf, type Action } from './tools';

/** What the conversation is about, carried from answer to answer. */
export interface Ctx {
  intent?: Intent | 'lesson' | 'offtopic';
  lesson?: string;
  /** Side the answer looked from. */
  color?: 'w' | 'b';
  /** Screen the answer was about: a move number in a given game. */
  gameId?: string; ply?: number;
  /** Position the moves below are played from, and the move last discussed. */
  fen?: string; uci?: string;
  mate?: { fen: string; sans: string[]; ply: number; n?: number };
  /** Longer and plainer versions of the last answer, and what "montre" should do. */
  more?: string; simple?: string; offer?: Command;
  /** The kind of piece being talked about as a capture. */
  target?: PieceType;
  /** The last piece named, and how many times "encore" has been asked about the same thing. */
  piece?: string; times?: number;
  /** Last explanation, kept to repeat it another way. */
  said?: string;
}
export interface Facts { text: string; actions: Action[]; known: boolean; ctx: Ctx; diagram?: Demo; chips?: string[]; auto?: Command; /** How the question was read, for the measures. */ read?: string; }
export interface Turn { role: 'user' | 'assistant'; text: string; ctx?: Ctx; }

const PIECES: Record<string, PieceType> = { pion: 'p', cavalier: 'n', fou: 'b', tour: 'r', dame: 'q', reine: 'q', roi: 'k' };
const CHESSY = /\b(echec|echecs|mat|pat|roi|dame|reine|tour|fou|cavalier|pion|piece|coup|jouer|joue|partie|ouverture|finale|gaffe|erreur|elo|stockfish|moteur|position|roque|fourchette|clouage|enfilade|defense|gambit|blanc|noir|blancs|noirs|echiquier|sacrifice|tactique|strategie|nulle|gagne|perds|perdu|menace|centre|puzzle|sicilienne|londres|italienne|espagnole|adversaire|victoire|defaite|blitz|bullet|rapid|chess|[a-h][1-8]|[cfdtr][a-h][1-8])\b/;
const OFF: [RegExp, string][] = [
  [/recette|crepe|gateau|cuisine|cuisiner|manger|pizza/, 'La cuisine, ce n’est pas vraiment mon domaine ! Par contre, je peux t’aider à préparer ta prochaine partie.'],
  [/math|equation|devoir|fraction|theoreme|integrale/, 'Je suis surtout spécialisée dans les échecs. On peut en revanche travailler le calcul de variantes ensemble !'],
  [/capitale|pays|geographie|histoire de|president|election/, 'Je suis spécialisée dans les échecs ! Mais je peux t’aider à préparer une partie ou à travailler tes ouvertures.'],
  [/meteo|quel temps fait|temperature|pluie/, 'La météo, je ne la connais pas. Une partie, en revanche, ça se joue par tous les temps !'],
  [/film|serie|musique|chanson|football|foot|jeu video|blague|voiture|telephone|amour|argent|bitcoin/, 'Ça sort de mon domaine : je ne connais que les échecs. On regarde une partie ou on travaille un thème ?'],
];
const MEANT: Partial<Record<Intent, string>> = { best: 'Quel est le meilleur coup ?', why: 'Pourquoi ce coup ?', threats: 'Quelle est la menace ?', plan: 'Quel plan adopter ?', mate: 'Est-ce qu’il y a un mat ?', hanging: 'Des pièces en prise ?', king: 'Mon roi est-il en sécurité ?', summary: 'Résume la partie', save: 'Je pouvais sauver la partie ?', material: 'Qui a plus de matériel ?', weak: 'Quelles sont mes faiblesses ?', stats: 'Mes statistiques', compare: 'Est-ce que je progresse ?', colorloss: 'Pourquoi je perds avec les noirs ?' };
const sideName = (c: 'w' | 'b') => (c === 'w' ? 'Blancs' : 'Noirs');
const num = (m: AnalyzedMove) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'}`;
const bad = (m: AnalyzedMove) => m.category === 'blunder' || m.category === 'mistake' || m.category === 'inaccuracy';
const povWin = (w: number, c: 'w' | 'b') => (c === 'w' ? w : 100 - w);
const FOLLOW: Intent[] = ['more', 'simpler', 'show', 'example', 'avoid', 'prev', 'next', 'otherside', 'matein', 'forcemate'];

/** A message may hold two questions: each is answered, the second knowing what the first was about. */
export async function compute(question: string, views: Views, level: Level, signal: AbortSignal, history: Turn[] = []): Promise<Facts> {
  const parts = question.split(/\?\s*(?=\S)(?<=\?\s*)|\s+et (?=(?:pourquoi|pk|comment|quel\w*|est[- ]ce|qui|combien|que|dois|mes|mon|ma|je (?:peux|dois|vais)) )/i).map((x) => x?.trim()).filter((x): x is string => !!x && x.length > 3);
  const asks = (x: string) => classify(x).score >= 0.4 || /\b(roi|dame|tour|fou|cavalier|pion|pi[eè]ce|menace|mat)\b/i.test(x);
  // "je voulais dire l'autre": the previous question again, read its second most likely way
  const asked = [...history].reverse().find((t) => t.role === 'user')?.text;
  if (asked && /\b(voulais|voulai|veux) dire\b.*\bautre\b|^(non )?(je parlais de )?l[’' ]autre$/i.test(question.trim())) {
    const { intent, second } = classify(asked), said = [...history].reverse().find((t) => t.ctx)?.ctx?.intent;
    const other = [intent, second].find((x) => x !== said && MEANT[x]);
    if (other) return verify(await one(MEANT[other]!, views, level, signal, history), views);
    return { text: 'D’accord : laquelle ? Dis-moi la pièce, le coup ou la couleur dont tu parlais.', actions: [], known: false, ctx: { ...[...history].reverse().find((t) => t.ctx)?.ctx }, read: 'unclear' };
  }
  if (parts.length < 2 || !parts.slice(0, 2).every(asks)) return verify(await one(question, views, level, signal, history), views);
  const a = await one(parts[0], views, level, signal, history);
  const b = await one(parts[1], views, level, signal, [...history, { role: 'user', text: parts[0] }, { role: 'assistant', text: a.text, ctx: a.ctx }]);
  return verify({ ...b, text: a.text === b.text ? a.text : `${a.text}\n\n${b.text}`, actions: [...a.actions, ...b.actions.filter((x) => !a.actions.some((y) => y.label === x.label))], known: a.known || b.known, diagram: b.diagram ?? a.diagram }, views);
}

/** Last check: nothing is offered on the board that cannot be played in the position it is meant for. */
function verify(f: Facts, views: Views): Facts {
  const review = views.review;
  if (!review) return f;
  const legalAt = (c: Command) => {
    if (c.kind !== 'show' || !c.arrows.length) return true;
    const fen = c.ply === review.ply ? review.fen : c.ply ? review.moves[c.ply - 1]?.fenAfter : review.moves[0]?.fenBefore;
    // the first arrow is a move of that position; further ones may illustrate the reply
    return !fen || !!fromUci(parseFen(fen), c.arrows[0]) || !!fromUci({ ...parseFen(fen), turn: flip(parseFen(fen).turn), ep: -1 }, c.arrows[0]);
  };
  const actions = f.actions.filter((a) => !('command' in a) || legalAt(a.command));
  const auto = f.auto && legalAt(f.auto) ? f.auto : undefined;
  return { ...f, actions, auto };
}

async function one(question: string, views: Views, level: Level, signal: AbortSignal, history: Turn[] = []): Promise<Facts> {
  const { app, review, exercise } = views;
  const past: Ctx = [...history].reverse().find((t) => t.role === 'assistant' && t.ctx)?.ctx ?? {};
  const q = normalize(question);
  let { intent, score, second, third } = classify(question);
  const first = intent, confidence = score;
  const games = app?.games ?? [], analyzed = app?.analyzed ?? [];
  const actions: Action[] = [];
  let via: string | undefined;
  // the memory is passed on; what only described the previous answer is dropped
  const ctx: Ctx = { ...past, more: undefined, simple: undefined, offer: undefined, said: undefined };
  const add = async (name: string, args: Record<string, unknown>) => { const r = await runTool({ name, args }, { views, signal }); if (r.action) actions.push(r.action); return r.result as any; };
  const say = (text: string, extra: Partial<Facts> & Partial<Pick<Ctx, 'more' | 'simple' | 'offer'>> = {}): Facts => {
    const { more, simple, offer, ...rest } = extra;
    Object.assign(ctx, { more, simple, offer, said: text });
    if (!('known' in extra) && !ctx.intent) ctx.intent = intent;
    const chips = rest.chips ?? [more ? 'Explique davantage' : '', simple ? 'Plus simplement' : '', offer ? 'Montre-moi' : ''].filter(Boolean);
    // when the reading of the question is shaky, the other likely meanings are one tap away
    if (confidence < 0.45 && review) for (const other of [first, second]) { const label = other && other !== intent ? MEANT[other] : undefined; if (label && !chips.includes(label)) chips.push(label); }
    return { text, actions, known: true, ctx, read: via ?? (score >= 0.3 ? intent : 'unclear'), ...rest, chips: chips.length ? chips : undefined };
  };
  const unsure = (text: string): Facts => ({ text, actions, known: false, ctx: { ...past }, read: /spécialisée/.test(text) ? 'offtopic' : 'unclear' });
  const show = (ply: number, arrows: string[], squares?: string[]): Command => ({ kind: 'show', ply, arrows, squares });

  const word = q.match(/\b(pion|cavalier|fou|tour|dame|reine|roi)\b/)?.[1];
  const piece = word ? PIECES[word] : undefined;
  // "e4" is not in the word list: look for moves in what was typed
  const written = /\b([RDTFCKQBN]?[a-h]?x?[a-h][1-8]|O-O(-O)?)\b/.test(question);

  // ---- outside chess
  const off = OFF.find(([r]) => r.test(q));
  const talk = resolve(q, { aspect: past.intent, piece: past.piece, color: past.color, lesson: past.lesson });
  if (!talk && off && !/\b(echecs?|partie|coup|position|pion|cavalier|roi|dame|fou|ouverture|finale|variante|piece|prendre|gratuit)/.test(q)) { ctx.intent = 'offtopic'; return { text: off[1], actions, known: false, ctx, read: 'offtopic' }; }

  const redirect = (): Facts => ({ text: 'Ce n’est pas vraiment mon domaine ! Je suis spécialisée dans les échecs. Mais je peux t’aider à préparer une partie ou à travailler une tactique.', actions, known: false, ctx: { ...past }, read: 'offtopic' });
  const chessy = CHESSY.test(q) || written;
  const anchored = chessy || !!lessonFor(q) || !!openingFor(q);
  if (!talk && outside(q, anchored, intent === 'offtopic')) { ctx.intent = 'offtopic'; return redirect(); }
  if (intent === 'offtopic') {
    if (!talk && !anchored && score >= 0.5) return redirect();
    intent = second; score = Math.min(score, 0.3);
  }

  // "montre-moi les autres" after a move: the other candidate moves, side by side on the board
  if (/\b(les autres|les voir|les deux|les montrer)\b/.test(q) && ['best', 'whatif', 'whybest'].includes(past.intent ?? '') && past.fen && app?.search && review) {
    const r = await app.search(past.fen, signal), firsts = r.lines.map((l) => l.pv[0]).filter(Boolean).slice(0, 3);
    if (firsts.length > 1) {
      const at = review.moves.findIndex((m) => m.fenBefore === past.fen), offer = show(at < 0 ? review.ply : at, firsts);
      ctx.intent = past.intent;
      actions.push({ label: 'Voir les coups', command: offer });
      return say(`Les coups que Stockfish met en tête : ${firsts.map((u) => frSan(lineToSan(past.fen!, [u], 1)[0])).join(', ')}.`, { offer, auto: offer });
    }
  }
  if (talk?.again) {
    ctx.times = (past.times ?? 0) + 1;
    const l = lessonById(past.lesson);
    ctx.intent = past.intent;
    if (past.intent === 'lesson' && l) return l.demo ? say(`Un exemple — ${l.title.toLowerCase()} : ${l.demo.caption}`, { diagram: l.demo }) : say(`${l.more}${l.avoid ? `\n${l.avoid}` : ''}`);
    if ((past.intent === 'best' || past.intent === 'whatif' || past.intent === 'whybest') && past.fen && app?.search && review) {
      const r = await app.search(past.fen, signal), line = r.lines[ctx.times]?.pv;
      if (!line?.length) return say('Stockfish ne me donne pas d’autre coup à te proposer ici avec ce niveau d’analyse.');
      const at = review.moves.findIndex((m) => m.fenBefore === past.fen), offer = show(at < 0 ? review.ply : at, [line[0]]);
      actions.push({ label: 'Voir cet autre coup', command: offer });
      return say(`Autre possibilité : ${frSan(lineToSan(past.fen, line, 1)[0])}. La suite : ${lineToSan(past.fen, line, 5).slice(1).map(frSan).join(' ') || '—'}.`, { offer });
    }
    if (past.intent !== 'hint') intent = 'more';
    else intent = 'hint';
  }
  if (talk?.doubt) {
    ctx.intent = past.intent;
    if (past.fen && past.uci && app?.search) {
      const r = await app.search(past.fen, signal), pos = parseFen(past.fen), m = fromUci(pos, past.uci);
      const top = lineToSan(past.fen, r.lines[0]?.pv ?? [], 4);
      if (m && top.length) return say(`Je viens de revérifier avec Stockfish (profondeur ${r.depth}) : ${r.lines[0].pv[0] === past.uci ? `il confirme ${frSan(toSan(pos, m))}` : `son premier choix est ${frSan(top[0])}`}. La suite : ${top.map(frSan).join(' ')}.`);
    }
    return say(past.said ? `Je ne peux le vérifier que sur une position. Ce que j’ai dit : ${past.said.split(/(?<=[.!?])\s/)[0]}` : 'Montre-moi la position et je vérifie avec Stockfish.');
  }
  // ---- short follow-ups take their subject from the conversation
  const words = q.split(' ').length;
  // "montre-moi la menace" is about the threat: what is to be shown decides, not the word "montre"
  const wanted = q.match(/^(?:montre|fais voir|affiche)(?: moi)? (.{4,})$/)?.[1];
  if (wanted && !/^(ca|le|la|sur|un peu|l echiquier)\b( |$)(?!menace|meilleur|mat)|sur (l echiquier|le plateau)$/.test(wanted)) {
    if (/menace/.test(wanted)) intent = 'threats', score = 1;
    else if (/meilleur|bon coup/.test(wanted)) intent = 'best', score = 1;
    else { const inner = classify(wanted); if (inner.score >= 0.4 && inner.intent !== 'show') intent = inner.intent, score = inner.score; }
  }
  if (q === 'pourquoi' || q === 'et pourquoi' || q === 'mais pourquoi') intent = 'more', score = 1;
  if (/^(comment ca|c est a dire|hein|quoi)$/.test(q)) intent = 'simpler', score = 1;
  if (/^(montre|montre moi|fais voir|vas y|oui montre|oui)$/.test(q)) intent = 'show', score = 1;
  if (piece && /pourquoi pas|et (la|le|ma|mon|avec)\b|si je joue (la|le|ma|mon)\b|plutot/.test(q) && !written && !lessonFor(q)) intent = 'whatif', score = 1;
  if (/pourquoi pas lui|pourquoi lui/.test(q)) intent = 'whybest', score = 1;
  if (/pourquoi.*(moteur|stockfish|ordi)/.test(q)) intent = 'whybest', score = 1;
  if (/\bmat\b/.test(q) && /en combien|combien de coups/.test(q) || q === 'en combien de coups' || q === 'en combien') intent = 'matein', score = 1;
  if (/(forcer|faire|donner) (le )?mat|le forcer/.test(q) && past.mate) intent = 'forcemate', score = 1;

  if (/(pourquoi|je vais|je suis en train de).*\b(perd|perds|perdre|mal)\b.*\b(ici|la|position)\b|\bje (perds|suis mal) (ici|la)\b/.test(q) && review) intent = 'why', score = 1;
  // "et après il fait quoi ?" goes on from the move just discussed
  const after = !written && /\b(apres|ensuite)\b/.test(q) && /\b(il|on|je|ca|adversaire|fait|joue|repond|passe)\b/.test(q) && !!past.uci && !!past.fen;
  // "et si je prends son fou", then "non, avec le cavalier"
  const eaten = q.match(/\b(?:prend\w*|mange\w*|captur\w*|piqu\w*) (?:son|sa|le|la|un|une|ses) (pion|cavalier|fou|tour|dame)\b/)?.[1];
  const withPiece = q.match(/\bavec (?:le|la|mon|ma|un|une)? ?(pion|cavalier|fou|tour|dame|roi)\b/)?.[1];
  const retry = !eaten && !!withPiece && !!past.target && words <= 6;
  if (after || eaten || retry) intent = 'whatif', score = 1;

  if (talk?.intent) {
    intent = talk.intent; score = 1;
    if (talk.color) ctx.color = talk.color === 'other' ? flip(past.color ?? review?.game.color ?? 'w') : talk.color;
  }
  let lesson: Lesson | undefined = talk?.intent && !/^et\b/.test(q) ? undefined : lessonFor(q);
  const named_piece = talk?.piece ?? word;
  if (named_piece) ctx.piece = named_piece;
  const asksLesson = /comment|quoi|explique|c est|qu est|definition|apprend|sert|fonctionne|regle|parle|difference|peut on|quand|travailler|combien de temps/.test(q) || words <= 3;
  const mine = /\b(mes|mon|ma|je|j ai)\b/.test(q) && !/comment (je |me )?(travaill|progress|gere|analys|reduire|mieux|sortir|choisir|eviter|mater|defendre|fais)|combien de temps|je (devrais|dois)|peut on/.test(q);
  const aboutScreen = /ce coup|cette partie|cette position|ici|la position|mon dernier/.test(q);
  const teach = (l: Lesson) => {
    via = 'learn';
    Object.assign(ctx, { intent: 'lesson', lesson: l.id });
    const full = `${l.title}. ${l.short}`;
    return say(level === 'expert' ? `${full} ${l.more}` : `${full}\n${l.more}`, {
      diagram: l.demo, simple: l.simple ?? l.short,
      chips: [l.demo ? '' : 'Montre un exemple', l.avoid ? 'Comment l’éviter ?' : '', 'Plus simplement'].filter(Boolean),
    });
  };

  // ---- follow-ups
  if (score >= 0.42 && FOLLOW.includes(intent)) {
    const l = lessonById(past.lesson);
    if (intent === 'avoid' && (past.intent === 'lesson' && l)) { ctx.intent = 'lesson'; return say(l.avoid ?? `Contre ce thème : ${l.more}`); }
    if (intent === 'example' && !lesson) {
      if (l?.demo) return say(`Exemple — ${l.title.toLowerCase()} : ${l.demo.caption}`, { diagram: l.demo });
      if (l) return say(`Je n’ai pas de position d’exemple pour ce thème. ${l.more}`);
    }
    if (intent === 'simpler') {
      if (past.simple) return say(`En plus simple : ${past.simple}`, { offer: past.offer, more: past.more });
      if (past.said) return say(`En clair : ${past.said.split(/(?<=[.!?])\s/)[0]}`, { offer: past.offer });
    }
    if (intent === 'more') {
      if (past.more) return say(past.more, { offer: past.offer, simple: past.simple });
      if (past.intent === 'lesson' && l) return say(`${l.more}${l.avoid ? `\n${l.avoid}` : ''}`, { diagram: l.demo });
      if (past.intent === 'best') intent = 'whybest';
      else if (review) intent = 'why';
    }
    if (intent === 'show') {
      if (past.offer) return say('Regarde l’échiquier.', { auto: past.offer, offer: past.offer });
      if (past.intent === 'lesson' && l?.demo) return say(l.demo.caption, { diagram: l.demo });
      if (lesson?.demo) return teach(lesson);
      if (/dernieres parties|mes parties/.test(q)) intent = 'recent';
      else if (review) intent = 'best';
    }
    if ((intent === 'prev' || intent === 'next') && review) {
      const ply = Math.max(1, Math.min(review.moves.length, review.ply + (intent === 'prev' ? -1 : 1)));
      const m = review.moves[ply - 1], info = explain(m, m.color === review.game.color);
      Object.assign(ctx, { intent: 'why', gameId: review.game.id, ply, fen: m.fenBefore, uci: m.uci });
      return say(`${num(m)} ${frSan(m.san)} : ${info.headline} ${info.simple}`, { auto: { kind: 'goto', ply }, simple: info.simple, more: info.strategic.concat(info.expert).join('\n') || why(m) });
    }
    if (intent === 'otherside') {
      const c = /noir/.test(q) ? 'b' : /blanc/.test(q) ? 'w' : flip(past.color ?? review?.game.color ?? 'w');
      ctx.color = c;
      intent = past.intent && !['lesson', 'offtopic', 'more', 'simpler', 'otherside', 'greet', 'thanks'].includes(past.intent) ? (past.intent as Intent) : review ? 'plan' : 'stats';
      if (!review) lesson = undefined;
    }
    // nothing earlier to lean on: the move on screen is the subject
    if (review?.ply && !past.intent && ['more', 'simpler', 'show', 'example', 'avoid'].includes(intent)) intent = 'why';
    if (intent === 'matein' && !past.mate) intent = 'mate';
    if (intent === 'forcemate' && !past.mate) intent = 'mate';
    score = 1;
  }
  // a shaky reading with a game open leans towards a meaning that is about the game
  if (score < 0.3 && review && !lesson) { const fit = [intent, second, third].find((x) => MEANT[x]); if (fit) intent = fit; }
  const sure = score >= 0.22;
  const is = (...names: Intent[]) => sure && names.includes(intent);
  ctx.intent = sure ? intent : undefined;
  if (!talk?.color && /noir/.test(q) !== /blanc/.test(q) && !/roi noir|roi blanc/.test(q)) ctx.color = /noir/.test(q) ? 'b' : 'w';
  else if (!talk && !FOLLOW.includes(classify(question).intent)) ctx.color = undefined;

  if (is('greet') && words <= 4) return say(review ? 'Salut ! Je regarde la position avec toi. Demande-moi le meilleur coup, les menaces ou un plan.' : 'Salut ! On regarde tes parties, ou tu veux apprendre quelque chose ?');
  if (is('thanks') && words <= 5) return say('Avec plaisir. On continue ?');
  if (is('help')) return say('Je suis l’IA d’échecs de NeuilleChess, écrite pour ce site : rien à installer, aucune limite.\n• Sur une partie : « pk c’est une gaffe ? », « et si je joue Cf3 ? », « j’avais un mat ? », « quel plan ? »\n• Sur tes parties : « pourquoi je stagne ? », « avec les noirs ? »\n• Pour apprendre : règles, tactique, stratégie, ouvertures, finales.');

  if (views.playing && !review && !lesson && (is('best', 'why', 'threats', 'plan', 'whatif', 'mate', 'hanging', 'win') || written)) {
    return say('Défi RetroChess en cours : je ne donne aucune aide pour la solution. Le bouton « Indice » du défi propose un coup, et « Voir une solution » montre un chemin complet.');
  }

  if (exercise && !exercise.solved && (is('hint', 'why', 'best', 'whatif', 'more', 'mate', 'show', 'win', 'forcemate') || /indice|exercice|solution|marche/.test(q) || (past.intent === 'hint' && words <= 4))) {
    via = ctx.intent = 'hint';
    const first = `Thème : ${exercise.theme}. Regarde d’abord les échecs, les captures et les menaces.`;
    if (/solution|reponse/.test(q)) return say('Le bouton « Voir la solution » te la montre quand tu veux. Avant, je te propose un indice : ' + first);
    const again = exercise.wrong || exercise.hints || past.intent === 'hint';
    const hint = again ? `${first} La pièce à jouer est ton ${exercise.piece}.` : first;
    return say(exercise.wrong ? `${hint} Pour ton essai raté, demande-toi quelle réponse adverse est la plus gênante.` : hint, { chips: ['Un autre indice'] });
  }

  // ---- openings by name, choosing one
  const named: Opening | undefined = openingFor(q);
  if (named && !aboutScreen && !/mes |mon taux|je perds/.test(q)) {
    ctx.intent = 'opening';
    let pos = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), last = '';
    for (const san of named.moves.split(' ')) { const m = fromSan(pos, san)!; last = toUci(m); pos = makeMove(pos, m); }
    const line = named.moves.split(' ').map((m, i) => `${i % 2 ? '' : `${i / 2 + 1}.`}${frSan(m)}`).join(' ');
    return say(`${named.name[0].toUpperCase()}${named.name.slice(1)} (${line}). ${named.idea}`, {
      diagram: { fen: toFen(pos), arrows: [last], caption: line },
      more: `Plan des Blancs : ${named.white}\nPlan des Noirs : ${named.black}${named.trap ? `\nPiège : ${named.trap}` : ''}`,
      simple: named.idea,
    });
  }
  if (is('chooseopening') && (!mine || /apprendre|conseill|devrais/.test(q))) {
    const color = /contre (e4|d4)|noir/.test(q) ? 'b' : /blanc/.test(q) ? 'w' : undefined;
    const style = /attaqu|agressi/.test(q) ? 'attaque' : /solide|sur|debut/.test(q) ? 'solide' : undefined;
    let list = OPENINGS.filter((o) => (!color || o.side === color) && (!style || o.style === style));
    if (/contre e4/.test(q)) list = list.filter((o) => o.moves.startsWith('e4'));
    if (/contre d4/.test(q)) list = list.filter((o) => o.moves.startsWith('d4'));
    if (!style && !color) list = OPENINGS.filter((o) => ['la partie italienne', 'la défense Caro-Kann', 'la défense slave'].includes(o.name));
    return say(`Je te propose :\n${list.slice(0, 3).map((o) => `• ${o.name} — ${o.idea}`).join('\n')}\nChoisis-en une par couleur et garde-la un mois. Demande-moi son nom pour voir le plan.`);
  }

  // ---- lessons
  if (lesson && !aboutScreen && !mine && !(is('opening', 'chooseopening') && /quelles?|surtout|lesquelles/.test(q)) && (asksLesson || intent === 'learn' || !sure) && !(review && is('best', 'mate', 'threats', 'why', 'blunder'))) return teach(lesson);

  // ---- the player's games
  const needGames = () => unsure('Charge d’abord tes parties : je ne réponds sur toi qu’à partir de vraies parties.');
  const color = ctx.color;
  const speed = q.match(/bullet|blitz|rapid|daily/)?.[0];
  const filtered = () => games.filter((g) => (!color || g.color === color) && (!speed || g.timeClass === speed));
  const gameLink = (g: (typeof games)[number], label: string, ply = 0) => { if (app?.username) actions.push({ label, hash: `#/${encodeURIComponent(app.username)}/review/${encodeURIComponent(g.id)}/${ply}` }); };
  const openingLines = (list: typeof games, worst: boolean) => {
    const o = openings(list, analyzed).filter((x) => x.total >= 2).sort(worst ? (a, b) => (a.score ?? 100) - (b.score ?? 100) || b.total - a.total : (a, b) => b.total - a.total).slice(0, 4);
    return o.map((x) => `• ${x.name} : ${x.total} parties, ${x.win} victoires, ${x.loss} défaites`).join('\n');
  };

  if (is('colorloss', 'stats') && /perd|mal|nul/.test(q) && ctx.color) intent = 'colorloss';
  if (is('opening') && (!review || /\bmes\b|je |plus|perds|surtout/.test(q))) {
    if (!games.length) return needGames();
    const worst = /perd|perds|mal|surtout|pire/.test(q) || past.intent === 'colorloss' || past.intent === 'recent';
    const c = ctx.color ?? (past.intent === 'colorloss' || past.intent === 'recent' ? past.color : undefined);
    ctx.color = c;
    const list = games.filter((g) => !c || g.color === c);
    await add('page', { nom: 'openings' });
    const lines = openingLines(list, worst);
    return say(lines ? `${worst ? 'Là où tu marques le moins' : 'Tes ouvertures les plus jouées'}${c ? ` avec les ${sideName(c)}` : ''} :\n${lines}` : 'Pas encore assez de parties dans une même ouverture pour comparer.');
  }
  if (is('colorloss')) {
    if (!games.length) return needGames();
    const c = ctx.color ?? 'b';
    ctx.color = c;
    const list = games.filter((g) => g.color === c), r = record(list), o = record(games.filter((g) => g.color !== c)), s = statsOf(list, analyzed);
    const lines = openingLines(list, true);
    const lost = list.filter((g) => g.result === 'loss').slice(0, 2);
    for (const g of lost) gameLink(g, `Défaite contre ${safe(g.opponent)}`);
    return say(`Avec les ${sideName(c)} : ${r.win} victoires, ${r.draw} nulles, ${r.loss} défaites sur ${r.total} (${fmt(r.winRate, ' %', 0)} gagnées, contre ${fmt(o.winRate, ' %', 0)} avec les ${sideName(flip(c))}).${lines ? `\nOù ça coince :\n${lines}` : ''}`, { more: `Précision avec les ${sideName(c)} : ${s.precision} sur ${s.parties_analysees} parties analysées. Gaffes et erreurs : ${s.gaffes_et_erreurs}.`, chips: ['Montre mes dernières parties', 'Explique davantage'] });
  }
  if (is('recent')) {
    if (talk?.result) ctx.color = past.color;
    if (!games.length) return needGames();
    const c = ctx.color ?? (past.intent === 'colorloss' || past.intent === 'opening' ? past.color : undefined);
    const result = talk?.result ?? (/victoire|gagne/.test(q) ? 'win' : /defaite|perd/.test(q) || past.intent === 'colorloss' ? 'loss' : undefined);
    const list = games.filter((g) => (!c || g.color === c) && (!result || g.result === result)).slice(0, 4);
    ctx.color = c;
    for (const g of list) gameLink(g, `Ouvrir : ${safe(g.opponent)}`);
    return say(list.length ? `${result === 'loss' ? 'Tes dernières défaites' : result === 'win' ? 'Tes dernières victoires' : 'Tes dernières parties'}${c ? ` avec les ${sideName(c)}` : ''} :\n${list.map((g) => `• contre ${safe(g.opponent)} : ${g.result === 'win' ? 'gagnée' : g.result === 'loss' ? 'perdue' : 'nulle'}, ${g.opening || 'ouverture inconnue'}`).join('\n')}` : 'Aucune partie de ce type dans celles chargées.');
  }
  if (is('stagnate') || (is('weak') && !/fort/.test(q))) {
    if (!games.length) return needGames();
    const c = coach(games, analyzed), flaws = weaknesses(analyzed).slice(0, 3);
    await add('page', { nom: 'training' });
    for (const f of flaws.slice(0, 2)) { const e = f.examples[0], g = e && games.find((x) => x.id === e.gameId); if (g) gameLink(g, `Exemple : ${f.title}`, e.ply); }
    if (!c.weaknesses.length && !flaws.length) return say(`Pas encore assez de parties analysées (${analyzed.length}) pour te répondre sans inventer. Analyses-en quelques-unes, puis redemande-moi.`);
    const list = [...flaws.map((f) => `• ${f.title} : ${f.problem} (${f.hits} fois sur ${f.chances})`), ...c.weaknesses.slice(0, 3 - flaws.length).map((i) => `• ${i.title} : ${i.detail}`)].slice(0, 3);
    const trend = games.length > 5 ? `Ton classement est passé de ${games[games.length - 1].rating} à ${games[0].rating} sur les ${games.length} parties chargées.\n` : '';
    if (/objectif/.test(q)) return say(`Objectif pour tes 10 prochaines parties : corriger « ${flaws[0]?.title ?? c.weaknesses[0].title} ».`);
    return say(`${intent === 'stagnate' ? trend : ''}D’après ${analyzed.length} parties analysées :\n${list.join('\n')}`, { more: [...flaws.map((f) => `${f.title} : ${f.exercise}`), ...c.weaknesses.slice(0, 2).map((i) => i.exercise ?? i.detail)].join('\n') });
  }
  if (is('weak')) {
    if (!games.length) return needGames();
    const c = coach(games, analyzed);
    return say(c.strengths.length ? `Tes points forts :\n${c.strengths.map((i) => `• ${i.title} : ${i.detail}`).join('\n')}` : 'Pas encore assez de parties analysées pour l’affirmer.');
  }
  if (is('compare')) {
    if (!games.length) return needGames();
    const t = compareRecent(games, analyzed, Number(q.match(/\b\d{1,3}\b/)?.[0]) || 30);
    const row = (name: string, k: 'taux_victoire' | 'precision' | 'gaffes_et_erreurs' | 'tactiques_manquees', unit = '') => `• ${name} : ${t.recentes[k]}${unit} (avant : ${t.precedentes[k]}${unit})`;
    return say([`Tes ${t.recentes.parties} dernières parties contre les ${t.precedentes.parties} d’avant :`, row('Victoires', 'taux_victoire', ' %'), row('Précision', 'precision'), row('Erreurs et gaffes', 'gaffes_et_erreurs'), row('Tactiques manquées', 'tactiques_manquees'), `Parties analysées : ${t.recentes.parties_analysees} contre ${t.precedentes.parties_analysees}.`, t.note ?? ''].filter(Boolean).join('\n'));
  }
  if (is('week')) {
    if (!games.length) return needGames();
    const since = Date.now() / 1000 - 7 * 86400, week = games.filter((g) => g.endTime >= since), r = record(week), s = statsOf(week, analyzed);
    const top = coach(games, analyzed).weaknesses[0];
    await add('page', { nom: 'progress' });
    return say(week.length ? `Cette semaine : ${r.total} parties, ${r.win} victoires, ${r.draw} nulles, ${r.loss} défaites. Précision : ${s.precision} sur ${s.parties_analysees} parties analysées.${top ? `\nPriorité : ${top.title}. ${top.detail}` : ''}` : 'Aucune partie chargée sur les 7 derniers jours.');
  }
  if (is('stats') && (!review || /\bmes\b|\bmon\b|j ai/.test(q))) {
    if (!games.length) return needGames();
    const list = filtered(), s = statsOf(list, analyzed);
    const byClass = [...new Set(games.map((g) => g.timeClass))].map((t) => { const r = record(games.filter((g) => g.timeClass === t)); return `${t} : ${fmt(r.winRate, ' %', 0)} sur ${r.total}`; }).join(', ');
    return say(`Sur ${s.parties} parties${speed ? ` en ${speed}` : ''}${color ? ` avec les ${sideName(color)}` : ''} : ${s.victoires} victoires, ${s.nulles} nulles, ${s.defaites} défaites (${s.taux_victoire} %). Classement actuel : ${games[0].rating}. Précision : ${s.precision} sur ${s.parties_analysees} analysées.`, { more: `Avec les Blancs : ${s.avec_blancs} %, avec les Noirs : ${s.avec_noirs} %.\nVictoires par cadence : ${byClass}.\nFinales gagnées : ${s.finales_gagnees} %.` });
  }

  // ---- the game on screen
  if (!review) {
    const board = exercise?.solved ? exercise.fen : undefined;
    if (exercise?.solved && exercise.solution && is('why', 'best', 'whybest', 'more')) return say(`La solution était ${frSan(exercise.solution.best)}. La suite : ${exercise.solution.line.slice(0, 6).map(frSan).join(' ')}.`);
    if (!board) {
      if (is('theory', 'players', 'drawings')) return unsure('Ouvre d’abord une partie : je regarderai ça dessus.');
      if (lesson) return teach(lesson);
      if (is('best', 'why', 'whybest', 'threats', 'plan', 'material', 'king', 'pawns', 'hanging', 'summary', 'similar', 'whatif', 'mate', 'blunder', 'save', 'lostpiece', 'badpiece', 'win', 'opening') || written) return unsure('Ouvre une partie et place-toi sur la position : je la lirai avec Stockfish.');
      if (CHESSY.test(q)) return unsure('Je ne suis pas sûre de comprendre. Tu parles d’une règle, d’une ouverture, ou de tes parties ?');
      return unsure('Là, je ne te suis pas : je suis spécialisée dans les échecs. Pose-moi une question sur une règle, un thème ou tes parties.');
    }
  }

  const engineOff = () => unsure('Je ne peux pas interroger Stockfish pour le moment.');
  if (review) {
    const { moves, ply, game } = review;
    const move = ply ? moves[ply - 1] : undefined;
    const me = game.color;
    const sameScreen = past.gameId === game.id && past.ply === ply;
    Object.assign(ctx, { gameId: game.id, ply });
    if (!sameScreen) Object.assign(ctx, { fen: undefined, uci: undefined, mate: past.gameId === game.id ? past.mate : undefined });
    const pastTense = /avais|aurais|c etait|j ai|pouvais|mieux|fallait|du jouer/.test(q);
    // "had I a better move?" looks before the selected move; "what now?" looks at the board as it is
    const base = sameScreen && past.fen && !/maintenant|apres/.test(q) ? past.fen : move && pastTense && !/apres/.test(q) ? move.fenBefore : review.fen;
    const plyOf = (fen: string) => { const i = moves.findIndex((m) => m.fenBefore === fen); return i < 0 ? ply : i; };

    const explainMove = async (m: AnalyzedMove) => {
      const own = m.color === me, info = explain(m, own), mate = mateNote(m);
      const i = m.ply;
      const threat = m.replyPv?.[0] ? fromSan(parseFen(m.fenAfter), m.replyPv[0]) : undefined;
      if (m.bestUci !== m.uci) {
        actions.push({ label: 'Montrer le meilleur coup', command: show(i - 1, [m.bestUci]) });
        actions.push({ label: 'Comparer les deux coups', command: show(i - 1, [m.bestUci, m.uci]) });
      }
      if (threat) actions.push({ label: 'Voir la réponse adverse', command: show(i, [toUci(threat)]) });
      if (info.marks.length) actions.push({ label: 'Cases importantes', command: show(i, [], info.marks.map((x) => squareName(x.square))) });
      if (m.pv.length) await add('variante', { ply: i, coups: m.pv.slice(0, 6) });
      if (own && m.bestUci !== m.uci && app?.username) actions.push({ label: 'Exercice similaire', hash: `#/${encodeURIComponent(app.username)}/training` });
      Object.assign(ctx, { intent: 'why', fen: m.fenBefore, uci: m.uci });
      const better = m.bestUci !== m.uci ? `Mieux : ${frSan(m.bestSan)}.` : '';
      return say([`${num(m)} ${frSan(m.san)} : ${info.headline} ${info.simple}`, better, mate ? `${mate.title}. ${mate.detail}` : ''].filter(Boolean).join('\n'), {
        more: [why(m), difficulty(m) ?? '', ...info.strategic, ...(level === 'expert' ? info.expert : []), kinds(m).length ? `Motifs : ${kinds(m).map((k) => KIND_FR[k]).join(', ')}.` : '', `La prochaine fois : ${info.advice}`].filter(Boolean).join('\n'),
        simple: !bad(m) ? 'C’est un bon coup, tu peux le garder.' : own ? `Ce coup te coûte quelque chose. ${info.advice}` : 'C’est une erreur de ton adversaire : cherche comment en profiter.',
        offer: m.bestUci !== m.uci ? show(i - 1, [m.bestUci, m.uci]) : threat ? show(i, [toUci(threat)]) : undefined,
      });
    };

    /** Engine value of each candidate, from the mover's side. */
    const judge = async (fen: string, list: ReturnType<typeof legalMoves>) => {
      const pos = parseFen(fen), here = await app!.search!(fen, signal), top = toEvaluated(fen, here).scores[0];
      const out: { m: (typeof list)[number]; s: ReturnType<typeof toEvaluated>["scores"][number]; win: number; reply: string[]; mates: boolean }[] = [];
      for (const m of list) {
        const after = toFen(makeMove(pos, m)), end = terminal(after), then = end ? null : await app!.search!(after, signal);
        const s = end ? end.scores[0] : toEvaluated(after, then!).scores[0];
        out.push({ m, s, win: povWin(winChance(s), pos.turn), reply: then ? lineToSan(after, then.lines[0]?.pv ?? [], 4) : [], mates: !!end?.scores[0].winner });
      }
      return { out: out.sort((a, b) => b.win - a.win), pos, here, top: povWin(winChance(top), pos.turn) };
    };
    const verdict = (loss: number, isBest: boolean, mates: boolean) => (mates ? 'C’est échec et mat !' : isBest || loss <= 2 ? 'Très bon coup.' : loss <= 5 ? 'Coup correct.' : loss <= 10 ? 'Un peu imprécis.' : loss <= 20 ? 'C’est une erreur.' : 'C’est une gaffe.');

    if (after) {
      if (!app?.search) return engineOff();
      const from = past.fen!, pos = parseFen(from), m = fromUci(pos, past.uci!);
      if (m) {
        const next = toFen(makeMove(pos, m));
        if (terminal(next)) return say('Après ce coup, la partie est terminée.');
        const r = await app.search(next, signal), line = lineToSan(next, r.lines[0]?.pv ?? [], 4);
        if (line.length) {
          const at = plyOf(from) + 1, uci = r.lines[0].pv[0];
          const offer = at <= moves.length && moves[at - 1]?.fenAfter === next ? show(at, [uci]) : show(plyOf(from), [past.uci!, uci]);
          actions.push({ label: 'Montrer la réponse', command: offer });
          Object.assign(ctx, { intent: 'whatif', fen: next, uci });
          return say(`Après ${frSan(toSan(pos, m))}, la meilleure réponse est ${frSan(line[0])}.${line.length > 1 ? ` La suite : ${line.slice(1).map(frSan).join(' ')}.` : ''}`, { offer });
        }
      }
    }
    if (eaten || retry) {
      const target = eaten ? PIECES[eaten] : past.target!, by = withPiece ? PIECES[withPiece] : undefined;
      ctx.target = target;
      for (const from of [past.fen, review.fen, move?.fenBefore]) {
        if (!from) continue;
        const pos = parseFen(from), list = legalMoves(pos).filter((m) => m.captured && typeOf(m.captured) === target && (!by || typeOf(m.piece) === by));
        if (!list.length) continue;
        if (!app?.search) return engineOff();
        const r = await judge(from, list.slice(0, 6)), x = r.out[0], san = frSan(toSan(r.pos, x.m)), uci = toUci(x.m);
        const best = lineToSan(from, r.here.lines[0]?.pv ?? [], 1)[0], isBest = uci === r.here.lines[0]?.pv[0];
        const offer = show(plyOf(from), [uci]);
        actions.push({ label: `Voir ${san} sur l’échiquier`, command: offer });
        via = 'whatif';
        Object.assign(ctx, { intent: 'whatif', fen: from, uci });
        return say(`${san} : ${verdict(Math.max(0, r.top - x.win), isBest, x.mates)}${x.reply.length ? `\nRéponse attendue : ${x.reply.map(frSan).join(' ')}.` : ''}${best && !isBest ? `\nStockfish préfère ${frSan(best)}.` : ''}`, { offer });
      }
      return say(`Aucune prise ${by ? `avec ${by === 'r' || by === 'q' ? 'la' : 'le'} ${PIECE_FR[by]} ` : ''}de ce type n’est possible dans la position dont on parle.`);
    }

    const threatened = q.match(/\b(?:il|elle|on|adversaire) (?:me )?(?:prend\w*|mange\w*|captur\w*|a pris|a mange) (?:mon|ma) (pion|cavalier|fou|tour|dame)\b/)?.[1];
    const rescued = q.match(/\b(?:sauver|proteger|defendre|garder) (?:mon|ma) (pion|cavalier|fou|tour|dame)\b/)?.[1];
    if (threatened) {
      const type = PIECES[threatened];
      for (const from of [review.fen, move?.fenAfter, move?.fenBefore]) {
        if (!from) continue;
        const pos = parseFen(from), turn = pos.turn === me ? { ...pos, turn: flip(me), ep: -1 } : pos;
        const hit = legalMoves(turn).find((m) => m.captured && typeOf(m.captured) === type);
        if (!hit) continue;
        const left = loose(pos, me).find((x) => x.square === hit.to); via = 'why';
        const offer: Command = { kind: 'arrows', moves: [toUci(hit)] };
        actions.push({ label: 'Voir la prise', command: offer });
        via = ctx.intent = 'why';
        return say(`L’adversaire peut prendre ton ${PIECE_FR[type]} en ${squareName(hit.to)} avec son ${PIECE_FR[typeOf(hit.piece)]}. ${left ? `Il y gagne ${left.gain} point(s) : la pièce n’est pas assez défendue.` : 'Tu peux reprendre sans perdre de matériel : c’est un échange.'}`, { offer });
      }
      via = ctx.intent = 'why';
      return say(`Je ne vois pas de prise possible de ton ${PIECE_FR[type]} dans cette position.`);
    }
    if (rescued) {
      const type = PIECES[rescued], from = move && review.fen === move.fenAfter && move.color === me ? move.fenBefore : review.fen;
      const pos = parseFen(from), mine = loose(pos, me).find((x) => x.type === type);
      via = ctx.intent = 'save';
      if (!pos.board.some((x) => x && colorOf(x) === me && typeOf(x) === type)) return say(`Tu n’as plus de ${PIECE_FR[type]} dans cette position.`);
      if (!mine) return say(`Ton ${PIECE_FR[type]} n’est pas en prise avec perte dans cette position : rien d’urgent à sauver.`);
      if (!app?.search || pos.turn !== me) return say(`Ton ${PIECE_FR[type]} en ${squareName(mine.square)} peut être pris avec ${mine.gain} point(s) de gain pour l’adversaire.`);
      const r = await app.search(from, signal), m = fromUci(pos, r.lines[0]?.pv[0] ?? '');
      if (!m) return engineOff();
      const still = loose(makeMove(pos, m), me).some((x) => x.type === type && (x.square === m.to || x.square === mine.square));
      const offer = show(plyOf(from), [toUci(m)]);
      actions.push({ label: 'Voir le coup', command: offer });
      return say(`Ton ${PIECE_FR[type]} en ${squareName(mine.square)} est en prise. Le meilleur coup est ${frSan(toSan(pos, m))} : ${still ? 'il ne le sauve pas, Stockfish préfère chercher mieux ailleurs.' : 'il règle le problème.'}`, { offer });
    }

    // a move written out, or a piece to try instead
    const tries = (written && !is('learn')) || /\b(cavalier|fou|tour|dame|roi|pion) (en|sur|a) [a-h][1-8]|roque en/.test(q);
    if (tries && (/si |jouer|joue|pense|pourquoi pas|prends|bon|avais|et |plutot/.test(q) || words <= 3)) {
      let from = pastTense && move ? move.fenBefore : base, found = findMove(question, from) ?? findMove(q, from);
      for (const other of [review.fen, move?.fenBefore]) if (!found && other) { from = other; found = findMove(question, from) ?? findMove(q, from); }
      if (!found) return say('Ce coup n’est pas légal dans la position affichée. Va à la position voulue, puis redemande-moi.');
      if (!app?.search) return engineOff();
      const r = await judge(from, [found.move]), x = r.out[0], san = frSan(toSan(found.pos, found.move)), uci = toUci(found.move);
      const best = lineToSan(from, r.here.lines[0]?.pv ?? [], 1)[0], isBest = uci === r.here.lines[0]?.pv[0];
      const offer = show(plyOf(from), [uci]);
      actions.push({ label: `Voir ${san} sur l’échiquier`, command: offer });
      via = 'whatif';
      Object.assign(ctx, { intent: 'whatif', fen: from, uci });
      return say([`${san} : ${verdict(Math.max(0, r.top - x.win), isBest, x.mates)} Évaluation après : ${formatScore(x.s)}.`, x.reply.length ? `Réponse attendue : ${x.reply.map(frSan).join(' ')}.` : '', best && !isBest ? `Stockfish préfère ${frSan(best)}.` : ''].filter(Boolean).join('\n'), { offer });
    }
    if (is('whatif') && piece) {
      const from = base === review.fen && move && move.color === me ? move.fenBefore : base;
      const list = legalMoves(parseFen(from)).filter((m) => typeOf(m.piece) === piece);
      if (!list.length) return say(`Aucun coup de ${PIECE_FR[piece]} n’est possible dans cette position.`);
      if (!app?.search) return engineOff();
      const r = await judge(from, list.slice(0, 14)), x = r.out[0], san = frSan(toSan(r.pos, x.m)), uci = toUci(x.m);
      const isBest = uci === r.here.lines[0]?.pv[0], best = lineToSan(from, r.here.lines[0]?.pv ?? [], 1)[0];
      const offer = show(plyOf(from), isBest || !best ? [uci] : [uci, r.here.lines[0].pv[0]]);
      actions.push({ label: `Voir ${san} sur l’échiquier`, command: offer });
      via = 'whatif';
      Object.assign(ctx, { intent: 'whatif', fen: from, uci });
      return say(`Le meilleur coup de ${PIECE_FR[piece]} est ${san}. ${verdict(Math.max(0, r.top - x.win), isBest, x.mates)}${x.reply.length ? `\nRéponse attendue : ${x.reply.map(frSan).join(' ')}.` : ''}${best && !isBest ? `\nStockfish préfère ${frSan(best)}.` : ''}`, { offer });
    }

    if (is('mate', 'matein', 'forcemate')) {
      const n = (m: AnalyzedMove) => Math.abs(m.before.mate!);
      const hasMate = (m: AnalyzedMove, c: 'w' | 'b') => m.before.mate !== undefined && m.before.mate * (c === 'w' ? 1 : -1) > 0;
      let found = past.mate && past.gameId === game.id && intent !== 'mate' ? past.mate : undefined;
      if (!found) {
        const hit = move && hasMate(move, move.color) ? move : /avais|rate|j ai/.test(q) ? moves.find((m) => m.color === me && m.missedMate) : undefined;
        if (hit) found = { fen: hit.fenBefore, sans: hit.pv, ply: hit.ply - 1, n: hit.before.mate !== undefined ? n(hit) : undefined };
        else if (app?.search) {
          const r = await app.search(review.fen, signal), s = toEvaluated(review.fen, r).scores[0];
          const turn = review.fen.split(' ')[1] as 'w' | 'b';
          if (s.mate !== undefined && s.mate * (turn === 'w' ? 1 : -1) > 0) found = { fen: review.fen, sans: lineToSan(review.fen, r.lines[0]?.pv ?? [], 12), ply, n: Math.abs(s.mate) };
        }
      }
      if (!found) return say(app?.search ? 'Je ne vois pas de mat forcé pour toi ici, et aucun mat manqué sur ce coup.' : 'Je ne peux pas interroger Stockfish pour le moment.');
      ctx.mate = found;
      const count = found.n ?? Math.ceil(found.sans.length / 2);
      const offer = fromSan(parseFen(found.fen), found.sans[0]);
      const first = offer ? show(found.ply, [toUci(offer)]) : undefined;
      if (found.ply + 1 <= moves.length) await add('variante', { ply: found.ply + 1, coups: found.sans });
      if (first) actions.push({ label: 'Montrer le premier coup', command: first });
      if (intent === 'matein') return say(`Mat en ${count} coup${count > 1 ? 's' : ''}.`, { offer: first });
      if (intent === 'forcemate') return say(`La suite du mat : ${found.sans.map(frSan).join(' ')}.`, { offer: first, simple: `Commence par ${frSan(found.sans[0])}, puis suis les échecs.` });
      return say(`Oui : il y avait un mat en ${count}, qui commençait par ${frSan(found.sans[0])}.`, { offer: first, more: `La suite : ${found.sans.map(frSan).join(' ')}.` });
    }

    if (is('blunder') && move && !/ou sont|quand|a quel|mes |pire/.test(q)) return explainMove(move);
    if (is('blunder', 'summary')) {
      const list = moves.filter((m) => m.color === me && (m.category === 'blunder' || m.category === 'mistake')).sort((a, b) => b.cpLoss - a.cpLoss).slice(0, 3);
      for (const m of list.slice(0, 2)) await add('aller', { ply: m.ply });
      const top = list[0];
      if (top) Object.assign(ctx, { fen: top.fenBefore, uci: top.uci });
      return say(top ? `À retenir, tes coups les plus coûteux :\n${list.map((m) => `• ${num(m)} ${frSan(m.san)} : ${explain(m, true).headline} Mieux : ${frSan(m.bestSan)}.`).join('\n')}` : 'Aucune erreur nette de ta part dans cette partie.', top ? { more: `${explain(top, true).simple}\nConseil : ${explain(top, true).advice}`, offer: { kind: 'goto', ply: top.ply } } : {});
    }
    if (is('save')) {
      const own = moves.filter((m) => m.color === me);
      const turn = own.filter((m) => povWin(m.winBefore, me) >= 35 && povWin(m.winBefore, me) - povWin(m.winAfter, me) >= 15).pop();
      const won = own.filter((m) => povWin(m.winBefore, me) >= 75).length;
      if (!turn) return say(won ? 'Tu as eu une position nettement meilleure, et je ne vois pas de coup unique qui fait tout basculer.' : 'D’après Stockfish, je ne vois pas de moment où un seul coup aurait sauvé la partie : la pression s’est accumulée.');
      await add('aller', { ply: turn.ply });
      actions.push({ label: 'Montrer le bon coup', command: show(turn.ply - 1, [turn.bestUci]) });
      Object.assign(ctx, { fen: turn.fenBefore, uci: turn.uci });
      return say(`Oui. Le tournant est ${num(turn)} ${frSan(turn.san)} : tes chances passent de ${povWin(turn.winBefore, me).toFixed(0)} % à ${povWin(turn.winAfter, me).toFixed(0)} %. Il fallait jouer ${frSan(turn.bestSan)}.`, { more: explain(turn, true).simple, offer: show(turn.ply - 1, [turn.bestUci]) });
    }
    if (is('lostpiece') && piece) {
      const i = moves.findIndex((m) => { if (m.color === me) return false; const p = parseFen(m.fenBefore), x = fromUci(p, m.uci); return !!x?.captured && typeOf(x.captured) === piece; });
      if (i < 0) return say(`Je ne vois pas de ${PIECE_FR[piece]} à toi pris dans cette partie.`);
      const taken = moves[i], before = moves[i - 1];
      await add('aller', { ply: taken.ply });
      const info = before ? explain(before, true) : null;
      if (before) Object.assign(ctx, { fen: before.fenBefore, uci: before.uci });
      return say(`Au coup ${num(taken)} ${frSan(taken.san)}.${before && info ? ` Juste avant, tu avais joué ${frSan(before.san)}${bad(before) ? ` : ${info.simple}\nMieux : ${frSan(before.bestSan)}.` : ', que Stockfish ne critique pas : c’était sans doute un échange.'}` : ''}`, { offer: before && bad(before) ? show(before.ply - 1, [before.bestUci]) : { kind: 'goto', ply: taken.ply }, more: info?.advice });
    }
    if (is('theory')) {
      const r = recognise(moves.map((m) => m.san));
      if (!r) return say(`Les premiers coups ne figurent pas dans ma petite bibliothèque d’ouvertures. Ouverture indiquée pour la partie : ${game.opening || 'non identifiée'}.`);
      const out = moves.slice(r.plies).find((m) => bad(m));
      return say(`Tu suis ${r.opening.name} jusqu’au coup ${Math.ceil(r.plies / 2)}. Ma bibliothèque ne contient que les premiers coups, je ne peux donc pas dire où finit la théorie complète.${out ? `\nLa première imprécision notée par Stockfish est ${num(out)} ${frSan(out.san)}.` : ''}`, { offer: { kind: 'goto', ply: out?.ply ?? r.plies } });
    }
    if (is('opening', 'chooseopening')) {
      const r = recognise(moves.map((m) => m.san));
      return say(`Ouverture : ${game.opening || r?.opening.name || 'non identifiée'}.${r ? `\n${r.opening.idea}` : ''}`, r ? { more: `Plan des Blancs : ${r.opening.white}\nPlan des Noirs : ${r.opening.black}` } : {});
    }
    if (is('players')) return say(`Tu joues les ${sideName(me)} (${game.rating || '?'}) contre ${safe(game.opponent)} (${game.opponentRating || '?'}). Résultat : ${game.unfinished ? 'partie inachevée' : game.result === 'win' ? 'gagnée' : game.result === 'loss' ? 'perdue' : 'nulle'}.`);
    if (is('drawings')) return say(review.drawings.length ? `Sur cette position tu as : ${review.drawings.join(', ').replace(/(\d+)-(\d+)/g, (_, a, b) => (a === b ? squareName(+a) : `${squareName(+a)}→${squareName(+b)}`))}. Demande-moi « et si je joue… » pour que Stockfish teste une idée.` : 'Je ne vois aucun dessin sur cette position.');
    if (is('similar')) {
      const r = await add('similaires', {});
      for (const g of [...r.meme_position, ...r.meme_ouverture].slice(0, 3)) await add('ouvrir', { partie: g.partie });
      return say(r.meme_position.length ? `${r.meme_position.length} autre(s) partie(s) analysée(s) sont passées par cette position.` : r.meme_ouverture.length ? `Pas la même position, mais ${r.meme_ouverture.length} partie(s) avec la même ouverture.` : 'Aucune autre partie chargée avec cette position ou cette ouverture.');
    }
    if (is('threats')) {
      const r = await add('moteur', { menaces: true });
      if (!r) return engineOff();
      const first = r.si_rien_nest_fait?.[0];
      // the threat is a move of the side that is not to play
      const passed = review.fen.split(' ');
      passed[1] = passed[1] === 'w' ? 'b' : 'w'; passed[3] = '-';
      const m = first ? fromSan(parseFen(passed.join(' ')), first) : undefined;
      if (m) await add('fleches', { coups: [toUci(m)] });
      return say(`${r.mat_en_un !== 'aucun' ? `Attention, mat en un menacé : ${frSan(r.mat_en_un)}.\n` : ''}${r.si_rien_nest_fait.length ? `Si le camp au trait ne faisait rien, les ${r.menaces_de} joueraient : ${r.si_rien_nest_fait.map(frSan).join(' ')}.` : 'Stockfish ne trouve pas de menace immédiate.'}`, { offer: m ? { kind: 'arrows', moves: [toUci(m)] } : undefined, simple: first ? `L’adversaire voudrait jouer ${frSan(first)}.` : undefined });
    }
    if (is('whybest')) {
      const fen = sameScreen && past.fen ? past.fen : move ? move.fenBefore : review.fen;
      let uci = moves.find((m) => m.fenBefore === fen)?.bestUci, line = moves.find((m) => m.fenBefore === fen)?.pv ?? [];
      if (!uci) { if (!app?.search) return engineOff(); const r = await app.search(fen, signal); uci = r.lines[0]?.pv[0]; line = lineToSan(fen, r.lines[0]?.pv ?? [], 6); }
      const pos = parseFen(fen), m = uci ? fromUci(pos, uci) : undefined;
      if (!m) return say('Il n’y a pas de coup à jouer ici.');
      const san = frSan(toSan(pos, m)), list = ideas(pos, m, plyOf(fen) + 1);
      const trade = m.captured ? `\nC’est ${VALUE_WORD(m.piece, m.captured)}` : '';
      const offer = show(plyOf(fen), [uci!]);
      actions.push({ label: `Montrer ${san}`, command: offer });
      Object.assign(ctx, { intent: 'best', fen, uci });
      return say(`${san} ${list.length ? list.join(' et ') : 'ne fait pas de menace visible : c’est un coup de placement, préféré par Stockfish pour la suite qu’il permet'}.${trade}\nLa suite prévue : ${line.slice(0, 5).map(frSan).join(' ')}.`, { offer });
    }
    if (is('best', 'win')) {
      if (!app?.search) return engineOff();
      const r = await app.search(base, signal), line = lineToSan(base, r.lines[0]?.pv ?? [], 6), s = toEvaluated(base, r).scores[0];
      if (!line.length) return say('La partie est terminée dans cette position : il n’y a plus de coup à jouer.');
      const at = plyOf(base), uci = r.lines[0].pv[0], offer = show(at, [uci]);
      if (at + 1 <= moves.length) await add('variante', { ply: at + 1, coups: line });
      actions.push({ label: 'Montrer sur l’échiquier', command: offer });
      Object.assign(ctx, { intent: 'best', fen: base, uci });
      const pos = parseFen(base), m = fromUci(pos, uci)!, list = ideas(pos, m, at + 1);
      const played = moves[at]?.fenBefore === base ? moves[at] : undefined;
      const head = played && pastTense ? (played.uci === uci ? `Non, ${frSan(played.san)} était le meilleur coup.` : `Oui : ${frSan(line[0])} était meilleur que ${frSan(played.san)}.`) : `Le meilleur coup est ${frSan(line[0])}.`;
      const extra = intent === 'win' ? `\nPour convertir :\n${plan(base, pos.turn).map((x) => `• ${x}`).join('\n')}` : '';
      return say(`${head}${list.length ? ` Il ${list[0]}.` : ''}${extra}`, { offer, more: `Évaluation : ${formatScore(s)} (profondeur ${r.depth}).\nLa suite : ${line.map(frSan).join(' ')}.`, simple: `Joue ${frSan(line[0])}.` });
    }
    if (is('why') || (is('blunder') && move)) {
      if (!move) return say('Place-toi sur un coup de la partie (ou dis « mes erreurs ») et je l’explique.');
      return explainMove(move);
    }
  }

  // ---- reading the board itself
  const board = review?.fen ?? (exercise?.solved ? exercise.fen : undefined);
  if (board) {
    const p = parseFen(board), me = ctx.color ?? review?.game.color ?? p.turn;
    const where = (c: 'w' | 'b') => { const l = loose(p, c); return l.length ? l.map((x) => `${PIECE_FR[x.type]} en ${squareName(x.square)}`).join(', ') : 'rien'; };
    const mark = (list: number[]) => { if (review && list.length) { const c: Command = { kind: 'squares', squares: list.map(squareName) }; actions.push({ label: 'Montrer les cases', command: c }); return c; } return undefined; };
    if (is('badpiece') && piece) {
      const own = p.board.flatMap((x, i) => (x && colorOf(x) === me && typeOf(x) === piece ? [i] : []));
      if (!own.length) return say(`Tu n’as plus de ${PIECE_FR[piece]} dans cette position.`);
      const moves = legalMoves({ ...p, turn: me, ep: -1 });
      const rows = own.map((i) => ({ i, n: moves.filter((m) => m.from === i).length, weak: loose(p, me).some((x) => x.square === i) })).sort((a, b) => a.n - b.n);
      const worst = rows[0];
      return say(`Ton ${PIECE_FR[piece]} en ${squareName(worst.i)} a ${worst.n} case(s) possible(s)${worst.weak ? ' et il peut être pris avec profit' : ''}.${worst.n <= 2 ? ' Il est à l’étroit : cherche-lui une meilleure case ou échange-le.' : ' Il a de la mobilité : vérifie plutôt ce qu’il défend.'}`, { offer: mark([worst.i]), more: review?.ply ? explain(review.moves[review.ply - 1], review.moves[review.ply - 1].color === review.game.color).simple : undefined });
    }
    if (is('hanging')) {
      const offer = mark([...loose(p, me), ...loose(p, flip(me))].map((x) => x.square));
      return say(`Chez toi, peut être pris avec profit : ${where(me)}.\nChez l’adversaire : ${where(flip(me))}.`, { offer });
    }
    if (is('material')) {
      const m = material(p), d = m[me] - m[flip(me)];
      return say(`${d === 0 ? 'Le matériel est égal' : d > 0 ? `Tu as ${d} point(s) de plus` : `Tu as ${-d} point(s) de moins`}.`, { more: `Toi : ${m.list(me)}.\nAdversaire : ${m.list(flip(me))}.` });
    }
    if (is('king')) {
      const c = /adverse|son roi|sa/.test(q) ? flip(me) : me, k = king(p, c);
      return say([`${c === me ? 'Ton roi' : 'Le roi adverse'} est en ${squareName(k.square)}${k.castled ? ', à l’abri sur l’aile' : ''}.`, `Pions devant lui : ${k.shield} colonne(s) sur 3.${k.open.length ? ` Colonne(s) sans pion protecteur : ${k.open.map((f) => 'abcdefgh'[f]).join(', ')}.` : ''}`, `Pièces adverses qui visent son entourage : ${k.pressure}.`, !k.castled && k.canCastle ? 'Le roque est encore possible : envisage-le.' : ''].filter(Boolean).join('\n'), { offer: mark([k.square]) });
    }
    if (is('pawns')) {
      const one = (c: 'w' | 'b', who: string) => { const s = pawns(p, c); return `${who} : passés ${s.passed.join(', ') || 'aucun'} ; isolés ${s.isolated.join(', ') || 'aucun'} ; doublés ${s.doubled.length ? `colonne ${s.doubled.join(', ')}` : 'aucun'}.`; };
      return say(`${one(me, 'Toi')}\n${one(flip(me), 'Adversaire')}`);
    }
    if (is('plan', 'win')) {
      const m = material(p), d = m[me] - m[flip(me)];
      const move = review?.ply ? review.moves[review.ply - 1] : undefined;
      const value = move && review!.fen === move.fenAfter ? `Évaluation : ${formatScore(move.after)}. ` : '';
      const who = ctx.color && review && ctx.color !== review.game.color ? `les ${sideName(ctx.color)}` : 'toi';
      return say(`${value}${d === 0 ? 'Matériel égal' : d > 0 ? `${d} point(s) de plus pour ${who}` : `${-d} point(s) de moins pour ${who}`}.\nIdées pour ${who} :\n${plan(board, me).map((x) => `• ${x}`).join('\n')}`, { more: `Commence par la première idée : ${plan(board, me)[0]} Puis vérifie à chaque coup qu’aucune de tes pièces n’est laissée en prise.` });
    }
  }
  if (lesson) return teach(lesson);
  // ---- not understood: the likely meanings, one tap away
  if (!talk && !chessy && score < 0.22 && core(q).length > 1) return redirect();
  if (!talk && !chessy && core(q).length <= 1) return unsure(review?.ply ? `Tu parles du coup ${num(review.moves[review.ply - 1])} ${frSan(review.moves[review.ply - 1].san)}, ou d’autre chose ?` : 'De quoi veux-tu parler : d’un coup, d’une partie ou d’un thème ?');
  const guesses = [...new Set([first, second, third].flatMap((x) => (MEANT[x] ? [MEANT[x]!] : [])))].slice(0, 3);
  if (guesses.length) return { ...unsure(`Je ne suis pas sûre de ta question. Tu veux dire : ${guesses.map((g) => `« ${g.replace(/ \?$/, '')} »`).join(' ou ')} ?`), chips: guesses };
  if (!CHESSY.test(q) && !written) return unsure('Là, je ne te suis pas : je suis spécialisée dans les échecs. Une question sur cette partie ?');
  return unsure(review?.ply ? `Tu parles du coup ${num(review.moves[review.ply - 1])} ${frSan(review.moves[review.ply - 1].san)} : tu veux savoir pourquoi, ou le meilleur coup ?` : 'Tu veux le plan, les menaces ou le meilleur coup ?');
}

function VALUE_WORD(mover: string, captured: string) {
  const v: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  const a = v[typeOf(mover)], b = v[typeOf(captured)];
  return a === b ? `un échange : ${PIECE_FR[typeOf(mover)]} contre ${PIECE_FR[typeOf(captured)]}, utile pour simplifier ou retirer un défenseur.` : b > a ? 'un gain de matériel si la pièce n’est pas reprise à égalité.' : 'une prise avec une pièce plus forte : elle ne vaut que si la case n’est pas défendue ou si la suite la justifie.';
}
