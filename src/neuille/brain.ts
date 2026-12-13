/**
 * Neuille's own language understanding, written and trained for NeuilleChess. No model to download, no server.
 * A small statistical classifier learns, on the first question, from the example sentences below. It looks at word
 * stems, letter groups, word pairs, families of synonyms and what the sentence talks about (a piece, a square,
 * the opponent, the past…). It is not a language model: a wording far from everything it saw can still be misread.
 */
import { flat, learnWords, normalize } from './text';
export const plain = flat;

export const EXAMPLES = {
  greet: 'salut toi|salut|bonjour|coucou neuille|hello|hey|yo|bonsoir|ca va',
  thanks: 'nickel|merci|merci beaucoup|super merci|top merci neuille|genial|parfait|ok merci',
  help: 'tu sers a quoi|tu fais quoi toi|aide|aide moi|que sais tu faire|tu peux faire quoi|comment tu marches|qui es tu|a quoi tu sers|quelles questions je peux poser',
  best: 'la meilleure option|qu aurais tu choisi|le choix ideal|quel coup etait le plus fort|j aurais du faire autrement comment|une suggestion de coup|tu ferais quel choix|qu est ce qui etait preferable|que conseilles tu de jouer|qu est ce que j aurais du faire|tu jouerais quoi a ma place|c etait quoi le bon coup|j aurais du jouer quoi|quel etait le bon choix|donne moi le bon coup|que faire maintenant|je bouge quoi|propose un coup|quoi de mieux|fallait jouer quoi|tu aurais fait comment|quel coup choisir|indique moi quoi jouer|qu y a t il de mieux ici|il y a quoi de mieux|quel est le meilleur coup|que dois je jouer|quoi jouer ici|quel coup jouer|trouve le meilleur coup|tu jouerais quoi|qu est ce que je fais maintenant|donne moi la solution|montre la meilleure variante|calcule la suite|comment continuer|c etait quoi le meilleur coup|et apres je joue quoi|j avais mieux|est ce que j avais un meilleur coup|c etait mieux|quel coup aurais tu joue',
  why: 'qu est ce que ce coup a de mauvais|c est si mauvais que ca|je vois pas le probleme de mon coup|mon coup etait il bon|qu est ce que tu penses de mon dernier coup|mon coup vaut quoi|c est nul ce que j ai fait|ce coup est il correct|j ai bien joue la|il est comment mon coup|ton avis sur ce coup|en quoi c est faux|qu est ce qui cloche|pourquoi ca marche pas|quel est le souci avec ce coup|note ce coup|pourquoi stockfish n aime pas|pourquoi ce coup est il mauvais|pourquoi c est une erreur|pourquoi c est une gaffe|explique ce coup|qu est ce qui ne va pas avec ce coup|c etait bien ce coup|pourquoi ce coup|ou est le probleme|qu est ce que j ai rate|c est quoi mon erreur|pourquoi ce n est pas bon|analyse mon dernier coup|pourquoi mon coup est mauvais|pourquoi c est mauvais|qu est ce que ca donne ce coup',
  blunder: 'c est grave ce que j ai joue|j ai fait une grosse gaffe|j ai fait une gaffe ou pas|est ce que c est une gaffe|j ai fait une erreur|c etait une gaffe|ou sont mes gaffes|a quel moment j ai gaffe|quand est ce que j ai fait n importe quoi|c est quoi ma pire erreur',
  whybest: 'pourquoi le moteur veut echanger|pourquoi stockfish propose ca|pourquoi ce coup est le meilleur|a quoi sert le coup du moteur|pourquoi le meilleur coup c est celui la|pourquoi il recommande ca|c est quoi l idee du moteur|pourquoi lui',
  mate: 'je peux finir par un mat|mat en quelques coups|y avait moyen de mater|je pouvais faire mat|il y avait un mat quelque part|un mat est possible|j ai oublie un mat|j ai rate un mat|il y a un mat|j avais un mat ou pas|est ce qu il y avait un mat|y a t il un mat|est ce qu il y a un mat|j ai rate un mat|je peux mater|il y a mat ici|ou est le mat',
  matein: 'mat en combien de temps|en combien de coups|mat en combien|combien de coups pour mater|c est un mat en combien',
  forcemate: 'par quel coup commence le mat|la marche a suivre pour mater|comment je pouvais le forcer|comment mater ici|montre moi le mat|comment forcer le mat|donne la suite du mat|comment on fait pour mater',
  save: 'y avait encore quelque chose a faire|c etait perdu d avance|a quel moment ca a tourne|j aurais pu m en sortir|j aurais pu eviter la defaite|il y avait moyen de tenir|la defaite etait evitable|ou la partie a bascule|je pouvais sauver la partie|est ce que je pouvais gagner|j aurais pu gagner|la partie etait sauvable|je pouvais faire nulle|a quel moment j ai perdu la partie|pourquoi j ai perdu cette partie|j etais gagnant',
  win: 'j ai une piece de plus comment conclure|comment gagner avec cet avantage|la technique pour l emporter|aide moi a conclure|comment je conclus|comment l achever|je termine comment|comment transformer l avantage|comment profiter de ma position|comment je gagne cette position|comment gagner ici|comment convertir cet avantage|je fais comment pour gagner|comment finir la partie',
  lostpiece: 'quand ai je donne ma piece|ou j ai laisse filer mon cavalier|pourquoi j ai perdu ma dame|pourquoi j ai perdu mon cavalier|comment j ai perdu ma tour|a quel moment j ai perdu mon fou|ou est passee ma dame',
  badpiece: 'cette piece est enfermee|quoi faire de ma tour inactive|ma piece la plus passive|pourquoi mon cavalier est mauvais ici|mon fou est mauvais|ma tour sert a rien|que faire de mon cavalier|ma dame est mal placee|quelle est ma pire piece|comment activer mon fou',
  threats: 'qu est ce qu il mijote|il prepare un coup tordu|est ce que je risque quelque chose au prochain tour|que va t il me faire|je sens le piege|il peut me faire une fourchette|une menace de mat contre moi|je dois craindre quoi|de quoi je dois me mefier|il a une idee derriere la tete|a quoi faire attention|qu est ce qui me guette|il va faire quoi ensuite|je crains quoi|qu est ce qu il vise|c est quoi son intention|y a un piege|il cherche quoi|qu est ce qui me pend au nez|attention a quoi|montre moi les menaces|que menace l adversaire|quelle est la menace|est ce que je suis en danger|qu est ce qu il veut faire|quel est son plan|je risque quoi|il m attaque|a quoi il pense|qu est ce qu il prepare|il menace quoi|quelle menace dois je surveiller',
  plan: 'que penses tu de la position|quelle est l idee generale|on fait quoi ensuite|et maintenant la strategie|on part sur quoi comme plan|ca donne quoi la position|c est quoi l idee ici|comment voir cette position|que viser maintenant|quelle direction prendre|qui domine|c est equilibre|fais moi un diagnostic de la position|ton avis sur la position|je fais quoi comme plan|je suis mieux ou pas|qui a l avantage|quel plan adopter|que dois je faire dans cette position|donne moi un plan|comment jouer cette position|analyse la position|qu est ce qui se passe ici|qui est mieux|qui gagne|fais le point sur la position|quelle strategie|decris la position|explique la position|quel est le plan ici|quelle est l evaluation',
  material: 'combien de pieces j ai de moins|on est a egalite de pieces|qui a le plus de points|qui a mange le plus de pieces|on a combien de pieces chacun|j ai perdu du materiel|qui est devant en pieces|on en est ou au niveau du materiel|qui a plus de materiel|combien de materiel|est ce que j ai une piece de plus|compte les points|bilan materiel|qui mene en materiel',
  king: 'mon roi est protege correctement|faut que je protege mon roi|mon roi est a l abri|je dois mettre mon roi en securite|mon roi est fragile|le roi est bien place|mon roi risque quelque chose|mon roi est il en securite|est ce que mon roi est expose|securite du roi|dois je roquer|faut il roquer maintenant|mon roque est il solide|le roi adverse est il faible',
  pawns: 'mes pions sont ils isoles|comment sont mes pions|ma structure de pions|ai je des pions faibles|mes pions sont isoles|mes pions sont doubles|est ce que j ai un pion passe|parle moi de ma structure',
  hanging: 'j ai des pieces qui trainent|une piece sans defense|je peux capturer une piece|quelque chose est a prendre|j ai laisse une piece|je peux prendre quelque chose gratuit|je peux manger une piece|est ce qu une piece est en prise|quelle piece je peux prendre|y a t il une piece gratuite|est ce que je perds une piece|quelles pieces sont attaquees|qu est ce qui est pas defendu|piece non protegee',
  players: 'c est qui en face|c est qui mon opposant|le niveau du gars en face|c est qui en face|il a combien l autre|la force de mon opposant|contre qui je joue|qui est mon adversaire|quel est son classement|quel elo a mon adversaire|j avais les blancs ou les noirs|qui sont les joueurs|quel est le resultat de la partie',
  drawings: 'que veulent dire mes fleches|regarde ma fleche|qu est ce que tu penses de mes dessins|la case que j ai entouree',
  summary: 'les grandes lignes de la partie|balance le resume|recapitule la partie|en gros il s est passe quoi|raconte moi la partie|fais le debrief|debriefe cette partie|que s est il passe dans cette partie|les points a retenir|le film de la partie|je retiens quoi de cette partie|les moments importants|qu est ce que je dois retenir de cette partie|resume la partie|resume moi cette partie|quelles sont les lecons|bilan de la partie|mes plus grosses erreurs dans cette partie|comment j ai joue|les moments cles',
  opening: 'comment s appelle ce qu on joue|elle s appelle comment cette defense|le nom de ce debut de partie|c est quel systeme|on est dans quelle ouverture|quelle est cette ouverture|quelle ouverture on joue|comment s appelle cette ouverture|quelle ouverture je joue le plus|quelles sont mes meilleures ouvertures|mes ouvertures|avec quelle ouverture je perds|c est dans quelles ouvertures',
  theory: 'quand a t on quitte la theorie|j ai rate la theorie a quel moment|ou est ce que je sors de la theorie|jusqu ou c etait theorique|a quel coup on quitte le livre',
  chooseopening: 'je debute quel debut choisir|quoi apprendre contre d4|une ouverture pour debuter|avec quoi commencer mes parties|quel debut de partie apprendre|recommande un repertoire|je joue quoi au premier coup en general|je commence par quelle ouverture|quelle ouverture je devrais apprendre|conseille moi une ouverture|quelle ouverture pour les noirs|quoi jouer contre e4|quoi jouer contre d4|une ouverture pour attaquer|une ouverture solide pour debutant',
  similar: 'cela me rappelle une autre partie|une partie qui ressemble a celle ci|ai je deja eu une position proche|ai je deja joue cette position|une partie similaire|j ai deja vu ca|d autres parties comme celle ci|est ce deja arrive',
  compare: 'je vais mieux qu il y a un mois|je suis meilleur qu avant|j ai fait des progres ce mois|mon niveau s ameliore|c est mieux qu avant mes parties|compare mes 30 dernieres parties|est ce que je progresse|mon evolution|je m ameliore ou pas|compare avec avant|suis je meilleur qu avant|mes progres|mes tendances recentes',
  week: 'le point sur les sept jours|fais mon rapport de la semaine|bilan de la semaine|qu ai je fait cette semaine|mes parties des 7 derniers jours|ma semaine|comment s est passee ma semaine',
  weak: 'quoi travailler en priorite|qu est ce qui peche dans mon niveau|ou je suis le plus faible|qu est ce qui me fait perdre|mon probleme principal|je suis mauvais en quoi|ce que je dois corriger|mes lacunes|mon plus gros defaut|mes plus grosses faiblesses|je dois travailler quoi|quelles sont mes faiblesses|que dois je travailler|propose moi un objectif|donne moi un conseil|mes points faibles|sur quoi m entrainer|qu est ce que je rate souvent|mes points forts|ma plus grande faiblesse|mes erreurs recurrentes',
  stagnate: 'mon classement ne bouge pas|je joue tous les jours sans progresser|impossible de depasser 1000|je reste coince au meme niveau|mon elo ne bouge plus|je n avance plus|bloque depuis des semaines|je plafonne|j arrive pas a monter en elo|pourquoi je stagne|je stagne a 1200|je progresse plus|je suis bloque a 800 elo|pourquoi je monte pas|je sors pas de ce classement',
  colorloss: 'mes resultats avec les noirs sont mauvais|en deuxieme je perds presque toujours|quand j ai les blancs ca se passe mal|les noirs ca me reussit pas|je galere avec les blancs|avec les noirs je me fais battre|une couleur me pose probleme|pourquoi je perds avec les noirs|pourquoi je perds avec les blancs|je suis nul avec les noirs|mes parties avec les noirs se passent mal',
  recent: 'fais moi voir mes parties|affiche mes parties|mes derniers matchs|historique de mes parties|montre mes dernieres parties|mes parties recentes|mes dernieres defaites|ouvre ma derniere partie|liste mes victoires',
  stats: 'ma precision moyenne|mon elo|combien de nulles|je gagne souvent|mes chiffres|je perds beaucoup|mon bilan general|mes resultats en rapid|mon taux de victoire|j ai combien de victoires|mes statistiques|combien j ai gagne|mon taux de victoire|ma precision|mon elo|mon classement|combien de parties|resultats avec les blancs|resultats avec les noirs|en blitz je fais quoi|mes performances en finale',
  learn: 'comment marche le roque|comment marche|c est quoi|qu est ce que|explique moi|comment faire|comment jouer les finales|apprends moi|definition de|a quoi sert|comment fonctionne|comment mater avec|comment defendre|quelle est la difference entre|peut on',
  more: 'continue|j en veux plus|raconte en plus|va plus loin|creuse un peu|complete ta reponse|donne les details|vas y detaille|explique davantage|plus de details|developpe|dis en plus|precise|continue|et pourquoi|pourquoi|et ensuite|approfondis',
  simpler: 'je comprends rien|trop complique ton truc|c est pas clair|tu peux simplifier|j ai pas saisi|en francais facile|je suis perdu dans ton explication|j pige pas|je comprends pas|je n ai pas compris|refais plus simplement|plus simple|explique comme a un debutant|comment ca|c est a dire|hein|j ai rien compris',
  show: 'vas y affiche|mets le sur le plateau|dessine le|illustre sur l echiquier|montre|montre moi|fais voir|affiche le|vas y montre|montre sur l echiquier',
  example: 'donne un cas concret|illustre avec une position|tu peux me donner un cas|montre un exemple|donne moi un exemple|un exemple|tu as un exemple',
  avoid: 'comment s en premunir|comment contrer ca|comment ne pas tomber dedans|comment parer ca|comment je m en protege|comment je peux l eviter|comment s en proteger|comment eviter ca|comment je me defends contre ca|comment ne plus le faire',
  prev: 'et le coup d avant|celui d avant|le coup precedent|reviens en arriere',
  next: 'passe au coup d apres|et le prochain|le coup suivant|celui d apres|avance d un coup',
  otherside: 'et pour lui|pour l autre camp|et chez l adversaire|et pour les noirs|et pour les blancs|cote adverse|et pour lui|du point de vue de l adversaire',
  hint: 'mets moi sur la piste|un coup de pouce|je bloque sur le puzzle|guide moi sans repondre|une petite aide pour ce puzzle|aide moi sur l exercice|un indice|donne moi un indice|aide moi pour l exercice|explique moi cet exercice|sans la solution|mon coup ne marche pas|une piste',
  whatif: 'et si j avance le pion|et avec le cavalier|et si je joue|et si j avais joue|que se passe t il si je joue|est ce que je peux jouer|je voulais jouer|pourquoi pas|que penses tu de|c est bon si je joue|et pourquoi pas la dame|et si je prends',
  offtopic: 'recette de cuisine|comment preparer des lasagnes|il va pleuvoir|une serie a voir|je suis fatigue aujourd hui|ecris un poeme|installer un logiciel sur mon ordinateur|un restaurant pres de chez moi|quand sont les vacances|resoudre une equation|qui est le president|une chanson a ecouter|j ai mal a la tete|reserver un billet de train|comment maigrir|quel est le prix du bitcoin|parle moi de l histoire de france|j ai faim',
} as const;
export type Intent = keyof typeof EXAMPLES;

