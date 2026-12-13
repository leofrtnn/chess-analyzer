/** Understanding and conversations, measured on a real game with a stand-in engine. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { signal, views, moves, games, analyzed, search } from './fixture';
import { parseFen, legalMoves, toUci, toFen, fromSan, fromUci, makeMove, START_FEN } from '../src/chess/chess';
import { classify } from '../src/neuille/brain';
import { compute, type Turn } from '../src/neuille/offline';
import { OPENINGS } from '../src/neuille/openings';
import { LESSONS } from '../src/neuille/knowledge';
import { motifs } from '../src/analysis/motifs';
import type { Views } from '../src/neuille/bus';

/** Plays a conversation; the memory is exactly what the app keeps. */
async function talk(v: Views, lines: string[]) {
  const history: Turn[] = [], out = [];
  for (const q of lines) {
    const f = await compute(q, v, 'simple', signal, history);
    history.push({ role: 'user', text: q }, { role: 'assistant', text: f.text, ctx: f.ctx });
    out.push(f);
  }
  return out;
}
const asks = (t: string) => /\?$/.test(t.trim()) || /reformul|de quoi parl/i.test(t);

test('lesson and opening positions are real', () => {
  for (const o of OPENINGS) { let p = parseFen(START_FEN); for (const san of o.moves.split(' ')) { const m = fromSan(p, san); assert.ok(m, `${o.name}: ${san}`); p = makeMove(p, m); } }
  for (const l of LESSONS) if (l.demo?.arrows) assert.ok(fromUci(parseFen(l.demo.fen), l.demo.arrows[0]), `${l.id}: ${l.demo.arrows[0]}`);
  const demo = (id: string) => LESSONS.find((l) => l.id === id)!.demo!;
  for (const id of ['fork', 'pin', 'skewer', 'discovered']) assert.ok(motifs(demo(id).fen, demo(id).arrows![0]).includes(id as never), id);
  for (const id of ['backrank', 'scholar']) { const p = parseFen(demo(id).fen), after = makeMove(p, fromUci(p, demo(id).arrows![0])!); assert.equal(legalMoves(after).length, 0, id); }
  assert.equal(legalMoves(parseFen(demo('stalemate').fen)).length, 0);
});

test('conversation: a bad move, how so, the rook instead, show me', async () => {
  const [a, b, c, d] = await talk(views(3), ['pk mon coup est mauvais', 'comment ça', 'et si je joue la tour ?', 'montre']);
  assert.match(a.text, /g4/); assert.match(a.text, /Mieux/);
  assert.match(b.text, /plus simple/i);
  assert.match(c.text, /tour|Aucun coup de tour/);
  assert.ok(d.auto || d.actions.length, d.text);
});
test('conversation: was there a mate, in how many, how to force it', async () => {
  const [a, b, c] = await talk(views(4), ['j’avais un mat ?', 'en combien de coups ?', 'et comment je pouvais le forcer ?']);
  assert.match(a.text, /mat en 1/i); assert.match(b.text, /Mat en 1/); assert.match(c.text, /Dh4/);
});
test('conversation: losing with black, last games, which openings', async () => {
  const [a, b, c] = await talk({ app: { page: 'dashboard', username: 'tester', games, analyzed, search } }, ['pourquoi je perds avec les noirs', 'montre mes dernières parties', 'c’est surtout dans quelles ouvertures ?']);
  assert.match(a.text, /Avec les Noirs/); assert.match(b.text, /avec les Noirs/); assert.match(c.text, /avec les Noirs/); assert.match(c.text, /Sicilian/);
});
test('conversation: a fork, an example, how to avoid it', async () => {
  const [a, b, c] = await talk({}, ['c’est quoi une fourchette', 'montre un exemple', 'et comment je peux l’éviter ?']);
  assert.match(a.text, /fourchette/i); assert.ok(b.diagram); assert.match(c.text, /cavalier/);
});
test('conversation: off topic stays off topic', async () => {
  const [a, b, c] = await talk({}, ['tu peux me donner une recette', 'quelle est la capitale de l’espagne', 'tu peux m’aider en maths ?']);
  assert.match(a.text, /cuisine/); assert.match(b.text, /échecs/); assert.match(c.text, /variantes/);
});
test('long conversation: fifteen messages on the same game without being asked to repeat', async () => {
  const lines = ['salut', 'g fé une gaffe ou pas', 'explique davantage', 'refais plus simplement', 'c’était quoi le meilleur coup', 'pourquoi lui', 'montre', 'il menace quoi ?', 'celui d’avant', 'le prochain', 'et pour les noirs ?', 'je pouvais sauver la partie ?', 'des pièces en prise ?', 'contre qui je joue', 'merci'];
  const out = await talk(views(3), lines);
  const lost = out.map((f, i) => [lines[i], f] as const).filter(([, f]) => !f.known);
  assert.deepEqual(lost.map(([q, f]) => `${q} → ${f.text}`), []);
});
test('the move on screen changes: the answer follows', async () => {
  const history: Turn[] = [];
  const first = await compute('c quoi mon erreur', views(1), 'simple', signal, history);
  history.push({ role: 'user', text: 'c quoi mon erreur' }, { role: 'assistant', text: first.text, ctx: first.ctx });
  const second = await compute('et là ce coup', views(3), 'simple', signal, history);
  assert.match(first.text, /f3/); assert.match(second.text, /g4/);
});
test('no help during a normal game, hints without the solution in training', async () => {
  const playing = await compute('je joue quoi', { playing: true }, 'simple', signal);
  assert.match(playing.text, /aucune aide/);
  const [a, b] = await talk({ exercise: { id: 'x', theme: 'Mat', fen: moves[3].fenBefore, solved: false, wrong: 0, hints: 0, piece: 'dame' } }, ['donne moi un indice', 'encore']);
  assert.doesNotMatch(a.text + b.text, /Dh4/); assert.match(b.text, /dame/);
});

