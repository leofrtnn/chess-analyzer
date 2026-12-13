import type { Game } from '../api/chesscom';
import { accuracy, aggregate, openings, playerMoves, fmt, type Analyzed } from './stats';

export interface Insight { title: string; detail: string; exercise?: string; severity: number; }

/** Rule-based advice. Every sentence quotes the figure and sample size it comes from. */
export function coach(games: Game[], analyzed: Analyzed[]) {
  const a = aggregate(analyzed);
  const weak: Insight[] = [], strong: Insight[] = [];
  if (a.games >= 3 && a.accuracy !== null) {
    for (const p of a.phases) {
      if (p.n < 15 || p.accuracy === null) continue;
      const diff = p.accuracy - a.accuracy;
      const name = { opening: 'l’ouverture', middlegame: 'le milieu de jeu', endgame: 'la finale' }[p.phase];
      const detail = `${fmt(p.accuracy, '%')} de précision sur ${p.n} coups, contre ${fmt(a.accuracy, '%')} en moyenne.`;
      if (diff <= -3) weak.push({ title: `Point faible : ${name}`, detail, severity: -diff,
        exercise: p.phase === 'endgame' ? 'Travaille les finales de pions et de tours, puis rejoue tes finales avec la ligne du moteur.'
          : p.phase === 'opening' ? 'Revois les 10 premiers coups de tes deux ouvertures les plus jouées.'
            : 'Avant chaque coup, liste les échecs, prises et menaces des deux camps.' });
      if (diff >= 3) strong.push({ title: `Point fort : ${name}`, detail, severity: diff });
    }
    const judge = (r: { n: number; rate: number | null }, min: number, low: number, high: number, bad: Insight, good: Insight) => {
      if (r.n < min || r.rate === null) return;
      if (r.rate < low) weak.push({ ...bad, severity: (low - r.rate) / 4 + 3 });
      if (r.rate >= high) strong.push({ ...good, severity: (r.rate - high) / 4 + 3 });
    };
    judge(a.conversion, 3, 70, 85,
      { title: 'Les positions gagnantes t’échappent', detail: `Tu as gagné ${fmt(a.conversion.rate, '%', 0)} des ${a.conversion.n} parties où tu étais nettement mieux.`, exercise: 'Avec l’avantage, échange des pièces et vérifie les coups forçants adverses.', severity: 0 },
      { title: 'Tu conclus bien', detail: `Tu as gagné ${fmt(a.conversion.rate, '%', 0)} de ${a.conversion.n} parties nettement gagnantes.`, severity: 0 });
    judge(a.defence, 3, 10, 30,
      { title: 'Les positions difficiles s’effondrent', detail: `Tu as sauvé ${fmt(a.defence.rate, '%', 0)} de ${a.defence.n} parties mal engagées.`, exercise: 'Quand tu es moins bien, cherche les échecs perpétuels et garde tes pièces actives.', severity: 0 },
      { title: 'Défenseur coriace', detail: `Tu as sauvé ${fmt(a.defence.rate, '%', 0)} de ${a.defence.n} parties mal engagées.`, severity: 0 });
    const tactics = a.missedTactics / a.games;
    if (tactics >= 1) weak.push({ title: 'Des tactiques passent inaperçues', detail: `${a.missedTactics} prises ou échecs manqués en ${a.games} parties.`, exercise: 'Résous 10 à 15 problèmes tactiques par jour en calculant jusqu’au bout.', severity: tactics * 3 });
    else if (tactics <= 0.3 && a.games >= 5) strong.push({ title: 'Bon œil tactique', detail: `Seulement ${a.missedTactics} tactique(s) manquée(s) en ${a.games} parties.`, severity: 3 });
    if (a.missedMates) weak.push({ title: 'Mats manqués', detail: `${a.missedMates} mat(s) forcé(s) non joué(s).`, exercise: 'Entraîne-toi aux mats en 2 et en 3.', severity: a.missedMates * 2 });
    if (a.fast.n >= 20 && a.slow.n >= 10 && a.fast.errorRate! - a.slow.errorRate! >= 4)
      weak.push({ title: 'Les coups rapides te coûtent cher', detail: `${fmt(a.fast.errorRate, '%')} d’erreurs sous 5 s (${a.fast.n} coups), ${fmt(a.slow.errorRate, '%')} au-delà de 15 s (${a.slow.n}).`, exercise: 'Joue une cadence plus lente et vérifie la sécurité avant de jouer.', severity: a.fast.errorRate! - a.slow.errorRate! });
    for (const [c, s, other] of [['les Blancs', a.white, a.black], ['les Noirs', a.black, a.white]] as const)
      if (s.n >= 30 && other.n >= 30 && s.accuracy! - other.accuracy! >= 4)
        strong.push({ title: `À l’aise avec ${c}`, detail: `${fmt(s.accuracy, '%')} de précision avec ${c}, ${fmt(other.accuracy, '%')} avec l’autre couleur.`, severity: s.accuracy! - other.accuracy! });
  }
  for (const o of openings(games, analyzed)) {
    if (o.total < 4 || o.score === null) continue;
    const detail = `${o.win} V, ${o.draw} N, ${o.loss} D en ${o.total} parties chargées.`;
    if (o.score >= 60) strong.push({ title: `${o.name} te réussit`, detail, severity: (o.score - 50) / 8 });
    if (o.score <= 38) weak.push({ title: `${o.name} te coûte des points`, detail, exercise: `Étudie les plans de ${o.name} et analyse tes dernières défaites.`, severity: (50 - o.score) / 8 });
  }
  const top = (l: Insight[]) => l.sort((x, y) => y.severity - x.severity).slice(0, 3);
  const review = [...analyzed]
    .map((x) => ({ ...x, blunders: playerMoves(x).filter((m) => m.category === 'blunder').length, acc: accuracy(playerMoves(x)) ?? 100 }))
    .filter((x) => x.blunders > 0 || x.game.result === 'loss')
    .sort((x, y) => y.blunders - x.blunders || x.acc - y.acc).slice(0, 4);
  return { weaknesses: top(weak), strengths: top(strong), review, enough: a.games >= 3 };
}
