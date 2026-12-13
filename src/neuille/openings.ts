/** A short library of main openings: first moves only, with their ideas. It is not a full theory database. */
export interface Opening { name: string; keys: RegExp; moves: string; side: 'w' | 'b'; idea: string; white: string; black: string; trap?: string; style: 'attaque' | 'solide' | 'strategique'; }
const O = (name: string, keys: RegExp, moves: string, side: 'w' | 'b', style: Opening['style'], idea: string, white: string, black: string, trap?: string): Opening => ({ name, keys, moves, side, style, idea, white, black, trap });

export const OPENINGS: Opening[] = [
  O('la partie italienne', /italienne|giuoco/, 'e4 e5 Nf3 Nc6 Bc4', 'w', 'attaque', 'Développement rapide, le fou vise f7.', 'c3 puis d3 ou d4, roque, Te1.', 'Fc5 ou Cf6, d6, roque.', 'Après 3…Cd4, ne prends pas e5 : 4.Cxe5 Dg5 attaque le cavalier et g2.'),
  O('la partie espagnole', /espagnole|ruy/, 'e4 e5 Nf3 Nc6 Bb5', 'w', 'strategique', 'Pression sur le cavalier qui défend e5.', 'c3, d4, manœuvre Cbd2-f1-g3.', 'a6, Cf6, Fe7, b5, d6.'),
  O('la partie écossaise', /ecossaise|scotch/, 'e4 e5 Nf3 Nc6 d4', 'w', 'attaque', 'Les Blancs ouvrent le centre tout de suite.', 'Reprendre en d4 et développer vite.', 'exd4 puis Cf6 ou Fc5.'),
  O('la défense Petrov', /petrov|russe/, 'e4 e5 Nf3 Nf6', 'b', 'solide', 'Les Noirs contre-attaquent e4 au lieu de défendre e5.', 'Cxe5 puis Cf3.', 'd6 d’abord, puis Cxe4.', 'Après 3.Cxe5, ne reprends pas en e4 tout de suite : 3…Cxe4 4.De2 est dangereux pour toi.'),
  O('la défense sicilienne', /sicilienne/, 'e4 c5', 'b', 'attaque', 'Les Noirs disputent le centre sans symétrie.', 'Cf3 et d4, puis attaque sur l’aile roi.', 'Contre-jeu sur la colonne c et l’aile dame.'),
  O('la défense française', /francaise/, 'e4 e6 d4 d5', 'b', 'solide', 'Chaîne de pions solide au centre.', 'e5 ou Cc3, espace à l’aile roi.', 'Attaquer la base de la chaîne avec c5.'),
  O('la défense Caro-Kann', /caro|kann/, 'e4 c6 d4 d5', 'b', 'solide', 'Solide, et le fou c8 peut sortir avant e6.', 'e5 ou Cc3 pour garder de l’espace.', 'Sortir le fou en f5, puis e6 et c5.'),
  O('la défense scandinave', /scandinave/, 'e4 d5', 'b', 'attaque', 'Les Noirs attaquent e4 immédiatement.', 'exd5 puis Cc3 pour gagner un temps sur la dame.', 'Dxd5, Da5, c6, Ff5.'),
  O('le gambit dame', /gambit dame|gambit de la dame/, 'd4 d5 c4', 'w', 'strategique', 'Les Blancs attaquent le centre noir ; le pion c4 se récupère presque toujours.', 'Cc3, Cf3, Fg5, e3.', 'e6 ou c6, Cf6, Fe7.', 'Si les Noirs prennent en c4, qu’ils ne s’accrochent pas au pion : a4 puis Df3 peut gagner une pièce.'),
  O('le système de Londres', /londres|london/, 'd4 d5 Bf4', 'w', 'solide', 'Une installation solide et facile à apprendre.', 'e3, c3, Fd3, Cbd2, puis Ce5.', 'c5, Db6, Ff5 ou e6.'),
  O('la défense est-indienne', /est indienne|kings indian/, 'd4 Nf6 c4 g6', 'b', 'attaque', 'Les Noirs laissent le centre puis le frappent.', 'e4, Cc3, puis expansion à l’aile dame.', 'Fg7, d6, roque, e5 ou c5.'),
  O('la défense nimzo-indienne', /nimzo/, 'd4 Nf6 c4 e6 Nc3 Bb4', 'b', 'strategique', 'Le clouage du cavalier c3 contrôle e4.', 'e3 ou Dc2 pour éviter de doubler les pions.', 'Doubler les pions c, jouer c5 ou d5.'),
  O('la défense slave', /slave/, 'd4 d5 c4 c6', 'b', 'solide', 'Défend d5 sans enfermer le fou c8.', 'Cf3, Cc3, e3.', 'Cf6, dxc4 au bon moment, Ff5.'),
  O('l’ouverture anglaise', /anglaise/, 'c4', 'w', 'strategique', 'Contrôle de d5 depuis le côté.', 'Cc3, g3, Fg2.', 'e5, c5 ou Cf6.'),
];
/** The deepest line of the library that the game follows. */
export function recognise(moves: string[]) {
  let best: { opening: Opening; plies: number } | null = null;
  for (const opening of OPENINGS) {
    const line = opening.moves.split(' ');
    if (line.every((m, i) => moves[i]?.replace(/[+#]/g, '') === m) && (!best || line.length > best.plies)) best = { opening, plies: line.length };
  }
  return best;
}
export const openingFor = (q: string) => OPENINGS.find((o) => o.keys.test(q));
