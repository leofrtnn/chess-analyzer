/** "Show me what this number is made of": any figure can open the games or the positions behind it. */
export interface Spot { gameId: string; ply: number; label: string; }
export interface Focus { title: string; ids?: string[]; spots?: Spot[]; }

let open: (f: Focus) => void = () => undefined;
export const onExplore = (fn: (f: Focus) => void) => { open = fn; };
export const explore = (f: Focus) => open(f);
