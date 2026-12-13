/** Five original vector piece sets drawn for NeuilleChess, on a 100 x 100 square. */
import type { PieceType } from '../chess/chess';
import type { PieceSet } from '../prefs';

export const PIECE_SETS: Record<PieceSet, string> = { staunton: 'Staunton classique', modern: 'Moderne', minimal: 'Minimaliste', elegant: 'Élégant', pixel: 'Pixel (geek)' };

type Shape = { body: string; lines?: string; dots?: [number, number, number][] };
// Staunton: turned pedestal with two rings, traditional head for each piece
const FOOT = 'M22 91q-2-8 7-9l3-6h36l3 6q9 1 7 9z';
const STAUNTON: Record<PieceType, Shape> = {
  p: { body: 'M50 17a13 13 0 0 1 8.5 22.8q6 1.700 6.5 6.200h-9q0 17 11 30H33q11-13 11-30h-9q0.500-4.500 6.500-6.200A13 13 0 0 1 50 17z', lines: 'M44 46h12M35 76h30' },
  r: { body: 'M27 18h10v8h8v-8h10v8h8v-8h10v19l-8 7q0 18 4 32H31q4-14 4-32l-8-7z', lines: 'M28 37h44M35 44h30M32 70h36' },
  n: { body: 'M33 76q-2-15 14-28q-7 5-13 3l-5 7q-9 0-11-9q9-11 13-21q4-9 13-12l0-10l10 8l5-7l2 10q18 10 18 33q0 16-6 26z', lines: 'M58 25q13 14 9 45M19 49l6-2M39 58q6-3 9-8', dots: [[40, 30, 3]] },
  b: { body: 'M50 9a5.500 5.500 0 0 1 3 10q18 14 17 31q-1 9-10 13l3 5q-4 3-6 3q2 2 6 5H37q4-3 6-5q-2 0-6-3l3-5q-9-4-10-13q-1-17 17-31a5.500 5.500 0 0 1 3-10z', lines: 'M57 27L45 45M39 63h22M37 76h26' },
  q: { body: 'M31 76q6-13 1-22L18 28l17 17l1-26l11 23l3-27l3 27l11-23l1 26l17-17l-14 26q-5 9 1 22z', lines: 'M33 55q17-7 34 0M34 69q16-6 32 0', dots: [[18, 25, 4.500], [36, 16, 4.500], [50, 12, 4.500], [64, 16, 4.500], [82, 25, 4.500]] },
  k: { body: 'M46 6h8v7h8v8h-8v10q9 1 9 11q15-9 22 3q6 13-13 24l2 7H26l2-7q-19-11-13-24q7-12 22-3q0-10 9-11V21h-8v-8h8z', lines: 'M29 69q21-8 42 0M50 46v17M40 32h20' },
};
// Modern: smooth solid volumes, no inner ornament
const BAR = 'M25 80h50a5 5 0 0 1 5 5v6H20v-6a5 5 0 0 1 5-5z';
const MODERN: Record<PieceType, Shape> = {
  p: { body: 'M50 26a12 12 0 1 1 0 24a12 12 0 0 1 0-24zM42 52h16l8 25H34z' },
  r: { body: 'M28 20h12v10h20V20h12v24H64v33H36V44h-8z' },
  n: { body: 'M34 77V52L18 57l-2-12l24-28l8 3l4-12l10 14q14 10 14 30v25z', dots: [[44, 34, 3.500]] },
  b: { body: 'M50 10q22 22 16 40q-3 10-10 12l6 15H38l6-15q-7-2-10-12q-6-18 16-40z', lines: 'M50 25v24' },
  q: { body: 'M22 24l16 20l12-30l12 30l16-20l-10 53H32z' },
  k: { body: 'M44 8h12v10h10v12H56v10h16q10 4 6 16l-12 21H34L22 56q-4-12 6-16h16V30H34V18h10z' },
};
// Minimal: a few plain geometric forms
const LINE = 'M28 82h44v8H28z';
const MINIMAL: Record<PieceType, Shape> = {
  p: { body: 'M50 36a11 11 0 1 1 0 22a11 11 0 0 1 0-22zM38 76l12-20l12 20z' },
  r: { body: 'M33 28h34v48H33z', lines: 'M44 28v12M56 28v12' },
  n: { body: 'M34 76V44l26-26v18h12v40z', dots: [[52, 40, 3]] },
  b: { body: 'M50 16l18 34l-18 26l-18-26z', lines: 'M50 32v18' },
  q: { body: 'M50 26a25 25 0 1 1 0 50a25 25 0 0 1 0-50z', dots: [[50, 17, 6]] },
  k: { body: 'M32 34h36v42H32z', lines: 'M50 42v24M40 52h20', dots: [] },
};
const CROSS = 'M46 14h8v8h8v7h-8v5h-8v-5h-8v-7h8z';
// Pixel: 12 x 12 bitmaps, one per piece
const PIXELS: Record<PieceType, string[]> = {
  p: ['....##....', '...####...', '...####...', '....##....', '...####...', '....##....', '...####...', '..######..', '.########.'],
  r: ['.##.##.##.', '.########.', '..######..', '..######..', '..######..', '..######..', '..######..', '.########.', '##########'],
  n: ['....#.#...', '...#####..', '..##.####.', '.########.', '####.####.', '.##.#####.', '...#####..', '..######..', '.########.'],
  b: ['....##....', '...##.#...', '..##.###..', '..#.####..', '..######..', '...####...', '....##....', '..######..', '.########.'],
  q: ['#...##...#', '##..##..##', '##.####.##', '.###..###.', '.########.', '..######..', '..#....#..', '..######..', '.########.'],
  k: ['....##....', '..######..', '....##....', '.##.##.##.', '##########', '###.##.###', '.########.', '..######..', '.########.'],
};
const pixelPath = (rows: string[]) => rows.map((r, y) => [...r.matchAll(/#+/g)].map((m) => `M${20 + m.index * 6} ${28 + y * 7}h${m[0].length * 6}v7h${-m[0].length * 6}z`).join('')).join('');
const PIXEL_PATHS = Object.fromEntries(Object.entries(PIXELS).map(([k, v]) => [k, pixelPath(v)])) as Record<PieceType, string>;

const INKS: Record<PieceSet, { w: [string, string, string]; b: [string, string, string] }> = {
  // fill, outline, inner lines
  staunton: { w: ['#fbf8f0', '#26222e', '#26222e'], b: ['#38333f', '#0d0b12', '#cfc8da'] },
  modern: { w: ['#f7f7fb', '#3b3655', '#3b3655'], b: ['#2b2740', '#0c0a15', '#e4e0f5'] },
  minimal: { w: ['#ffffff', '#111111', '#111111'], b: ['#161616', '#000000', '#ffffff'] },
  elegant: { w: ['#fdf6e3', '#8a6a24', '#b8902f'], b: ['#241c2e', '#c9a24b', '#e4c26d'] },
  pixel: { w: ['#f4f8ff', '#14213d', '#14213d'], b: ['#3b1d75', '#0b0620', '#c4b5fd'] },
};

export function PieceShape({ type, color, set = 'staunton' }: { type: PieceType; color: 'w' | 'b'; set?: PieceSet }) {
  const [fill, edge, ink] = INKS[set][color];
  if (set === 'pixel') return <g shapeRendering="crispEdges"><path d={PIXEL_PATHS[type]} fill={fill} stroke={edge} strokeWidth="4" paintOrder="stroke" /></g>;
  const shape = (set === 'modern' ? MODERN : set === 'minimal' ? MINIMAL : STAUNTON)[type];
  const base = set === 'modern' ? BAR : set === 'minimal' ? LINE : FOOT;
  const width = set === 'minimal' ? 3.5 : set === 'elegant' ? 2.6 : 3;
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d={shape.body} fill={fill} stroke={edge} strokeWidth={width} />
      {set === 'minimal' && type === 'k' && <path d={CROSS} fill={fill} stroke={edge} strokeWidth={width} />}
      <path d={base} fill={fill} stroke={edge} strokeWidth={width} />
      {shape.lines && <path d={shape.lines} fill="none" stroke={ink} strokeWidth={set === 'elegant' ? 2.4 : 2.8} />}
      {shape.dots?.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={set === 'elegant' ? ink : type === 'n' ? ink : fill} stroke={set === 'elegant' || type === 'n' ? 'none' : edge} strokeWidth={width} />)}
      {set === 'elegant' && <><path d="M31 85h38" fill="none" stroke={ink} strokeWidth="2.200" /><path d={FOOT} fill="none" stroke={ink} strokeWidth="0.800" /></>}
    </g>
  );
}
