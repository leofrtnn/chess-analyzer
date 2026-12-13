/** Tidies what a player types before anything tries to understand it: accents, chat shorthand, typos. */
export const flat = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'\-]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const SHORT: [RegExp, string][] = [
  [/\bkoi\b/g, 'quoi'], [/\bpa\b/g, 'pas'], [/\bfe\b/g, 'fait'], [/\bcom\b/g, 'comme'], [/\bcou\b/g, 'coup'], [/\brisk\b/g, 'risque'], [/\bprio\b/g, 'priorite'], [/\bdvlp\b/g, 'developpe'], [/\bmat+\b/g, 'mat'],
  [/\b(pk|pq|pkoi|pourkoi|pourqoi|prq)\b/g, 'pourquoi'], [/\b(g|jai|j ai) fe\b/g, 'j ai fait'], [/\bg\b(?! [1-8])/g, 'j ai'], [/\b(c|se|ces) (koi|quoi)\b/g, 'c est quoi'], [/\bkoi\b/g, 'quoi'],
  [/\bjsp\b/g, 'je sais pas'], [/\b(stp|svp|plz)\b/g, ''], [/\b(mtn|mnt)\b/g, 'maintenant'], [/\bqd\b/g, 'quand'], [/\bbcp\b/g, 'beaucoup'], [/\bt(u)? (es|as) sur\b/g, 'tu es sur'],
  [/\b(ke|kil|qil)\b/g, 'que'], [/\bya\b/g, 'il y a'], [/\b(pr|pour)\b/g, 'pour'], [/\bds\b/g, 'dans'], [/\bavc\b/g, 'avec'], [/\bjpeux\b|\bjpp\b/g, 'je peux'], [/\bchuis\b|\bchui\b/g, 'je suis'],
  [/\b(slt|bjr)\b/g, 'salut'], [/\bcimer\b/g, 'merci'], [/\bboulette\b/g, 'gaffe'], [/\bloupe\b/g, 'rate'], [/\bgratos\b/g, 'gratuit'], [/\bbosser\b/g, 'travailler'], [/\bgame\b/g, 'partie'], [/\bexo\b/g, 'exercice'], [/\bwinrate\b/g, 'taux de victoire'], [/\bcomprend\b/g, 'comprends'], [/\bsafe\b/g, 'en securite'], [/\bjarrive\b/g, 'j arrive'], [/\bjai\b/g, 'j ai'], [/\bcest\b/g, 'c est'],
  [/\bmat1\b/g, 'mat en 1'], [/\b(nul|naze|pourri|claque|eclate)\b(?! partie)/g, 'mauvais'], [/\bpartie nulle\b/g, 'nulle'], [/\bgafe\b|\bgaff\b|\bblunder\b/g, 'gaffe'], [/\bbest\b/g, 'meilleur'], [/\bfork\b/g, 'fourchette'], [/\bpin\b/g, 'clouage'], [/\bcheckmate\b/g, 'echec et mat'],
];

/** Damerau-Levenshtein distance, stopped as soon as it exceeds `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1);
      row.push(v);
    }
    if (Math.min(...row) > max) return max + 1;
    two = one; one = row;
  }
  return one[b.length];
}

/** How a French word roughly sounds: "travaié" and "travailler" meet here. */
export const sound = (w: string) => w.replace(/ph/g, 'f').replace(/qu|ck|k/g, 'c').replace(/eau|au/g, 'o').replace(/ai|ei/g, 'e').replace(/y/g, 'i').replace(/ill/g, 'i').replace(/(er|ez|et|es|ent|[estxzp])$/, 'e').replace(/(.)\1+/g, '$1').replace(/h/g, '').replace(/e$/, '');
const sounds = new Map<string, string>();

const vocabulary = new Set<string>();
export function learnWords(text: string) { for (const w of flat(text).split(' ')) if (w.length >= 3) { vocabulary.add(w); if (w.length >= 4 && !sounds.has(sound(w))) sounds.set(sound(w), w); } }
/** Real words that must not be "corrected" into a chess word. */
learnWords('recette crepes capitale espagne maths meteo film musique blague voiture cuisine devoir histoire pays temps avoir etre faire cette comme alors aussi encore depuis avant apres sans chez tout tous toute rien quel quelle votre notre leur plus moins tres bien mal mon ton son mes tes ses nos vos');
/** Everyday words: without them the corrector turns "vraiment" into a chess word that merely sounds close. */
learnWords('vraiment vrai serieux impossible possible certain certaine enfin ensuite puis maintenant toujours jamais souvent parfois peut etre beaucoup assez trop vite lentement surtout plutot vraiment tellement carrement franchement simplement exactement pareil meme autre autres chaque quelques plusieurs chose choses truc personne monde jour jours semaine mois annee soir matin maison ecole travail ami amie mere pere frere soeur enfant gens monsieur madame aimer adore deteste prefere penser crois croire trouver chercher donner prendre mettre venir partir rester sortir entrer parler demander repondre attendre regarder ecouter manger boire dormir acheter vendre payer ouvrir fermer commencer finir arreter continuer oublier rappeler expliquer montrer apprendre comprendre capte compris suivi quand comment pourquoi combien parce donc pourtant cependant sinon pendant contre entre vers chez dessus dessous devant derriere gauche droite haut bas grand petit nouveau vieux premier dernier bon bonne mauvais facile difficile dur simple clair claire');

function fix(word: string) {
  if (word.length < 4 || vocabulary.has(word) || /\d/.test(word)) return word;
  const alike = sounds.get(sound(word));
  if (alike) return alike;
  const max = word.length >= 7 ? 2 : 1;
  let best = word, score = max + 1;
  for (const v of vocabulary) {
    const d = distance(word, v, max);
    // among equally close words, the one that starts the same way is the likely one
    const s = d + (v[0] === word[0] ? 0 : 0.5);
    if (d <= max && s < score) { best = v; score = s; }
  }
  return best;
}

export function normalize(raw: string): string {
  let s = flat(raw);
  for (const [from, to] of SHORT) s = s.replace(from, to);
  return s.split(' ').filter(Boolean).map(fix).join(' ');
}
