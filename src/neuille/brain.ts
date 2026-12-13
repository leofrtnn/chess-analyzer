/**
 * Neuille's own language understanding: a tiny text classifier written and trained for NeuilleChess.
 * It learns from the example sentences below when the page opens (a few milliseconds): no model to download,
 * no server, no quota. Features are words and groups of letters, so typos and missing accents are tolerated.
 */
import { flat, learnWords, normalize } from './text';
export const plain = flat;

const EXAMPLES = {
  greet: 'salut toi|salut|bonjour|coucou neuille|hello|hey|yo|bonsoir|ca va',
  thanks: 'merci|merci beaucoup|super merci|top merci neuille|genial|parfait|ok merci',
  help: 'tu fais quoi toi|aide|aide moi|que sais tu faire|tu peux faire quoi|comment tu marches|qui es tu|a quoi tu sers|quelles questions je peux poser',
  best: 'qu est ce que j aurais du faire|tu jouerais quoi a ma place|c etait quoi le bon coup|j aurais du jouer quoi|quel etait le bon choix|donne moi le bon coup|que faire maintenant|je bouge quoi|propose un coup|quoi de mieux|fallait jouer quoi|tu aurais fait comment|quel coup choisir|indique moi quoi jouer|qu y a t il de mieux ici|il y a quoi de mieux|quel est le meilleur coup|que dois je jouer|quoi jouer ici|quel coup jouer|trouve le meilleur coup|tu jouerais quoi|qu est ce que je fais maintenant|donne moi la solution|montre la meilleure variante|calcule la suite|comment continuer|c etait quoi le meilleur coup|et apres je joue quoi|j avais mieux|est ce que j avais un meilleur coup|c etait mieux|quel coup aurais tu joue',
  why: 'mon coup vaut quoi|c est nul ce que j ai fait|ce coup est il correct|j ai bien joue la|il est comment mon coup|ton avis sur ce coup|en quoi c est faux|qu est ce qui cloche|pourquoi ca marche pas|quel est le souci avec ce coup|note ce coup|pourquoi stockfish n aime pas|pourquoi ce coup est il mauvais|pourquoi c est une erreur|pourquoi c est une gaffe|explique ce coup|qu est ce qui ne va pas avec ce coup|c etait bien ce coup|pourquoi ce coup|ou est le probleme|qu est ce que j ai rate|c est quoi mon erreur|pourquoi ce n est pas bon|analyse mon dernier coup|pourquoi mon coup est mauvais|pourquoi c est mauvais|qu est ce que ca donne ce coup',
  blunder: 'c est grave ce que j ai joue|j ai fait une grosse gaffe|j ai fait une gaffe ou pas|est ce que c est une gaffe|j ai fait une erreur|c etait une gaffe|ou sont mes gaffes|a quel moment j ai gaffe|quand est ce que j ai fait n importe quoi|c est quoi ma pire erreur',
  whybest: 'pourquoi le moteur veut echanger|pourquoi stockfish propose ca|pourquoi ce coup est le meilleur|a quoi sert le coup du moteur|pourquoi le meilleur coup c est celui la|pourquoi il recommande ca|c est quoi l idee du moteur|pourquoi lui',
  mate: 'y avait moyen de mater|je pouvais faire mat|il y avait un mat quelque part|un mat est possible|j ai oublie un mat|j ai rate un mat|il y a un mat|j avais un mat ou pas|est ce qu il y avait un mat|y a t il un mat|est ce qu il y a un mat|j ai rate un mat|je peux mater|il y a mat ici|ou est le mat',
  matein: 'en combien de coups|mat en combien|combien de coups pour mater|c est un mat en combien',
  forcemate: 'comment je pouvais le forcer|comment mater ici|montre moi le mat|comment forcer le mat|donne la suite du mat|comment on fait pour mater',
  save: 'j aurais pu eviter la defaite|il y avait moyen de tenir|la defaite etait evitable|ou la partie a bascule|je pouvais sauver la partie|est ce que je pouvais gagner|j aurais pu gagner|la partie etait sauvable|je pouvais faire nulle|a quel moment j ai perdu la partie|pourquoi j ai perdu cette partie|j etais gagnant',
  win: 'aide moi a conclure|comment je conclus|comment l achever|je termine comment|comment transformer l avantage|comment profiter de ma position|comment je gagne cette position|comment gagner ici|comment convertir cet avantage|je fais comment pour gagner|comment finir la partie',
  lostpiece: 'pourquoi j ai perdu ma dame|pourquoi j ai perdu mon cavalier|comment j ai perdu ma tour|a quel moment j ai perdu mon fou|ou est passee ma dame',
  badpiece: 'pourquoi mon cavalier est mauvais ici|mon fou est mauvais|ma tour sert a rien|que faire de mon cavalier|ma dame est mal placee|quelle est ma pire piece|comment activer mon fou',
  threats: 'de quoi je dois me mefier|il a une idee derriere la tete|a quoi faire attention|qu est ce qui me guette|il va faire quoi ensuite|je crains quoi|qu est ce qu il vise|c est quoi son intention|y a un piege|il cherche quoi|qu est ce qui me pend au nez|attention a quoi|montre moi les menaces|que menace l adversaire|quelle est la menace|est ce que je suis en danger|qu est ce qu il veut faire|quel est son plan|je risque quoi|il m attaque|a quoi il pense|qu est ce qu il prepare|il menace quoi|quelle menace dois je surveiller',
  plan: 'on part sur quoi comme plan|ca donne quoi la position|c est quoi l idee ici|comment voir cette position|que viser maintenant|quelle direction prendre|qui domine|c est equilibre|fais moi un diagnostic de la position|ton avis sur la position|je fais quoi comme plan|je suis mieux ou pas|qui a l avantage|quel plan adopter|que dois je faire dans cette position|donne moi un plan|comment jouer cette position|analyse la position|qu est ce qui se passe ici|qui est mieux|qui gagne|fais le point sur la position|quelle strategie|decris la position|explique la position|quel est le plan ici|quelle est l evaluation',
  material: 'qui a mange le plus de pieces|on a combien de pieces chacun|j ai perdu du materiel|qui est devant en pieces|on en est ou au niveau du materiel|qui a plus de materiel|combien de materiel|est ce que j ai une piece de plus|compte les points|bilan materiel|qui mene en materiel',
  king: 'faut que je protege mon roi|mon roi est a l abri|je dois mettre mon roi en securite|mon roi est fragile|le roi est bien place|mon roi risque quelque chose|mon roi est il en securite|est ce que mon roi est expose|securite du roi|dois je roquer|faut il roquer maintenant|mon roque est il solide|le roi adverse est il faible',
  pawns: 'comment sont mes pions|ma structure de pions|ai je des pions faibles|mes pions sont isoles|mes pions sont doubles|est ce que j ai un pion passe|parle moi de ma structure',
  hanging: 'j ai des pieces qui trainent|une piece sans defense|je peux capturer une piece|quelque chose est a prendre|j ai laisse une piece|je peux prendre quelque chose gratuit|je peux manger une piece|est ce qu une piece est en prise|quelle piece je peux prendre|y a t il une piece gratuite|est ce que je perds une piece|quelles pieces sont attaquees|qu est ce qui est pas defendu|piece non protegee',
  players: 'le niveau du gars en face|c est qui en face|il a combien l autre|la force de mon opposant|contre qui je joue|qui est mon adversaire|quel est son classement|quel elo a mon adversaire|j avais les blancs ou les noirs|qui sont les joueurs|quel est le resultat de la partie',
  drawings: 'que veulent dire mes fleches|regarde ma fleche|qu est ce que tu penses de mes dessins|la case que j ai entouree',
  summary: 'en gros il s est passe quoi|raconte moi la partie|fais le debrief|debriefe cette partie|que s est il passe dans cette partie|les points a retenir|le film de la partie|je retiens quoi de cette partie|les moments importants|qu est ce que je dois retenir de cette partie|resume la partie|resume moi cette partie|quelles sont les lecons|bilan de la partie|mes plus grosses erreurs dans cette partie|comment j ai joue|les moments cles',
  opening: 'elle s appelle comment cette defense|le nom de ce debut de partie|c est quel systeme|on est dans quelle ouverture|quelle est cette ouverture|quelle ouverture on joue|comment s appelle cette ouverture|quelle ouverture je joue le plus|quelles sont mes meilleures ouvertures|mes ouvertures|avec quelle ouverture je perds|c est dans quelles ouvertures',
  theory: 'j ai rate la theorie a quel moment|ou est ce que je sors de la theorie|jusqu ou c etait theorique|a quel coup on quitte le livre',
  chooseopening: 'une ouverture pour debuter|avec quoi commencer mes parties|quel debut de partie apprendre|recommande un repertoire|je joue quoi au premier coup en general|je commence par quelle ouverture|quelle ouverture je devrais apprendre|conseille moi une ouverture|quelle ouverture pour les noirs|quoi jouer contre e4|quoi jouer contre d4|une ouverture pour attaquer|une ouverture solide pour debutant',
  similar: 'une partie qui ressemble a celle ci|ai je deja eu une position proche|ai je deja joue cette position|une partie similaire|j ai deja vu ca|d autres parties comme celle ci|est ce deja arrive',
  compare: 'je suis meilleur qu avant|j ai fait des progres ce mois|mon niveau s ameliore|c est mieux qu avant mes parties|compare mes 30 dernieres parties|est ce que je progresse|mon evolution|je m ameliore ou pas|compare avec avant|suis je meilleur qu avant|mes progres|mes tendances recentes',
  week: 'fais mon rapport de la semaine|bilan de la semaine|qu ai je fait cette semaine|mes parties des 7 derniers jours|ma semaine|comment s est passee ma semaine',
  weak: 'ou je suis le plus faible|qu est ce qui me fait perdre|mon probleme principal|je suis mauvais en quoi|ce que je dois corriger|mes lacunes|mon plus gros defaut|mes plus grosses faiblesses|je dois travailler quoi|quelles sont mes faiblesses|que dois je travailler|propose moi un objectif|donne moi un conseil|mes points faibles|sur quoi m entrainer|qu est ce que je rate souvent|mes points forts|ma plus grande faiblesse|mes erreurs recurrentes',
  stagnate: 'impossible de depasser 1000|je reste coince au meme niveau|mon elo ne bouge plus|je n avance plus|bloque depuis des semaines|je plafonne|j arrive pas a monter en elo|pourquoi je stagne|je stagne a 1200|je progresse plus|je suis bloque a 800 elo|pourquoi je monte pas|je sors pas de ce classement',
  colorloss: 'les noirs ca me reussit pas|je galere avec les blancs|avec les noirs je me fais battre|une couleur me pose probleme|pourquoi je perds avec les noirs|pourquoi je perds avec les blancs|je suis nul avec les noirs|mes parties avec les noirs se passent mal',
  recent: 'fais moi voir mes parties|affiche mes parties|mes derniers matchs|historique de mes parties|montre mes dernieres parties|mes parties recentes|mes dernieres defaites|ouvre ma derniere partie|liste mes victoires',
  stats: 'je gagne souvent|mes chiffres|je perds beaucoup|mon bilan general|mes resultats en rapid|mon taux de victoire|j ai combien de victoires|mes statistiques|combien j ai gagne|mon taux de victoire|ma precision|mon elo|mon classement|combien de parties|resultats avec les blancs|resultats avec les noirs|en blitz je fais quoi|mes performances en finale',
  learn: 'comment marche le roque|comment marche|c est quoi|qu est ce que|explique moi|comment faire|comment jouer les finales|apprends moi|definition de|a quoi sert|comment fonctionne|comment mater avec|comment defendre|quelle est la difference entre|peut on',
  more: 'j en veux plus|raconte en plus|va plus loin|creuse un peu|complete ta reponse|donne les details|vas y detaille|explique davantage|plus de details|developpe|dis en plus|precise|continue|et pourquoi|pourquoi|et ensuite|approfondis',
  simpler: 'trop complique ton truc|c est pas clair|tu peux simplifier|j ai pas saisi|en francais facile|je suis perdu dans ton explication|j pige pas|je comprends pas|je n ai pas compris|refais plus simplement|plus simple|explique comme a un debutant|comment ca|c est a dire|hein|j ai rien compris',
  show: 'vas y affiche|mets le sur le plateau|dessine le|illustre sur l echiquier|montre|montre moi|fais voir|affiche le|vas y montre|montre sur l echiquier',
  example: 'donne un cas concret|illustre avec une position|tu peux me donner un cas|montre un exemple|donne moi un exemple|un exemple|tu as un exemple',
  avoid: 'comment contrer ca|comment ne pas tomber dedans|comment parer ca|comment je m en protege|comment je peux l eviter|comment s en proteger|comment eviter ca|comment je me defends contre ca|comment ne plus le faire',
  prev: 'et le coup d avant|celui d avant|le coup precedent|reviens en arriere',
  next: 'et le prochain|le coup suivant|celui d apres|avance d un coup',
  otherside: 'et chez l adversaire|et pour les noirs|et pour les blancs|cote adverse|et pour lui|du point de vue de l adversaire',
  hint: 'mets moi sur la piste|un coup de pouce|je bloque sur le puzzle|guide moi sans repondre|une petite aide pour ce puzzle|aide moi sur l exercice|un indice|donne moi un indice|aide moi pour l exercice|explique moi cet exercice|sans la solution|mon coup ne marche pas|une piste',
  whatif: 'et avec le cavalier|et si je joue|et si j avais joue|que se passe t il si je joue|est ce que je peux jouer|je voulais jouer|pourquoi pas|que penses tu de|c est bon si je joue|et pourquoi pas la dame|et si je prends',
} as const;
export type Intent = keyof typeof EXAMPLES;

