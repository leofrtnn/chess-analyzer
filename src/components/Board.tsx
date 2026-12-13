import { useState } from 'react';
import { colorOf, legalMoves, parseFen, squareIndex, squareName, typeOf, type Move } from '../chess/chess';
import { PieceShape, PIECE_SETS, type PieceSet } from './pieces';

export interface Arrow { uci: string; color: string; }
export const BOARD_THEMES = { violet: ['#dcdcf0', '#7b74ab', 'Violet'], blue: ['#dbe7f3', '#5d84ab', 'Bleu'], green: ['#ecebd3', '#739552', 'Vert'], wood: ['#ecd8b6', '#a9774f', 'Bois'] } as const;
export type BoardTheme = keyof typeof BOARD_THEMES;
export interface Look { theme: BoardTheme; pieces: PieceSet; }

export function loadLook(): Look {
  try {
    const v = JSON.parse(localStorage.getItem('look') ?? '') as Look;
    if (v.theme in BOARD_THEMES && v.pieces in PIECE_SETS) return v;
  } catch { /* first visit */ }
  return { theme: 'violet', pieces: 'classic' };
}

export function Board({ fen, flipped, arrows = [], last, badge, marks = [], look = { theme: 'violet', pieces: 'classic' }, onMove }: {
  fen: string; flipped: boolean; arrows?: Arrow[]; last?: { from: number; to: number }; badge?: { color: string; icon: string };
  marks?: { square: number; color: string }[]; look?: Look; onMove?: (m: Move) => void;
}) {
  const pos = parseFen(fen);
  const [picked, setPicked] = useState<{ fen: string; from: number } | null>(null);
  const selected = picked?.fen === fen ? picked.from : -1;
  const targets = selected >= 0 ? legalMoves(pos).filter((m) => m.from === selected && (!m.promotion || m.promotion === 'q')) : [];
  const [light, dark] = BOARD_THEMES[look.theme];
  const xy = (i: number) => (flipped ? [7 - (i % 8), 7 - (i >> 3)] : [i % 8, i >> 3]);
  const tap = (i: number) => {
    if (!onMove) return;
    const move = targets.find((m) => m.to === i);
    if (move) { setPicked(null); onMove(move); return; }
    setPicked(pos.board[i] && colorOf(pos.board[i]) === pos.turn && i !== selected ? { fen, from: i } : null);
  };
  return (
    <svg viewBox="0 0 800 800" className="block w-full select-none overflow-hidden rounded-lg shadow-xl shadow-black/40" role="img" aria-label={`Échiquier, position ${fen}`}>
      {pos.board.map((_, i) => {
        const [x, y] = xy(i), isLight = (i % 8 + (i >> 3)) % 2 === 0;
        return (
          <g key={i} data-square={squareName(i)} onClick={() => tap(i)} style={{ cursor: onMove ? 'pointer' : undefined }}>
            <rect x={x * 100} y={y * 100} width="100" height="100" fill={isLight ? light : dark} />
            {last && (i === last.from || i === last.to) && <rect x={x * 100} y={y * 100} width="100" height="100" fill="#f5d94e" opacity=".45" />}
            {i === selected && <rect x={x * 100 + 4} y={y * 100 + 4} width="92" height="92" fill="#3b82f6" fillOpacity=".4" stroke="#1d4ed8" strokeWidth="8" />}
            {marks.filter((m) => m.square === i).map((m, k) => <circle key={k} cx={x * 100 + 50} cy={y * 100 + 50} r="46" fill={m.color} fillOpacity=".3" stroke={m.color} strokeWidth="6" />)}
            {x === 0 && <text x="5" y={y * 100 + 21} fontSize="18" fontWeight="700" fill={isLight ? dark : light}>{8 - (i >> 3)}</text>}
            {y === 7 && <text x={x * 100 + 85} y="793" fontSize="18" fontWeight="700" fill={isLight ? dark : light}>{'abcdefgh'[i % 8]}</text>}
          </g>
        );
      })}
      {pos.board.map((p, i) => {
        if (!p) return null;
        const [x, y] = xy(i);
        let style: React.CSSProperties | undefined;
        if (last && i === last.to) {
          const [fx, fy] = xy(last.from);
          style = { '--dx': `${(fx - x) * 100}px`, '--dy': `${(fy - y) * 100}px` } as React.CSSProperties;
        }
        return (
          <g key={style ? `${fen}${i}` : i} transform={`translate(${x * 100} ${y * 100})`} pointerEvents="none">
            <g className={style ? 'slide' : undefined} style={style}><PieceShape type={typeOf(p)} color={colorOf(p)} set={look.pieces} /></g>
          </g>
        );
      })}
      {targets.map((m) => { const [x, y] = xy(m.to); return <circle key={m.to} pointerEvents="none" cx={x * 100 + 50} cy={y * 100 + 50} r={m.captured ? 45 : 15} fill={m.captured ? 'none' : '#111827'} stroke={m.captured ? '#111827' : 'none'} strokeWidth="8" opacity=".35" />; })}
      {arrows.map(({ uci, color }, k) => {
        const [fx, fy] = xy(squareIndex(uci.slice(0, 2))), [tx, ty] = xy(squareIndex(uci.slice(2, 4)));
        const x1 = fx * 100 + 50, y1 = fy * 100 + 50, x2 = tx * 100 + 50, y2 = ty * 100 + 50;
        const a = Math.atan2(y2 - y1, x2 - x1), head = (d: number, w: number) => `${x2 - d * Math.cos(a) - w * Math.sin(a)},${y2 - d * Math.sin(a) + w * Math.cos(a)}`;
        return <g key={k} fill={color} opacity=".82" pointerEvents="none"><line x1={x1} y1={y1} x2={x2 - 30 * Math.cos(a)} y2={y2 - 30 * Math.sin(a)} stroke={color} strokeWidth="15" strokeLinecap="round" /><polygon points={`${x2},${y2} ${head(40, 25)} ${head(40, -25)}`} /></g>;
      })}
      {badge && last && (() => { const [x, y] = xy(last.to), cx = Math.min(776, x * 100 + 86), cy = Math.max(24, y * 100 + 14); return <g pointerEvents="none"><circle cx={cx} cy={cy} r="23" fill={badge.color} stroke="#0f1020" strokeWidth="3" /><text x={cx} y={cy + 8} textAnchor="middle" fontSize="23" fontWeight="800" fill="#0f1020">{badge.icon}</text></g>; })()}
    </svg>
  );
}