/** Families of words that mean the same thing in chess talk: an unseen member counts like a seen one. */
const FAMILIES: [string, string][] = [
  ['danger', 'menace danger dangereux attention mefier risque risquer craindre crains prepare preparer mijote trame piege pieger coup guette vise'],
  ['best', 'meilleur meilleure mieux ideal preferable optimal conseille conseilles suggestion choix choisir'],
  ['mistake', 'erreur gaffe faute boulette mauvais mauvaise nul horrible catastrophe rate loupe gache craque grave imprecision'],
  ['weakness', 'faiblesse faible defaut lacune probleme point noir peche cloche corriger ameliorer travailler priorite bosser'],
  ['stuck', 'stagne stagner bloque bloquer coince scotche plateau plafonne palier cap depasser bouge monte change'],
  ['gain', 'gagner gagne gagnant victoire emporter conclure conclusion finir terminer achever plier'],
  ['loss', 'perdre perds perdu defaite battre demonter galere rame reussit reussissent'],
  ['easy', 'simple simplement simplifier clair comprends compris comprendre saisi complique'],
  ['deeper', 'detail detaille developpe davantage plus approfondis creuse pousse continue complete'],
  ['protect', 'proteger protege eviter evite contrer parer bloquer premunir defendre'],
  ['aid', 'indice piste aide tuyau coup de pouce puzzle exercice'],
  ['display', 'montre montrer affiche afficher voir dessine illustre plateau echiquier fleche'],
  ['free', 'gratuit gratuite gratter prise prendre piquer manger capturer protection defendue attaquee'],
  ['worth', 'materiel matos points pieces egalite avance retard'],
  ['games', 'parties matchs historique dernieres derniers'],
  ['level', 'elo classement niveau progresse progres rating'],
  ['idea', 'plan strategie idee direction objectif position situation cote'],
  ['story', 'resume recap bilan debrief retenir retiens grandes lignes important essentiel'],
  ['start', 'apprendre commencer debute debuter repertoire ouverture debut'],
  ['foe', 'adversaire adverse opposant il lui son sa ses gars mec face'],
  ['self', 'je j moi me mon ma mes'],
  ['pieceword', 'pion cavalier fou tour dame reine roi'],
  ['other', 'recette cuisine meteo pluie film serie musique chanson foot football devoir maths physique histoire poeme mail restaurant vacances telephone prix ordinateur logiciel president capitale pays chat chien train velo argent'],
];
const FAMILY = new Map<string, string[]>();
export const stem = (w: string) => (w.length > 4 ? w.replace(/(ements?|ations?|antes?|ants?|euses?|eux|ees?|es|er|ez|ais|ait|aient|ons|ent|[esxt])$/, '') : w.replace(/[sx]$/, ''));
for (const [family, words] of FAMILIES) for (const w of words.split(' ')) { const k = stem(w); FAMILY.set(k, [...(FAMILY.get(k) ?? []), family]); learnWords(w); }