/** Words that carry no meaning of their own weigh less than the rest. */
const COMMON = new Set('le la les de des du un une est ce que qu c j je tu il a y en et ou mon ma mes ton ta tes moi me t l d s n quoi ca cette ces fait faire dois peux faut suis ai elle on'.split(' '));
/** Different words for one idea count as the same clue, so unseen wordings still land near the right examples. */
const CONCEPTS: [string, RegExp][] = [
  ['danger', /\b(menace\w*|danger|attention|risque\w*|craint|craindre|prepare|piege)\b/], ['best', /\b(meilleur\w*|mieux jouer|fallait|du jouer)\b/],
  ['mistake', /\b(erreur\w*|gaffe\w*|faute|grave|mauvais\w*)\b/], ['flaw', /\b(faiblesse\w*|defaut\w*|points? faibles?|galere\w*|lacunes?)\b/],
  ['simple', /\b(simple\w*|simplement|pige\w*|comprends|compris|clair\w*)\b/], ['detail', /\b(detail\w*|developpe\w*|davantage|approfondi\w*)\b/],
  ['avoid', /\b(protege\w*|evite\w*|eviter|contrer|parer)\b/], ['help', /\b(indice|piste|aide\w*|coup de pouce|puzzle|exercice)\b/],
  ['why', /\b(pourquoi|raison)\b/], ['start', /\b(commence\w*|apprendre|debuter)\b/], ['stuck', /\b(stagne\w*|bloque|plateau|monte plus|progresse plus)\b/],
  ['summary', /\b(resume|recap\w*|bilan|retenir|retiens)\b/], ['show', /\b(montre\w*|affiche|fais voir)\b/], ['other', /\b(adversaire|adverse|chez lui|en face)\b/],
];