// one or more acceptable intents per sentence
const SET: [string, string][] = [
  ['pk mon cavalier il est nul ici', 'badpiece why'], ['pourquoi j’ai perdu ma dame', 'lostpiece'], ['c’était quoi le meilleur coup', 'best'], ['il menace quoi ?', 'threats'], ['j’avais un mat ou pas', 'mate'], ['comment je gagne cette position', 'win plan'], ['pourquoi le moteur veut échanger', 'whybest'], ['g fé une gaffe ou pas', 'blunder'], ['je pouvais sauver la partie ?', 'save'], ['c quoi mon erreur', 'why blunder'], ['et après je joue quoi', 'best'],
  ['pk mon cavlier é mauvais', 'badpiece why'], ['cest quoi le meileur coup', 'best'], ['quel coup je dois jouer maintnant', 'best'], ['ya quoi de mieux ici', 'best'], ['le moteur jouerais quoi', 'best'], ['pourquoi c une gaffe', 'why blunder'], ['pk c pas bon', 'why'], ['explique moi ce coup stp', 'why'], ['en quoi ce coup est une erreur', 'why'], ['jai fait une boulette ?', 'blunder why'],
  ['quand est ce que j’ai gaffé', 'blunder'], ['ma pire erreur c laquelle', 'blunder summary'], ['il veut faire quoi la', 'threats'], ['je suis menacé ?', 'threats'], ['quelle menace je dois surveiller', 'threats'], ['son plan c quoi', 'threats plan'], ['ya un mat ?', 'mate'], ['jai loupé un mat ?', 'mate'], ['mat en combien', 'matein'], ['comment je mate', 'forcemate mate learn'],
  ['je fais comment pour gagner', 'win'], ['comment convertir ça', 'win learn'], ['quel est le plan', 'plan'], ['je dois faire quoi dans cette position', 'plan best'], ['qui est mieux la', 'plan'], ['analyse la position stp', 'plan'], ['qui a l’avantage', 'plan material'], ['jai une piece de plus ?', 'material'], ['on en est ou au materiel', 'material'], ['mon roi il est safe ?', 'king'],
  ['je devrais roquer', 'king'], ['mon roi est exposé ?', 'king'], ['mes pions ils sont comment', 'pawns'], ['jai un pion passé ?', 'pawns'], ['une piece est en prise ?', 'hanging'], ['je peux manger quelque chose gratos', 'hanging'], ['qu est ce qui est pas protégé', 'hanging'], ['resume moi la partie', 'summary'], ['je retiens quoi de cette game', 'summary'], ['les moments importants', 'summary'],
  ['c quoi cette ouverture', 'opening learn'], ['on joue quoi comme ouverture', 'opening'], ['mes ouvertures les plus jouées', 'opening'], ['avec quoi je perds le plus', 'opening colorloss weak'], ['jai raté la theorie a quel coup', 'theory'], ['jusqu’ou c’était de la théorie', 'theory'], ['je devrais apprendre quelle ouverture', 'chooseopening'], ['un truc solide contre e4', 'chooseopening'], ['jai deja eu cette position ?', 'similar'], ['une partie qui ressemble', 'similar'],
  ['je progresse ou pas', 'compare'], ['mon niveau monte ?', 'compare stagnate'], ['bilan de ma semaine', 'week'], ['cette semaine j’ai fait quoi', 'week'], ['mes plus grosses faiblesses', 'weak'], ['je dois bosser quoi', 'weak'], ['pourquoi je stagne à 1200', 'stagnate'], ['jarrive pas a monter en elo', 'stagnate'], ['pourquoi je perds avec les noirs', 'colorloss'], ['montre mes dernieres parties', 'recent'],
  ['mes dernières défaites', 'recent'], ['mon winrate', 'stats'], ['jai combien de victoires', 'stats'], ['cest quoi mon classement', 'stats players'], ['mon adversaire a quel elo', 'players'], ['j’étais blanc ou noir', 'players'], ['regarde mes flèches', 'drawings'], ['comment marche le roque', 'learn'], ['c koi un pat', 'learn'], ['peut on roquer apres un echec', 'learn king'],
  ['je comprend pas', 'simpler'], ['plus simple stp', 'simpler'], ['developpe', 'more'], ['dis m’en plus', 'more'], ['montre moi ça', 'show'], ['un exemple ?', 'example'], ['comment éviter ça', 'avoid'], ['le coup d’avant', 'prev'], ['le coup suivant', 'next'], ['et pour les blancs', 'otherside'],
  ['un indice stp', 'hint'], ['aide moi sur l’exo', 'hint'], ['et si je joue la dame', 'whatif'], ['je peux jouer le fou ?', 'whatif'], ['pourquoi pas la tour', 'whatif'], ['slt', 'greet'], ['merci beaucoup !', 'thanks'], ['tu fais quoi toi', 'help'], ['aide', 'help'], ['cimer', 'thanks'],
];
test('100+ phrasings, typos and shorthand', () => {
  const wrong = SET.filter(([q, want]) => !want.split(' ').includes(classify(q).intent)).map(([q, want]) => `${q} → ${classify(q).intent} (${want})`);
  console.log(`intent understood ${SET.length - wrong.length}/${SET.length}`, wrong);
  assert.ok(wrong.length <= SET.length * 0.1);
});
test('no useless clarification on those phrasings with a game open', async () => {
  const skip = /indice|exo|^merci|cimer/;
  const lost: string[] = [];
  for (const [q] of SET) if (!skip.test(q)) { const f = await compute(q, views(3), 'simple', signal); if (!f.known) lost.push(`${q} → ${f.text}`); }
  console.log(`answered directly ${SET.length - lost.length}/${SET.length}`, lost);
  assert.ok(lost.length <= SET.length * 0.08);
});