/** Words that carry little meaning of their own weigh less than the rest. */
const COMMON = new Set('le la les de des du un une est ce que qu c j je tu il a y en et ou mon ma mes ton ta tes moi me t l d s n quoi ca cette ces fait faire dois peux faut suis ai elle on'.split(' '));

function features(text: string): [string, number][] {
  const out = new Map<string, number>();
  const add = (k: string, v: number) => out.set(k, (out.get(k) ?? 0) + v);
  const words = text.split(' ').filter(Boolean);
  words.forEach((w, i) => {
    const weight = COMMON.has(w) ? 0.35 : 1, s = stem(w);
    add(`w:${s}`, 1.6 * weight);
    for (const f of FAMILY.get(s) ?? []) add(`f:${f}`, f === 'self' || f === 'foe' || f === 'pieceword' ? 0.8 : 2);
    if (/^[a-h][1-8]$/.test(w)) add('e:square', 2);
    if (i) add(`p:${stem(words[i - 1])} ${s}`, 0.9);
    const g = ` ${w} `;
    for (let k = 0; k + 3 <= g.length; k++) add(g.slice(k, k + 3), (0.5 * weight) / Math.sqrt(w.length));
  });
  add(`n:${words.length <= 2 ? 'short' : words.length <= 6 ? 'mid' : 'long'}`, 0.6);
  if (words.length) add(`first:${stem(words[0])}`, 0.8);
  const norm = Math.sqrt([...out.values()].reduce((a, v) => a + v * v, 0)) || 1;
  return [...out].map(([k, v]) => [k, v / norm]);
}

