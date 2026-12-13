/**
 * What a short or elliptical message means, given the conversation. This runs before the classifier's verdict is used:
 * "et mon roi ?" is not a sentence to classify, it is the previous kind of question about something else.
 */
import type { Intent } from './brain';

export interface Talk {
  /** The last reading answered: what the conversation is about. */
  aspect?: Intent | 'lesson' | 'offtopic';
  piece?: string;
  color?: 'w' | 'b';
  lesson?: string;
}
export interface Frame {
  intent?: Intent;
  piece?: 'pion' | 'cavalier' | 'fou' | 'tour' | 'dame' | 'roi';
  color?: 'w' | 'b' | 'other';
  /** "encore": the same kind of thing again. */
  again?: boolean;
  /** "vraiment ?": the last claim is to be checked. */
  doubt?: boolean;
  result?: 'win' | 'loss';
}

const FILLER = /\b(et|alors|donc|mais|ok|oui|non|bon|ben|euh|du coup|stp|svp|la|le|les|un|une|de|des|mon|ma|mes|ton|ta|son|sa|pour|avec|moi|me|te|je|tu|il|on|veux|voudrais|peux|aimerais|bien|plutot|aussi|la|ca|cela|y)\b/g;
/** The words that carry something once the glue is removed. */
export const core = (q: string) => q.replace(FILLER, ' ').split(' ').filter(Boolean);

const MOVES: Intent[] = ['best', 'why', 'whybest', 'whatif', 'blunder', 'save', 'mate', 'forcemate', 'matein', 'win'];
const GAMES: Intent[] = ['colorloss', 'recent', 'stats', 'opening', 'weak', 'stagnate', 'compare', 'week'];

export function resolve(q: string, talk: Talk): Frame | null {
  const aspect = talk.aspect, has = !!aspect && aspect !== 'offtopic';
  if (!has) return null;
  const words = q.split(' ').length, rest = core(q), short = rest.length <= 2 && words <= 7;
  const piece = q.match(/\b(pion|cavalier|fou|tour|dame|roi)\b/)?.[1] as Frame['piece'];
  const games = GAMES.includes(aspect as Intent);
  const about = (intent: Intent, more: Partial<Frame> = {}): Frame => ({ intent, ...more });

  // the other side: "celui des noirs", "fais pareil pour les blancs", "et pour lui ?"
  const side = /\bnoirs?\b/.test(q) ? 'b' : /\bblancs?\b/.test(q) ? 'w' : undefined;
  if (side && (rest.length <= 3 && /\b(et|celui|celle|pareil|idem|meme|pour|avec|cote)\b/.test(q))) {
    return about(games ? (aspect === 'recent' ? 'recent' : 'colorloss') : (aspect as Intent), { color: side });
  }
  if (/^(et )?(pour )?lui( alors| aussi)?$/.test(q)) return about(aspect as Intent, { color: 'other' });
  if (short && /\b(pour lui|chez lui|son cote|pour l adversaire|cote adverse|en face)\b/.test(q)) return about(aspect as Intent, { color: 'other' });

  // games: "et mes victoires ?", "je veux les voir"
  if (games && short && /\b(victoires?|gagnees?)\b/.test(q)) return about('recent', { result: 'win' });
  if (games && short && /\b(defaites?|perdues?)\b/.test(q)) return about('recent', { result: 'loss' });
  if (/\b(voir|montre|montres|affiche|fais voir|visualiser)\b/.test(q) && rest.every((w) => /^(voir|montre|affiche|fais|visualiser|les|ces|celles|ceux|autres|tous|toutes|deux|parties|sur|echiquier|plateau)$/.test(w))) {
    return about(games ? 'recent' : 'show');
  }
  if (short && /\b(encore|un autre|une autre|a nouveau|de nouveau|les autres|quoi d autre|autre chose)\b/.test(q) && !piece) return about('more', { again: true });
  if (short && /\b(vraiment|impossible|serieux|sur de toi|sure de toi|tu es sure?|t es sure?|pas possible|j y crois pas|certaine?)\b/.test(q)) return about('more', { doubt: true });
  if (/^(mais |et |ah )?(pourquoi( ca| donc)?|pour quelle raison)$/.test(q)) return about('more');
  if (/^(mais |et )?comment ca$/.test(q) || (words <= 8 && /\b(capte|compris|comprends|suivi|pige)\b/.test(q) && /\bpas\b|\brien\b|\bque dalle\b/.test(q))) return about('simpler');
  if (/^(mais |et )?comment$/.test(q)) return about(aspect === 'mate' || aspect === 'matein' ? 'forcemate' : 'more');
  if (short && /\b(precedent|d avant)\b/.test(q)) return about('prev');
  if (short && /\b(suivant|prochain|d apres)\b/.test(q)) return about('next');

  // "et la tour ?": the same kind of question about another piece
  if (piece && rest.length <= 2 && /^(et|mais|sinon|alors|ou)\b|alors$|plutot|\b(mon|ma|le|la) (pion|cavalier|fou|tour|dame|roi)$/.test(q) && !/\b(montre|explique)\b/.test(q)) {
    if (piece === 'roi') return about('king', { piece });
    if (aspect === 'badpiece' || aspect === 'hanging') return about('badpiece', { piece });
    if (MOVES.includes(aspect as Intent) || aspect === 'show' || aspect === 'plan' || aspect === 'threats' || aspect === 'king') return about('whatif', { piece });
  }
  return null;
}
