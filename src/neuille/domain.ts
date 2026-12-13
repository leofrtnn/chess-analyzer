/**
 * Is this about chess at all? Decided apart from the intent classifier: by what the words of the sentence are,
 * not by whether it lacks a chess term. A word is at home here when the chess examples, lessons or openings use it.
 */
import { EXAMPLES, stem } from './brain';
import { LESSONS } from './knowledge';
import { OPENINGS } from './openings';
import { flat } from './text';

/** Verbs and words anyone uses to ask anything: they say nothing about the subject. */
const GENERIC = new Set('aide aider peux pouvoir veux vouloir sais savoir connais connaitre raconte raconter donne donner dis dire fais faire faut dois devoir cherche chercher comment quoi quel quelle quels quelles pourquoi combien ou quand qui que est sont suis es as ai il elle on je tu me te moi toi mon ma mes ton ta tes le la les un une des de du d a au aux en y et ce cet cette ces ca pour par avec sans sur dans mais donc alors si non oui pas plus moins tres bien mal tout toute tous rien chose truc avoir etre aller vais va voir besoin envie conseilles conseille propose explique c j l s n t m qu'.split(' '));

let home: Set<string> | null = null;
function vocabulary() {
  if (home) return home;
  const text = [
    ...Object.entries(EXAMPLES).filter(([k]) => k !== 'offtopic').map(([, v]) => v),
    ...LESSONS.map((l) => `${l.title} ${l.short} ${l.more} ${l.avoid ?? ''}`), ...OPENINGS.map((o) => `${o.name} ${o.idea}`),
  ].join(' ');
  return (home = new Set(flat(text.replace(/\|/g, ' ')).split(' ').map(stem)));
}
/** Subjects that are clearly elsewhere. */
const AWAY = /\b(recette|cuisin\w*|meteo|une histoire|devoirs?|voitures?)\b/;

/**
 * `anchored`: the sentence names something chess (a piece, a square, a move, a known theme).
 * `leaning`: the classifier's own verdict was off topic. Unfamiliar words alone are not enough: slang about a game
 * has plenty of them, so they only count when the classifier agrees. A clearly foreign subject is enough by itself.
 */
export function outside(q: string, anchored: boolean, leaning: boolean): boolean {
  if (anchored) return false;
  const content = q.split(' ').filter((w) => w.length > 1 && !GENERIC.has(w));
  if (!content.length) return false;
  if (AWAY.test(q)) return true;
  const foreign = content.filter((w) => !vocabulary().has(stem(w))).length;
  return leaning && foreign > 0 && foreign * 2 >= content.length;
}
