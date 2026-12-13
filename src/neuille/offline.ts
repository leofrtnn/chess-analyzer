/**
 * Neuille's answers. Its own classifier (brain.ts) understands the question; the answer is then computed from
 * Stockfish, the board and the player's games. Works on every device, with no download of a model and no limit.
 */
import { KIND_FR, difficulty, kinds, why } from '../analysis/diagnose';
import { explain, frSan } from '../analysis/explain';
import { mateNote } from '../analysis/mate';
import { PIECE_FR } from '../analysis/explain';
import { formatScore, terminal, toEvaluated, winChance } from '../analysis/analyze';
import { fromSan, lineToSan, makeMove, parseFen, squareName, toFen, toSan, toUci } from '../chess/chess';
import type { Level } from '../prefs';
import { coach } from '../stats/coach';
import { fmt, openings, record } from '../stats/stats';
import { classify, plain, type Intent } from './brain';
import { lessonFor } from './knowledge';
import { flip, king, loose, material, pawns, plan } from './look';
import { findMove } from './move';
import type { Views } from './bus';
import { compareRecent, runTool, statsOf, type Action } from './tools';

export interface Facts { text: string; actions: Action[]; known: boolean; }
export interface Turn { role: 'user' | 'assistant'; text: string; }

/** What a short follow-up ("et pourquoi ?") is about: the last question that had a subject of its own. */
function subject(history: Turn[]) {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== 'user') continue;
    const found = classify(history[i].text);
    if (found.intent !== 'more' && found.intent !== 'thanks' && found.intent !== 'greet') return { ...found, text: history[i].text };
  }
  return null;
}

