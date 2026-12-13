/** Original vector piece set drawn for NeuilleChess (100 x 100 units). */
import type { PieceType } from '../chess/chess';

const BASE = 'M24 90q-2 -9 8 -11h36q10 2 8 11q-26 4 -52 0z';
const SHAPES: Record<PieceType, { body: string; detail?: string }> = {
  p: { body: 'M50 20a13 13 0 0 1 8 23q8 3 8 9H58q0 17 11 27H31q11 -10 11 -27H34q0 -6 8 -9a13 13 0 0 1 8 -23z' },
  r: { body: 'M28 22h11v8h6v-8h10v8h6v-8h11v20l-8 7l3 30H33l3 -30l-8 -7z', detail: 'M36 49h28M35 70h30' },
  b: { body: 'M50 10a6 6 0 0 1 4 11q17 13 16 29q-1 9 -10 13l3 6H37l3 -6q-9 -4 -10 -13q-1 -16 16 -29a6 6 0 0 1 4 -11zM37 69h26l6 10H31z', detail: 'M56 31L45 46' },
  n: { body: 'M32 79q-1 -16 13 -28q-8 5 -13 4l-6 6q-8 -2 -9 -10q8 -10 13 -20q4 -10 14 -14l1 -10l10 8q22 4 24 30q2 20 -6 34z', detail: 'M38 31a2.5 2.5 0 1 0 .1 0M22 52l5 -3M57 24q12 10 9 36' },
  q: { body: 'M30 79q6 -12 2 -20L18 29q3 -5 8 -2l11 19l5 -27q4 -4 8 0l0 0l5 27l5 -27q4 -4 8 0l-2 27l11 -19q5 -3 8 2L68 59q-4 8 2 20z', detail: 'M33 59q17 -6 34 0' },
  k: { body: 'M46 8h8v8h8v8h-8v9q8 1 8 10q16 -9 22 3q4 13 -16 23l3 10H29l3 -10q-20 -10 -16 -23q6 -12 22 -3q0 -9 8 -10v-9h-8v-8h8z', detail: 'M34 67q16 -5 32 0M50 43v18' },
};
export type PieceSet = 'classic' | 'contrast' | 'neon';
export const PIECE_SETS: Record<PieceSet, { label: string; w: [string, string]; b: [string, string] }> = {
  classic: { label: 'Classiques', w: ['#fbfaf7', '#2a2735'], b: ['#35313f', '#0f0d15'] },
  contrast: { label: 'Contraste', w: ['#ffffff', '#000000'], b: ['#000000', '#ffffff'] },
  neon: { label: 'Néon', w: ['#e0fbff', '#0891b2'], b: ['#3b1d75', '#c4b5fd'] },
};

export function PieceShape({ type, color, set = 'classic' }: { type: PieceType; color: 'w' | 'b'; set?: PieceSet }) {
  const [fill, stroke] = PIECE_SETS[set][color], { body, detail } = SHAPES[type];
  const detailColor = color === 'w' ? stroke : set === 'contrast' ? '#fff' : '#a9a3bd';
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d={body} fill={fill} stroke={stroke} strokeWidth="3.2" />
      <path d={BASE} fill={fill} stroke={stroke} strokeWidth="3.2" />
      {detail && <path d={detail} fill="none" stroke={detailColor} strokeWidth="3" />}
    </g>
  );
}
