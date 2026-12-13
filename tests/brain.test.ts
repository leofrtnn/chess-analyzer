import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/neuille/brain';
import { findMove } from '../src/neuille/move';
import { compute } from '../src/neuille/offline';
import { loose, pawns, plan } from '../src/neuille/look';
import { START_FEN, parseFen, squareName, toSan } from '../src/chess/chess';

// sentences that are not among the examples the classifier learns from, typos included
const UNSEEN: [string, string][] = [
  ['c est quoi le meilleur coup la', 'best'], ['je joue quoi maintenant ?', 'best'], ['pourquoi mon coup est nul', 'why'], ['pk c est une gafe ?', 'why'],
  ['il me menace de quoi', 'threats'], ['suis je en danger là', 'threats'], ['tu me conseilles quel plan', 'plan'], ['qui est en train de gagner', 'plan'],
  ['j ai combien de matériel', 'material'], ['mon roi craint quelque chose ?', 'king'], ['mes pions sont faibles ?', 'pawns'], ['je peux prendre une pièce gratuite ?', 'hanging'],
  ['résumé de la partie stp', 'summary'], ['quelle ouverture je perds le plus', 'opening'], ['est ce que je m améliore', 'compare'], ['ma semaine aux échecs', 'week'],
  ['c est quoi mes faiblesse', 'weak'], ['mon pourcentage de victoire', 'stats'], ['developpe un peu', 'more'], ['un petit indice svp', 'hint'],
  ['et si je jouais le cavalier', 'whatif'], ['salut neuille', 'greet'], ['merci bcp', 'thanks'], ['tu sais faire quoi ?', 'help'],
];

test('the classifier understands sentences it never saw', () => {
  const wrong = UNSEEN.filter(([q, want]) => classify(q).intent !== want).map(([q, want]) => `${q} → ${classify(q).intent} (attendu ${want})`);
  console.log(`understood ${UNSEEN.length - wrong.length}/${UNSEEN.length}`, wrong);
  assert.ok(wrong.length <= 3);
});

test('a move named in a sentence is found only when legal', () => {
  const san = (q: string) => { const f = findMove(q, START_FEN); return f ? toSan(f.pos, f.move) : null; };
  assert.equal(san('et si je joue Cf3 ?'), 'Nf3');
  assert.equal(san('le cavalier en c3'), 'Nc3');
  assert.equal(san('je joue e4'), 'e4');
  assert.equal(san('et g1f3 ?'), 'Nf3');
  assert.equal(san('et si je joue Dh5 ?'), null);
});

test('the board is read from the pieces alone', () => {
  const fen = '4k3/8/8/3n4/4P3/8/P7/4K3 w - - 0 1', p = parseFen(fen);
  assert.deepEqual(loose(p, 'b').map((x) => squareName(x.square)), ['d5']);
  assert.ok(pawns(p, 'w').passed.includes('a2'));
  assert.ok(plan(fen, 'w')[0].includes('d5'));
});

test('lessons, follow-ups and the unknown', async () => {
  const signal = new AbortController().signal;
  const a = await compute('comment mater avec la tour ?', {}, 'simple', signal);
  assert.ok(a.text.includes('Mater avec la tour'));
  const first = await compute('c’est quoi un clouage ?', {}, 'simple', signal);
  const b = await compute('explique davantage', {}, 'simple', signal, [{ role: 'user', text: 'c’est quoi un clouage ?' }, { role: 'assistant', text: first.text, ctx: first.ctx }]);
  assert.ok(b.text.includes('pièce clouée'));
  assert.equal((await compute('recette de la tarte aux pommes', {}, 'simple', signal)).known, false);
});