export async function compute(question: string, views: Views, level: Level, signal: AbortSignal, history: Turn[] = []): Promise<Facts> {
  const { app, review, exercise } = views;
  let text = question, q = plain(question), { intent, score } = classify(question), deeper = /davantage|detail|developpe|plus/.test(q);
  if (intent === 'more' && score > 0.45) {
    const last = subject(history);
    deeper = true;
    if (/pourquoi/.test(q) && review) { intent = 'why'; score = 1; }
    else if (last) { intent = last.intent; score = last.score; text = last.text; q = plain(text); }
  }
  const actions: Action[] = [];
  const add = async (name: string, args: Record<string, unknown>) => { const r = await runTool({ name, args }, { views, signal }); if (r.action) actions.push(r.action); return r.result as any; };
  const say = (text: string, known = true): Facts => ({ text, actions, known });
  const sure = score >= 0.3;
  const is = (...names: Intent[]) => sure && names.includes(intent);
  const games = app?.games ?? [], analyzed = app?.analyzed ?? [];

  if (is('greet')) return say(review ? 'Salut ! Je regarde la position avec toi. Demande-moi le meilleur coup, les menaces ou un plan.' : 'Salut ! On regarde tes parties, ou tu veux apprendre quelque chose ?');
  if (is('thanks')) return say('Avec plaisir. On continue ?');
  if (is('help')) return say('Je suis l’IA de NeuilleChess : tout se passe sur cette page, sans rien installer et sans limite. Je ne sais parler que d’échecs.\n• Sur une partie : « pourquoi ? », « et si je joue Cf3 ? », « quel plan ? », « mon roi est en sécurité ? »\n• Sur tes parties : faiblesses, progrès, ouvertures, semaine.\n• Pour apprendre : « c’est quoi un clouage ? », « comment mater avec la tour ? »');

  if (exercise && !exercise.solved && (is('hint', 'why', 'best', 'whatif', 'more') || /indice|exercice|solution|marche/.test(q))) {
    const first = `Thème : ${exercise.theme}. Regarde d’abord les échecs, les captures et les menaces.`;
    if (/solution/.test(q)) return say('Le bouton « Voir la solution » te la montre quand tu veux. Avant, je te propose un indice : ' + first);
    const hint = exercise.wrong || exercise.hints || /autre|deuxieme|encore/.test(q) ? `${first} La pièce à jouer est ton ${exercise.piece}.` : first;
    return say(exercise.wrong ? `${hint} Pour ton essai raté, demande-toi quelle réponse adverse est la plus gênante.` : hint);
  }

  const lesson = lessonFor(q);
  const teach = () => say(deeper || level === 'expert' ? `${lesson!.title}. ${lesson!.short} ${lesson!.more}` : `${lesson!.title}. ${lesson!.short}\n${lesson!.more}`);
  if (lesson && (/comment|quoi|explique|c est|qu est|definition|apprend|sert|fonctionne|regle|parle/.test(q) || q.split(' ').length <= 3) && !/ce coup|cette partie|cette position|mes |mon |ma /.test(q)) return teach();

  if (is('opening') && games.length && (!review || /mes|plus|meilleur|perds|conseil/.test(q))) {
    const list = openings(games, analyzed).filter((o) => o.total >= 2).slice(0, 4);
    await add('page', { nom: 'openings' });
    return say(list.length ? `Tes ouvertures les plus jouées :\n${list.map((o) => `• ${o.name} : ${o.total} parties, ${fmt(o.winRate, ' %', 0)} de victoires`).join('\n')}` : 'Pas encore assez de parties dans une même ouverture pour comparer.');
  }
  if (is('compare') && games.length) {
    const t = compareRecent(games, analyzed, Number(q.match(/\b\d{1,3}\b/)?.[0]) || 30);
    const row = (name: string, k: 'taux_victoire' | 'precision' | 'gaffes_et_erreurs' | 'tactiques_manquees', unit = '') => `• ${name} : ${t.recentes[k]}${unit} (avant : ${t.precedentes[k]}${unit})`;
    return say([`Tes ${t.recentes.parties} dernières parties contre les ${t.precedentes.parties} d’avant :`, row('Victoires', 'taux_victoire', ' %'), row('Précision', 'precision'), row('Erreurs et gaffes', 'gaffes_et_erreurs'), row('Tactiques manquées', 'tactiques_manquees'), `Parties analysées : ${t.recentes.parties_analysees} contre ${t.precedentes.parties_analysees}.`, t.note ?? ''].filter(Boolean).join('\n'));
  }
  if (is('week') && games.length) {
    const since = Date.now() / 1000 - 7 * 86400, week = games.filter((g) => g.endTime >= since), r = record(week), s = statsOf(week, analyzed);
    const top = coach(games, analyzed).weaknesses[0];
    await add('page', { nom: 'progress' });
    return say(week.length ? `Cette semaine : ${r.total} parties, ${r.win} victoires, ${r.draw} nulles, ${r.loss} défaites. Précision : ${s.precision} sur ${s.parties_analysees} parties analysées.${top ? `\nPriorité : ${top.title}. ${top.detail}` : ''}` : 'Aucune partie chargée sur les 7 derniers jours.');
  }
  if (is('weak') && games.length) {
    const c = coach(games, analyzed);
    await add('page', { nom: 'training' });
    if (/fort/.test(q)) return say(c.strengths.length ? `Tes points forts :\n${c.strengths.map((i) => `• ${i.title} : ${i.detail}`).join('\n')}` : 'Pas encore assez de parties analysées pour l’affirmer.');
    if (!c.weaknesses.length) return say('Pas encore assez de parties analysées pour te conseiller sans inventer. Analyses-en quelques-unes, puis redemande-moi.');
    const list = c.weaknesses.slice(0, 3).map((i) => `• ${i.title} : ${i.detail}${i.exercise ? ` → ${i.exercise}` : ''}`).join('\n');
    return say(/objectif/.test(q) ? `Objectif proposé pour tes 10 prochaines parties : corriger « ${c.weaknesses[0].title} ».\n${c.weaknesses[0].detail}` : `D’après tes parties :\n${list}`);
  }

  const board = review?.fen ?? (exercise?.solved ? exercise.fen : undefined);
  if (review) {
    const { moves, ply, game } = review;
    const move = ply ? moves[ply - 1] : undefined;
    // a move named in the question: ask the engine what it is worth
    const named = !is('learn') && /\b([RDTFCKQBN]?[a-h]?x?[a-h][1-8]|O-O)\b|\b(cavalier|fou|tour|dame|roi|pion) (en|sur|a) [a-h][1-8]|roque en/i.test(question) && /si |jouer|joue|pense|pourquoi pas|prends|bon|avais/.test(q);
    if (named) {
      const past = /avais|aurais|j ai/.test(q) && move;
      let base = past ? move.fenBefore : review.fen;
      let found = findMove(question, base);
      if (!found && move) { base = base === review.fen ? move.fenBefore : review.fen; found = findMove(question, base); }
      if (!found) return say('Ce coup n’est pas légal dans la position affichée. Va à la position voulue, puis redemande-moi.');
      if (!app?.search) return say('Je ne peux pas interroger Stockfish pour le moment.', false);
      const next = makeMove(found.pos, found.move), san = frSan(toSan(found.pos, found.move)), after = toFen(next);
      const end = terminal(after), here = await app.search(base, signal);
      const then = end ? null : await app.search(after, signal);
      const score = end ? end.scores[0] : toEvaluated(after, then!).scores[0], top = toEvaluated(base, here).scores[0];
      const pov = (w: number) => (found!.pos.turn === 'w' ? w : 100 - w), loss = Math.max(0, pov(winChance(top)) - pov(winChance(score)));
      const best = lineToSan(base, here.lines[0]?.pv ?? [], 1)[0], reply = then ? lineToSan(after, then.lines[0]?.pv ?? [], 4) : [];
      const verdict = next && end?.scores[0].winner ? 'C’est échec et mat !' : toUci(found.move) === here.lines[0]?.pv[0] || loss <= 2 ? 'Très bon coup.' : loss <= 5 ? 'Coup correct.' : loss <= 10 ? 'Un peu imprécis.' : loss <= 20 ? 'C’est une erreur.' : 'C’est une gaffe.';
      const at = base === review.fen ? ply : ply - 1;
      actions.push({ label: `Voir ${san} sur l’échiquier`, command: { kind: 'show', ply: at, arrows: [toUci(found.move)] } });
      return say([`${san} : ${verdict} Évaluation après : ${formatScore(score)}.`, reply.length ? `Réponse attendue : ${reply.map(frSan).join(' ')}.` : '', best && toUci(found.move) !== here.lines[0]?.pv[0] ? `Stockfish préfère ${frSan(best)}.` : ''].filter(Boolean).join('\n'));
    }
    if (is('summary')) {
      const mine = moves.filter((m) => m.color === game.color && (m.category === 'blunder' || m.category === 'mistake')).sort((a, b) => b.cpLoss - a.cpLoss).slice(0, 3);
      for (const m of mine.slice(0, 2)) await add('aller', { ply: m.ply });
      return say(mine.length ? `À retenir, tes coups les plus coûteux :\n${mine.map((m) => `• ${Math.ceil(m.ply / 2)}. ${frSan(m.san)} : ${explain(m, true).headline} Mieux : ${frSan(m.bestSan)}.`).join('\n')}\nConseil : ${explain(mine[0], true).advice}` : 'Aucune erreur nette de ta part dans cette partie. Regarde les moments décisifs du résumé pour voir où elle s’est jouée.');
    }
    if (is('similar')) {
      const r = await add('similaires', {});
      for (const g of [...r.meme_position, ...r.meme_ouverture].slice(0, 3)) await add('ouvrir', { partie: g.partie });
      return say(r.meme_position.length ? `${r.meme_position.length} autre(s) partie(s) analysée(s) sont passées par cette position.` : r.meme_ouverture.length ? `Pas la même position, mais ${r.meme_ouverture.length} partie(s) avec la même ouverture.` : 'Aucune autre partie chargée avec cette position ou cette ouverture.');
    }
    if (is('opening')) return say(`Ouverture de cette partie : ${game.opening || 'non identifiée'}.`);
    if (is('threats')) {
      const r = await add('moteur', { menaces: true });
      const first = r?.si_rien_nest_fait?.[0];
      if (!r) return say('Je ne peux pas interroger Stockfish pour le moment.', false);
      // the threat is a move of the side that is not to play
      const passed = review.fen.split(' ');
      passed[1] = passed[1] === 'w' ? 'b' : 'w'; passed[3] = '-';
      const m = first ? fromSan(parseFen(passed.join(' ')), first) : undefined;
      if (m) await add('fleches', { coups: [toUci(m)] });
      return say(`${r.mat_en_un !== 'aucun' ? `Attention, mat en un menacé : ${frSan(r.mat_en_un)}.\n` : ''}${r.si_rien_nest_fait.length ? `Si le camp au trait ne faisait rien, les ${r.menaces_de} joueraient : ${r.si_rien_nest_fait.map(frSan).join(' ')}.` : 'Stockfish ne trouve pas de menace immédiate.'}`);
    }
    if (is('best') || /\bmat\b/.test(q)) {
      const r = await add('moteur', {});
      if (!r) return say('Je ne peux pas interroger Stockfish pour le moment.', false);
      const line: string[] = r.lignes[0] ?? [];
      const at = move && review.fen === move.fenBefore ? ply : ply + 1;
      if (line.length && at <= moves.length && moves[at - 1]?.fenBefore === review.fen) await add('variante', { ply: at, coups: line });
      const mate = /M\d/.test(r.evaluation) ? `Mat forcé annoncé (${r.evaluation}).` : /\bmat\b/.test(q) ? 'Stockfish ne voit pas de mat forcé ici.' : `Évaluation : ${r.evaluation}.`;
      return say(`${mate} Meilleure suite (profondeur ${r.profondeur}) : ${line.map(frSan).join(' ') || 'aucun coup'}.`);
    }
    if (move && is('why')) {
      const mine = move.color === game.color, info = explain(move, mine), mate = mateNote(move);
      const more = level === 'expert' || deeper ? [...info.strategic, ...info.expert] : level === 'strategic' ? info.strategic : [];
      // buttons that do what they say on the board
      const threat = move.replyPv?.[0] ? fromSan(parseFen(move.fenAfter), move.replyPv[0]) : undefined;
      if (move.bestUci !== move.uci) {
        actions.push({ label: 'Montrer le meilleur coup', command: { kind: 'show', ply: ply - 1, arrows: [move.bestUci] } });
        actions.push({ label: 'Comparer les deux coups', command: { kind: 'show', ply: ply - 1, arrows: [move.bestUci, move.uci] } });
      }
      if (threat) actions.push({ label: 'Voir la réponse adverse', command: { kind: 'show', ply, arrows: [toUci(threat)] } });
      if (info.marks.length) actions.push({ label: 'Cases importantes', command: { kind: 'show', ply, arrows: [], squares: info.marks.map((m) => squareName(m.square)) } });
      if (move.pv.length) await add('variante', { ply, coups: move.pv.slice(0, 6) });
      if (mine && move.bestUci !== move.uci && app?.username) actions.push({ label: 'Exercice similaire', hash: `#/${encodeURIComponent(app.username)}/training` });
      return say([`${frSan(move.san)} : ${info.headline} ${info.simple}`, `${why(move)} ${difficulty(move) ?? ''}`, mate ? `${mate.title}. ${mate.detail}` : '', ...more, kinds(move).length ? `Motifs : ${kinds(move).map((k) => KIND_FR[k]).join(', ')}.` : '', move.bestUci !== move.uci ? `Mieux : ${frSan(move.bestSan)}.` : '', `La prochaine fois : ${info.advice}`].filter(Boolean).join('\n'));
    }
  }
  if (board) {
    const p = parseFen(board), me = review?.game.color ?? p.turn;
    const where = (c: 'w' | 'b') => { const l = loose(p, c); return l.length ? l.map((x) => `${PIECE_FR[x.type]} en ${squareName(x.square)}`).join(', ') : 'rien'; };
    const mark = (list: number[]) => { if (review && list.length) actions.push({ label: 'Montrer les cases', command: { kind: 'squares', squares: list.map(squareName) } }); };
    if (is('hanging')) {
      mark([...loose(p, me), ...loose(p, flip(me))].map((x) => x.square));
      return say(`Chez toi, peut être pris avec profit : ${where(me)}.\nChez l’adversaire : ${where(flip(me))}.`);
    }
    if (is('material')) {
      const m = material(p), d = m[me] - m[flip(me)];
      return say(`${d === 0 ? 'Le matériel est égal' : d > 0 ? `Tu as ${d} point(s) de plus` : `Tu as ${-d} point(s) de moins`}.\nToi : ${m.list(me)}.\nAdversaire : ${m.list(flip(me))}.`);
    }
    if (is('king')) {
      const c = /adverse|son roi|sa/.test(q) ? flip(me) : me, k = king(p, c);
      mark([k.square]);
      return say([`${c === me ? 'Ton roi' : 'Le roi adverse'} est en ${squareName(k.square)}${k.castled ? ', à l’abri sur l’aile' : ''}.`, `Pions devant lui : ${k.shield} colonne(s) sur 3.${k.open.length ? ` Colonne(s) sans pion protecteur : ${k.open.map((f) => 'abcdefgh'[f]).join(', ')}.` : ''}`, `Pièces adverses qui visent son entourage : ${k.pressure}.`, !k.castled && k.canCastle ? 'Le roque est encore possible : envisage-le.' : ''].filter(Boolean).join('\n'));
    }
    if (is('pawns')) {
      const one = (c: 'w' | 'b', who: string) => { const s = pawns(p, c); return `${who} : passés ${s.passed.join(', ') || 'aucun'} ; isolés ${s.isolated.join(', ') || 'aucun'} ; doublés ${s.doubled.length ? `colonne ${s.doubled.join(', ')}` : 'aucun'}.`; };
      return say(`${one(me, 'Toi')}\n${one(flip(me), 'Adversaire')}`);
    }
    if (is('plan')) {
      const m = material(p), d = m[me] - m[flip(me)];
      const move = review?.ply ? review.moves[review.ply - 1] : undefined;
      const value = move && review!.fen === move.fenAfter ? `Évaluation : ${formatScore(move.after)}. ` : '';
      return say(`${value}${d === 0 ? 'Matériel égal' : d > 0 ? `Tu as ${d} point(s) de plus` : `Tu as ${-d} point(s) de moins`}.\nIdées pour toi :\n${plan(board, me).map((x) => `• ${x}`).join('\n')}`);
    }
  }
  if (lesson) return teach();
  if (is('stats') && games.length) {
    let list = games;
    if (/blanc/.test(q) !== /noir/.test(q)) list = list.filter((g) => g.color === (/blanc/.test(q) ? 'w' : 'b'));
    const speed = q.match(/bullet|blitz|rapid|daily/)?.[0];
    if (speed) list = list.filter((g) => g.timeClass === speed);
    const s = statsOf(list, analyzed);
    return say(`Sur ${s.parties} parties${speed ? ` en ${speed}` : ''} : ${s.victoires} victoires, ${s.nulles} nulles, ${s.defaites} défaites (${s.taux_victoire} %). Avec les Blancs : ${s.avec_blancs} %, avec les Noirs : ${s.avec_noirs} %. Précision : ${s.precision} sur ${s.parties_analysees} analysées.`);
  }
  if (!games.length && is('stats', 'weak', 'week', 'compare', 'opening')) return say('Charge d’abord tes parties : je ne réponds sur toi qu’à partir de vraies parties.', false);
  if (!board && is('best', 'why', 'threats', 'plan', 'material', 'king', 'pawns', 'hanging', 'summary', 'similar', 'whatif')) return say('Ouvre une partie et place-toi sur la position : je la lirai avec Stockfish.', false);
  return say(review ? 'Je n’ai pas compris. Essaie : « pourquoi ce coup ? », « et si je joue Cf3 ? », « quel plan ? », « des pièces en prise ? » ou « mon roi est-il en sécurité ? ».'
    : 'Je n’ai pas compris : je ne parle que d’échecs. Essaie « quelles sont mes faiblesses ? », « c’est quoi un clouage ? » ou « comment mater avec la tour ? ».', false);
}
