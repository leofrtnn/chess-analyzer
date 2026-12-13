import { parseFen, squareIndex, typeOf, colorOf } from '../chess/chess';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
export interface Arrow { uci: string; color: string; }

export function Board({ fen, flipped, arrows = [], last, badge }: { fen: string; flipped: boolean; arrows?: Arrow[]; last?: { from: number; to: number }; badge?: { color: string; icon: string } }) {
  const { board } = parseFen(fen);
  const xy = (i: number) => (flipped ? [7 - (i % 8), 7 - (i >> 3)] : [i % 8, i >> 3]);
  return (
    <svg viewBox="0 0 800 800" className="w-full overflow-hidden rounded-xl" role="img" aria-label={`Chess position ${fen}`}>
      {board.map((_, i) => {
        const [x, y] = xy(i), light = (i % 8 + (i >> 3)) % 2 === 0;
        return <g key={i}>
          <rect x={x * 100} y={y * 100} width="100" height="100" fill={light ? '#cfd3ea' : '#6b6f9c'} />
          {last && (i === last.from || i === last.to) && <rect x={x * 100} y={y * 100} width="100" height="100" fill="#a3e635" opacity=".4" />}
          {x === 0 && <text x="5" y={y * 100 + 20} fontSize="17" fontWeight="700" fill={light ? '#6b6f9c' : '#cfd3ea'}>{8 - (i >> 3)}</text>}
          {y === 7 && <text x={x * 100 + 86} y="793" fontSize="17" fontWeight="700" fill={light ? '#6b6f9c' : '#cfd3ea'}>{'abcdefgh'[i % 8]}</text>}
        </g>;
      })}
      {board.map((p, i) => {
        if (!p) return null;
        const [x, y] = xy(i), white = colorOf(p) === 'w';
        // U+FE0E forces the text glyph instead of an emoji on phones
        return <text key={i} x={x * 100 + 50} y={y * 100 + 79} textAnchor="middle" fontSize="84" fill={white ? '#fff' : '#171923'} stroke={white ? '#2b2d42' : '#e5e7eb'} strokeWidth="2.5" paintOrder="stroke" style={{ fontFamily: '"Segoe UI Symbol","Noto Sans Symbols2","DejaVu Sans",serif' }}>{GLYPH[typeOf(p)] + '︎'}</text>;
      })}
      {arrows.map(({ uci, color }, k) => {
        const [fx, fy] = xy(squareIndex(uci.slice(0, 2))), [tx, ty] = xy(squareIndex(uci.slice(2, 4)));
        const x1 = fx * 100 + 50, y1 = fy * 100 + 50, x2 = tx * 100 + 50, y2 = ty * 100 + 50;
        const a = Math.atan2(y2 - y1, x2 - x1), head = (d: number, w: number) => `${x2 - d * Math.cos(a) - w * Math.sin(a)},${y2 - d * Math.sin(a) + w * Math.cos(a)}`;
        return <g key={k} fill={color} opacity=".8"><line x1={x1} y1={y1} x2={x2 - 30 * Math.cos(a)} y2={y2 - 30 * Math.sin(a)} stroke={color} strokeWidth="16" strokeLinecap="round" /><polygon points={`${x2},${y2} ${head(40, 26)} ${head(40, -26)}`} /></g>;
      })}
      {badge && last && (() => { const [x, y] = xy(last.to); return <g><circle cx={Math.min(778, x * 100 + 86)} cy={Math.max(22, y * 100 + 14)} r="21" fill={badge.color} /><text x={Math.min(778, x * 100 + 86)} y={Math.max(22, y * 100 + 14) + 8} textAnchor="middle" fontSize="23" fontWeight="800" fill="#0b0c10">{badge.icon}</text></g>; })()}
    </svg>
  );
}