function features(text: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, v: number) => out.set(k, (out.get(k) ?? 0) + v);
  const words = plain(text).split(' ').filter(Boolean);
  const whole = words.join(' ');
  for (const [name, r] of CONCEPTS) if (r.test(whole)) add(`c:${name}`, 2);
  words.forEach((w, i) => {
    const weight = COMMON.has(w) ? 0.3 : 1;
    add(`w:${w}`, 2 * weight);
    if (i) add(`p:${words[i - 1]} ${w}`, 1);
    const s = ` ${w} `;
    for (let k = 0; k + 3 <= s.length; k++) add(s.slice(k, k + 3), (0.7 * weight) / Math.sqrt(w.length));
  });
  return out;
}

const samples = (Object.entries(EXAMPLES) as [Intent, string][]).flatMap(([intent, list]) => list.split('|').map((text) => ({ intent, text, f: features(text) })));
for (const s of samples) learnWords(s.text);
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

export function classify(text: string): { intent: Intent; score: number; second?: Intent } {
  const tidy = normalize(text);
  const exact = samples.find((s) => flat(s.text) === tidy);
  if (exact) return { intent: exact.intent, score: 1 };
  const q = weigh(features(tidy));
  const best = new Map<Intent, number[]>();
  for (const s of samples) {
    let dot = 0;
    for (const [k, v] of q) dot += v * (s.f.get(k) ?? 0);
    const two = best.get(s.intent) ?? [0, 0];
    if (dot > two[0]) two.splice(0, 2, dot, two[0]); else if (dot > two[1]) two[1] = dot;
    best.set(s.intent, two);
  }
  const [[intent, two], next] = [...best].sort((a, b) => b[1][0] + 0.3 * b[1][1] - a[1][0] - 0.3 * a[1][1]);
  return { intent, score: two[0], second: next[0] };
}
