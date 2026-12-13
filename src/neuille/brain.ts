/**
 * Neuille's own language understanding: a tiny text classifier written and trained for NeuilleChess.
 * It learns from the example sentences below when the page opens (a few milliseconds): no model to download,
 * no server, no quota. Features are words and groups of letters, so typos and missing accents are tolerated.
 */
export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'\-]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const EXAMPLES = {
  greet: 'salut|bonjour|coucou neuille|hello|hey|yo|bonsoir|ca va',
  thanks: 'merci|merci beaucoup|super merci|top merci neuille|genial|parfait',
  help: 'aide moi|que sais tu faire|tu peux faire quoi|comment tu marches|qui es tu|a quoi tu sers|quelles questions je peux poser',
  best: 'quel est le meilleur coup|que dois je jouer|quoi jouer ici|quel coup jouer|trouve le meilleur coup|tu jouerais quoi|qu est ce que je fais maintenant|donne moi la solution|y a t il un mat|est ce qu il y a un mat|montre la meilleure variante|calcule la suite|comment continuer',
  why: 'pourquoi ce coup est il mauvais|pourquoi c est une erreur|pourquoi c est une gaffe|explique ce coup|qu est ce qui ne va pas avec ce coup|c etait bien ce coup|pourquoi ce coup|ou est le probleme|qu est ce que j ai rate|c est quoi mon erreur|pourquoi ce n est pas bon|analyse mon dernier coup',
  threats: 'montre moi les menaces|que menace l adversaire|quelle est la menace|est ce que je suis en danger|qu est ce qu il veut faire|quel est son plan|je risque quoi|il m attaque|a quoi il pense|qu est ce qu il prepare',
  plan: 'quel plan adopter|que dois je faire dans cette position|donne moi un plan|comment jouer cette position|analyse la position|qu est ce qui se passe ici|qui est mieux|qui gagne|fais le point sur la position|quelle strategie|decris la position|explique la position',
  material: 'qui a plus de materiel|combien de materiel|est ce que j ai une piece de plus|compte les points|bilan materiel|j ai perdu combien de materiel|qui mene en materiel',
  king: 'mon roi est il en securite|est ce que mon roi est expose|securite du roi|dois je roquer|faut il roquer maintenant|mon roque est il solide|le roi adverse est il faible',
  pawns: 'comment sont mes pions|ma structure de pions|ai je des pions faibles|pions isoles|pions doubles|est ce que j ai un pion passe|parle moi de la structure',
  hanging: 'est ce qu une piece est en prise|quelle piece je peux prendre|y a t il une piece gratuite|est ce que je perds une piece|quelles pieces sont attaquees|qu est ce qui est pas defendu|piece non protegee',
  summary: 'qu est ce que je dois retenir de cette partie|resume la partie|resume moi cette partie|quelles sont les lecons|bilan de la partie|mes plus grosses erreurs dans cette partie|comment j ai joue|les moments cles',
  opening: 'quelle est cette ouverture|quelle ouverture on joue|comment s appelle cette ouverture|quelle ouverture je joue le plus|quelles sont mes meilleures ouvertures|mes ouvertures|avec quelle ouverture je perds|conseille moi une ouverture',
  similar: 'ai je deja eu une position proche|ai je deja joue cette position|une partie similaire|j ai deja vu ca|d autres parties comme celle ci|est ce deja arrive',
  compare: 'compare mes 30 dernieres parties|est ce que je progresse|mon evolution|je m ameliore ou pas|compare avec avant|suis je meilleur qu avant|mes progres',
  week: 'fais mon rapport de la semaine|bilan de la semaine|qu ai je fait cette semaine|mes parties des 7 derniers jours|ma semaine|comment s est passee ma semaine',
  weak: 'quelles sont mes faiblesses|que dois je travailler|propose moi un objectif|donne moi un conseil|comment m ameliorer|comment progresser|mes points faibles|sur quoi m entrainer|qu est ce que je rate souvent|mes points forts',
  stats: 'mes statistiques|combien j ai gagne|mon taux de victoire|ma precision|mon elo|mon classement|combien de parties|resultats avec les blancs|resultats avec les noirs|en blitz je fais quoi',
  learn: 'c est quoi|qu est ce que|explique moi|comment faire|comment jouer les finales|apprends moi|definition de|a quoi sert|comment fonctionne|comment mater avec|comment defendre',
  more: 'explique davantage|plus de details|developpe|je n ai pas compris|et pourquoi|pourquoi|continue|dis en plus|c est a dire|et ensuite|et apres|precise',
  hint: 'un indice|donne moi un indice|aide moi pour l exercice|explique moi cet exercice|sans la solution|mon coup ne marche pas|une piste',
  whatif: 'et si je joue|et si j avais joue|que se passe t il si je joue|est ce que je peux jouer|je voulais jouer|pourquoi pas|que penses tu de|c est bon si je joue|et avec le cavalier en|si je prends',
} as const;
export type Intent = keyof typeof EXAMPLES;

/** Words that carry no meaning of their own weigh less than the rest. */
const COMMON = new Set('le la les de des du un une est ce que qu c j je tu il a y en et ou mon ma mes ton ta tes moi me t l d s n'.split(' '));
function features(text: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, v: number) => out.set(k, (out.get(k) ?? 0) + v);
  const words = plain(text).split(' ').filter(Boolean);
  words.forEach((w, i) => {
    const weight = COMMON.has(w) ? 0.3 : 1;
    add(`w:${w}`, 2 * weight);
    if (i) add(`p:${words[i - 1]} ${w}`, 1);
    const s = ` ${w} `;
    for (let k = 0; k + 3 <= s.length; k++) add(s.slice(k, k + 3), (0.7 * weight) / Math.sqrt(w.length));
  });
  return out;
}

const samples = (Object.entries(EXAMPLES) as [Intent, string][]).flatMap(([intent, list]) => list.split('|').map((text) => ({ intent, f: features(text) })));
const seen = new Map<string, number>();
for (const s of samples) for (const k of s.f.keys()) seen.set(k, (seen.get(k) ?? 0) + 1);
/** Rare features say more about the intent than frequent ones; then each sentence is brought to length one. */
function weigh(f: Map<string, number>) {
  let norm = 0;
  for (const [k, v] of f) { const w = v * Math.log(1 + samples.length / (1 + (seen.get(k) ?? 0))); f.set(k, w); norm += w * w; }
  for (const [k, v] of f) f.set(k, v / (Math.sqrt(norm) || 1));
  return f;
}
for (const s of samples) weigh(s.f);

export function classify(text: string): { intent: Intent; score: number } {
  const q = weigh(features(text));
  const best = new Map<Intent, number[]>();
  for (const s of samples) {
    let dot = 0;
    for (const [k, v] of q) dot += v * (s.f.get(k) ?? 0);
    const two = best.get(s.intent) ?? [0, 0];
    if (dot > two[0]) two.splice(0, 2, dot, two[0]); else if (dot > two[1]) two[1] = dot;
    best.set(s.intent, two);
  }
  const [intent, two] = [...best].sort((a, b) => b[1][0] + 0.3 * b[1][1] - a[1][0] - 0.3 * a[1][1])[0];
  return { intent, score: two[0] };
}