const LABELS = Object.keys(EXAMPLES) as Intent[];
const SENTENCES = LABELS.flatMap((intent, label) => EXAMPLES[intent].split('|').map((text) => ({ intent, label, text })));
for (const s of SENTENCES) learnWords(s.text);

interface Model { index: Map<string, number>; weights: Float32Array; samples: { label: number; x: [number, number][] }[]; exact: Map<string, Intent>; }
let model: Model | null = null;

function softmax(z: Float32Array) {
  let max = -Infinity, sum = 0;
  for (const v of z) if (v > max) max = v;
  for (let i = 0; i < z.length; i++) sum += z[i] = Math.exp(z[i] - max);
  for (let i = 0; i < z.length; i++) z[i] /= sum;
  return z;
}
const score = (m: Model, x: [number, number][]) => {
  const z = new Float32Array(LABELS.length);
  for (const [f, v] of x) for (let c = 0, at = f * LABELS.length; c < LABELS.length; c++, at++) z[c] += m.weights[at] * v;
  return softmax(z);
};

/** Multiclass logistic regression, always trained in the same order so that it always answers the same way. */
export function train(): Model {
  if (model) return model;
  const index = new Map<string, number>(), exact = new Map<string, Intent>();
  const samples = SENTENCES.map(({ intent, label, text }) => {
    const tidy = normalize(text);
    exact.set(tidy, intent); exact.set(flat(text), intent);
    return { label, x: features(tidy).map(([k, v]) => { let i = index.get(k); if (i === undefined) index.set(k, (i = index.size)); return [i, v] as [number, number]; }) };
  });
  const m: Model = { index, samples, exact, weights: new Float32Array(index.size * LABELS.length) };
  const order = samples.map((_, i) => i);
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let epoch = 0; epoch < 22; epoch++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const rate = 2.5 / (1 + epoch * 0.15);
    for (const at of order) {
      const s = samples[at], p = score(m, s.x);
      for (let c = 0; c < LABELS.length; c++) {
        const step = rate * ((c === s.label ? 1 : 0) - p[c]);
        if (Math.abs(step) < 0.002) continue;
        for (const [f, v] of s.x) m.weights[f * LABELS.length + c] += step * v;
      }
    }
  }
  return (model = m);
}

