/**
 * Neuille without any model: the question is matched to what can be computed for certain (Stockfish lines,
 * the player's games) and answered from that. Works on every device, instantly, with no limit.
 */
import { KIND_FR, difficulty, kinds, why } from '../analysis/diagnose';
import { explain, frSan } from '../analysis/explain';
import { mateNote } from '../analysis/mate';
import { squareName, toUci, fromSan, parseFen } from '../chess/chess';
import type { Level } from '../prefs';
import { coach } from '../stats/coach';
import { record } from '../stats/stats';
import type { Views } from './bus';
import { compareRecent, runTool, statsOf, type Action } from './tools';

export interface Facts { text: string; actions: Action[]; known: boolean; }
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ');

const LESSONS: [RegExp, string][] = [
  [/fourchette/, 'Une fourchette attaque deux cibles à la fois avec une seule pièce. Le cavalier en est le spécialiste. Cherche deux pièces adverses non défendues, ou le roi et une pièce.'],
  [/clouage|cloue/, 'Un clouage immobilise une pièce parce qu’en la bougeant elle découvrirait une pièce plus précieuse. Attaque encore la pièce clouée, surtout avec un pion.'],
  [/enfilade|brochette/, 'L’enfilade est un clouage à l’envers : la pièce précieuse est devant, elle doit fuir et laisse tomber celle de derrière.'],
  [/decouvert/, 'Une attaque à la découverte : tu bouges une pièce et tu libères l’attaque d’une autre derrière elle. La pièce bougée peut menacer autre chose en même temps.'],
  [/finale/, 'En finale : active ton roi, pousse les pions passés, place ta tour derrière les pions passés, et calcule avant d’échanger vers une finale de pions.'],
  [/ouverture/, 'Dans l’ouverture : contrôle le centre, sors cavaliers et fous, roque tôt, et évite de rejouer la même pièce sans raison.'],
  [/plan|positionnel/, 'Pour trouver un plan : repère les faiblesses (pions isolés, cases sans défense), ta pire pièce et une colonne ouverte. Améliore la pire pièce, puis vise la faiblesse.'],
];