test('what is to be shown decides', async () => {
  for (const [q, want] of [['Montre-moi la menace', /menace|joueraient/], ['montre moi le meilleur coup', /meilleur/], ['montre mes dernières parties', /dernières/]] as const) assert.match((await compute(q, views(3), 'simple', signal)).text, want);
});

test('a discussion that moves the position along', async () => {
  const fen = '4k3/8/2b5/8/3N4/8/8/4K2R w K - 0 1';
  const v = views(3), at = { ...v, review: { ...v.review!, fen, ply: 0, moves: v.review!.moves } };
  const [a, b, c, d] = await talk(at, ['et si je prend son fou', 'non avec le cavalier', 'et après il fait quoi', 'montre moi']);
  assert.match(a.text, /Cxc6/); assert.match(b.text, /Cxc6/); assert.match(c.text, /Après Cxc6/); assert.ok(d.auto);
});
test('two questions in one message', async () => {
  const f = await compute('quel est le meilleur coup ? est ce que mon roi est en sécurité ?', views(3), 'simple', signal);
  assert.match(f.text, /meilleur/); assert.match(f.text, /roi/i);
});

test('context: fragments take the previous subject, unknown words are not turned into chess words', async () => {
  const [a, b, c] = await talk(views(3), ['pourquoi ce coup', 'et mon roi ?', 'des pièces en prise ?']);
  assert.equal(b.read, 'king'); assert.match(b.text, /Ton roi/); assert.ok(a.known && c.known);
  const [d, e] = await talk(views(3), ['quel est le meilleur coup', 'vraiment ?']);
  assert.ok(d.known); assert.match(e.text, /revérifier|vérifier/);
});
test('context: saving or losing a piece is answered from the position', async () => {
  const fen = '4k3/8/8/8/3r4/8/8/3QK3 b - - 0 1', v = views(3);
  const at = { ...v, review: { ...v.review!, fen, ply: 0, game: { ...v.review!.game, color: 'b' as const } } };
  const [a] = await talk(at, ['pourquoi il prend ma tour ?']);
  assert.match(a.text, /d4/); assert.match(a.text, /dame/);
});