export interface Reading {
  intent: Intent;
  /** 1 for a sentence it learned; otherwise how sure it is, between 0 and 1. */
  score: number;
  second: Intent; third: Intent;
}

/** The classifier's vote, averaged with the resemblance to the closest learned sentences. */
export function classify(text: string): Reading {
  const m = train(), tidy = normalize(text);
  const known = m.exact.get(tidy) ?? m.exact.get(flat(text));
  const x = features(tidy).flatMap(([k, v]) => { const i = m.index.get(k); return i === undefined ? [] : [[i, v] as [number, number]]; });
  const p = score(m, x), mine = new Map(x);
  const near = new Float32Array(LABELS.length);
  for (const s of m.samples) {
    let dot = 0;
    for (const [f, v] of s.x) dot += v * (mine.get(f) ?? 0);
    if (dot > near[s.label]) near[s.label] = dot;
  }
  const closest = Math.max(...near);
  const vote = softmax(near.map((v) => v * 9));
  const all = LABELS.map((intent, c) => [intent, 0.55 * p[c] + 0.45 * vote[c]] as const).sort((a, b) => b[1] - a[1]);
  if (known) return { intent: known, score: 1, second: all[0][0] === known ? all[1][0] : all[0][0], third: all[2][0] };
  // a sentence that looks like nothing learned cannot be a sure reading
  return { intent: all[0][0], score: Math.min(0.99, all[0][1] * Math.min(1, 0.35 + closest * 1.6)), second: all[1][0], third: all[2][0] };
}