export async function compute(question: string, views: Views, level: Level, signal: AbortSignal): Promise<Facts> {
  const q = plain(question), { app, review, exercise } = views;
  const actions: Action[] = [];
  const add = async (name: string, args: Record<string, unknown>) => { const r = await runTool({ name, args }, { views, signal }); if (r.action) actions.push(r.action); return r.result as any; };
  const say = (text: string, known = true): Facts => ({ text, actions, known });
  const games = app?.games ?? [], analyzed = app?.analyzed ?? [];

  if (exercise && !exercise.solved && /indice|exercice|coup|aide|pourquoi|solution|marche/.test(q)) {
    const first = `Thème : ${exercise.theme}. Regarde d’abord les échecs, les captures et les menaces.`;
    if (/solution/.test(q)) return say('Le bouton « Voir la solution » te la montre quand tu veux. Avant, je te propose un indice : ' + first);
    const hint = exercise.wrong || exercise.hints || /autre|deuxieme|encore/.test(q) ? `${first} La pièce à jouer est ton ${exercise.piece}.` : first;
    return say(exercise.wrong ? `${hint} Pour ton essai raté, demande-toi quelle réponse adverse est la plus gênante.` : hint);
  }

  const lesson = LESSONS.find(([r]) => r.test(q));
  if (lesson && /comment|quoi|explique|c est|qu est/.test(q) && !/ce coup|cette partie|mes /.test(q)) return say(lesson[1]);

  if (/compar|precedent|progress|evolu/.test(q) && games.length) {
    const t = compareRecent(games, analyzed, Number(q.match(/\b\d{1,3}\b/)?.[0]) || 30);
    const row = (name: string, k: 'taux_victoire' | 'precision' | 'gaffes_et_erreurs' | 'tactiques_manquees', unit = '') => `• ${name} : ${t.recentes[k]}${unit} (avant : ${t.precedentes[k]}${unit})`;
    return say([`Tes ${t.recentes.parties} dernières parties contre les ${t.precedentes.parties} d’avant :`, row('Victoires', 'taux_victoire', ' %'), row('Précision', 'precision'), row('Erreurs et gaffes', 'gaffes_et_erreurs'), row('Tactiques manquées', 'tactiques_manquees'), `Parties analysées : ${t.recentes.parties_analysees} contre ${t.precedentes.parties_analysees}.`, t.note ?? ''].filter(Boolean).join('\n'));
  }
  if (/semaine|rapport|bilan/.test(q) && games.length) {
    const since = Date.now() / 1000 - 7 * 86400, week = games.filter((g) => g.endTime >= since), r = record(week), s = statsOf(week, analyzed);
    const top = coach(games, analyzed).weaknesses[0];
    await add('page', { nom: 'progress' });
    return say(week.length ? `Cette semaine : ${r.total} parties, ${r.win} victoires, ${r.draw} nulles, ${r.loss} défaites. Précision : ${s.precision} sur ${s.parties_analysees} parties analysées.${top ? `\nPriorité : ${top.title}. ${top.detail}` : ''}` : 'Aucune partie chargée sur les 7 derniers jours.');
  }
  if (/faibless|travailler|objectif|conseil|ameliorer|progresser|theme/.test(q) && games.length) {
    const c = coach(games, analyzed);
    await add('page', { nom: 'training' });
    if (!c.weaknesses.length) return say('Pas encore assez de parties analysées pour te conseiller sans inventer. Analyses-en quelques-unes, puis redemande-moi.');
    const list = c.weaknesses.slice(0, 3).map((i) => `• ${i.title} : ${i.detail}${i.exercise ? ` → ${i.exercise}` : ''}`).join('\n');
    return say(/objectif/.test(q) ? `Objectif proposé pour tes 10 prochaines parties : corriger « ${c.weaknesses[0].title} ».\n${c.weaknesses[0].detail}` : `D’après tes parties :\n${list}`);
  }

  if (review) {
    const { moves, ply, game } = review;
    const move = ply ? moves[ply - 1] : undefined;
    if (/retenir|resume|cette partie|lecon/.test(q)) {
      const mine = moves.filter((m) => m.color === game.color && (m.category === 'blunder' || m.category === 'mistake')).sort((a, b) => b.cpLoss - a.cpLoss).slice(0, 3);
      for (const m of mine.slice(0, 2)) await add('aller', { ply: m.ply });
      return say(mine.length ? `À retenir, tes coups les plus coûteux :\n${mine.map((m) => `• ${Math.ceil(m.ply / 2)}. ${frSan(m.san)} : ${explain(m, true).headline} Mieux : ${frSan(m.bestSan)}.`).join('\n')}\nConseil : ${explain(mine[0], true).advice}` : 'Aucune erreur nette de ta part dans cette partie. Regarde les moments décisifs du résumé pour voir où elle s’est jouée.');
    }
    if (/proche|similaire|deja/.test(q)) {
      const r = await add('similaires', {});
      for (const g of [...r.meme_position, ...r.meme_ouverture].slice(0, 3)) await add('ouvrir', { partie: g.partie });
      return say(r.meme_position.length ? `${r.meme_position.length} autre(s) partie(s) analysée(s) sont passées par cette position.` : r.meme_ouverture.length ? `Pas la même position, mais ${r.meme_ouverture.length} partie(s) avec la même ouverture.` : 'Aucune autre partie chargée avec cette position ou cette ouverture.');
    }
    if (/menace/.test(q)) {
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
    if (/meilleur|quoi jouer|que jouer|\bmat\b|variante|calcul/.test(q) && !/pourquoi.*(mauvais|gaffe|erreur)/.test(q)) {
      const r = await add('moteur', {});
      if (!r) return say('Je ne peux pas interroger Stockfish pour le moment.', false);
      const line: string[] = r.lignes[0] ?? [];
      const at = move && review.fen === move.fenBefore ? ply : ply + 1;
      if (line.length && at <= moves.length && moves[at - 1]?.fenBefore === review.fen) await add('variante', { ply: at, coups: line });
      const mate = /M\d/.test(r.evaluation) ? `Mat forcé annoncé (${r.evaluation}).` : /\bmat\b/.test(q) ? 'Stockfish ne voit pas de mat forcé ici.' : `Évaluation : ${r.evaluation}.`;
      return say(`${mate} Meilleure suite (profondeur ${r.profondeur}) : ${line.map(frSan).join(' ') || 'aucun coup'}.`);
    }
    if (move && /pourquoi|mauvais|gaffe|erreur|ce coup|explique|davantage/.test(q)) {
      const mine = move.color === game.color, info = explain(move, mine), mate = mateNote(move);
      const more = level === 'expert' || /davantage|detail/.test(q) ? [...info.strategic, ...info.expert] : level === 'strategic' ? info.strategic : [];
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
  if (lesson) return say(lesson[1]);
  if (/statistique|elo|victoire|couleur|precision|\bstats?\b/.test(q) && games.length) {
    const s = statsOf(games, analyzed);
    return say(`Sur ${s.parties} parties chargées : ${s.victoires} victoires, ${s.nulles} nulles, ${s.defaites} défaites (${s.taux_victoire} %). Avec les Blancs : ${s.avec_blancs} %, avec les Noirs : ${s.avec_noirs} %. Précision : ${s.precision} sur ${s.parties_analysees} analysées.`);
  }
  if (/^(salut|bonjour|coucou|hello|merci)/.test(q)) return say(q.startsWith('merci') ? 'Avec plaisir. On continue ?' : 'Salut ! Que veux-tu regarder ?');
  return say(review ? 'En mode calculé, je sais expliquer le coup sélectionné, montrer les menaces, le meilleur coup ou un mat, résumer la partie et chercher des positions proches.'
    : 'En mode calculé, je sais comparer tes parties, faire ton bilan de la semaine, pointer tes faiblesses et expliquer les bases. Ouvre une partie pour parler d’un coup précis.', false);
}
