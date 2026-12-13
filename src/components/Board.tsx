import { useRef, useState } from 'react';
import { colorOf, inCheck, legalMoves, parseFen, squareIndex, squareName, typeOf, type Move, type PieceType } from '../chess/chess';
import { NOTE_COLORS, notesFor, saveNotes, toggle, type Note } from './annotations';
import { PieceShape } from './pieces';
import { BOARD_THEMES, type Prefs } from '../prefs';
import { usePrefs } from '../usePrefs';

/** Arrows drawn by Neuille and the engine are dashed; the player's own are solid. */
export interface Arrow { uci: string; color: string; faint?: boolean; }
export function Board({ fen, flipped, arrows = [], last, badge, marks = [], look: preview, onMove, annotate }: {
  annotate?: boolean;
  fen: string; flipped: boolean; arrows?: Arrow[]; last?: { from: number; to: number }; badge?: { color: string; icon: string };
  marks?: { square: number; color: string }[]; look?: Prefs; onMove?: (m: Move) => void;
}) {
  const stored = usePrefs(), look = preview ?? stored;
  const pos = parseFen(fen);
  const checked = inCheck(pos) ? pos.board.indexOf(pos.turn === 'w' ? 'K' : 'k') : -1;
  const [picked, setPicked] = useState<{ fen: string; from: number } | null>(null);
  const selected = picked?.fen === fen ? picked.from : -1;
  const [promoting, setPromoting] = useState<{ fen: string; moves: Move[] } | null>(null);
  const [drag, setDrag] = useState<{ from: number; x: number; y: number } | null>(null);
  const press = useRef<{ from: number; x: number; y: number; wasSelected: boolean } | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const [, redraw] = useState(0);
  const [drawing, setDrawing] = useState(false);
  const [ink, setInk] = useState(NOTE_COLORS[0][0]);
  const stroke = useRef<{ from: number; color: string } | null>(null);
  const notes: Note[] = annotate ? notesFor(fen) : [];
  const keep = (list: Note[]) => { saveNotes(fen, list); redraw((n) => n + 1); };
  const legal = selected >= 0 ? legalMoves(pos).filter((m) => m.from === selected) : [];
  const targets = legal.filter((m) => !m.promotion || m.promotion === 'q');
  const [light, dark] = BOARD_THEMES[look.theme];
  const xy = (i: number) => (flipped ? [7 - (i % 8), 7 - (i >> 3)] : [i % 8, i >> 3]);
  const point = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 800, y = ((e.clientY - r.top) / r.height) * 800;
    const f = Math.floor(x / 100), k = Math.floor(y / 100);
    const square = f < 0 || f > 7 || k < 0 || k > 7 ? -1 : flipped ? (7 - k) * 8 + (7 - f) : k * 8 + f;
    return { x, y, square };
  };
  const play = (to: number) => {
    const moves = legal.filter((m) => m.to === to);
    if (!moves.length) return false;
    setPicked(null);
    if (moves.length > 1) setPromoting({ fen, moves });
    else onMove!(moves[0]);
    return true;
  };
  const down = (e: React.PointerEvent) => {
    // right button, or the drawing mode on a touch screen
    if (annotate && (e.button === 2 || (drawing && e.button === 0))) {
      const { square } = point(e);
      if (square < 0) return;
      stroke.current = { from: square, color: e.shiftKey ? NOTE_COLORS[1][0] : e.altKey ? NOTE_COLORS[2][0] : e.ctrlKey || e.metaKey ? NOTE_COLORS[3][0] : ink };
      svg.current!.setPointerCapture?.(e.pointerId);
      setPicked(null);
      return;
    }
    if (!onMove || e.button > 0) return;
    const { square, x, y } = point(e);
    if (square < 0 || play(square)) return;
    if (pos.board[square] && colorOf(pos.board[square]) === pos.turn) {
      press.current = { from: square, x, y, wasSelected: square === selected };
      svg.current!.setPointerCapture?.(e.pointerId);
      setPicked({ fen, from: square });
    } else setPicked(null);
  };
  const move = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p) return;
    const { x, y } = point(e);
    if (drag || Math.hypot(x - p.x, y - p.y) > 12) setDrag({ from: p.from, x, y });
  };
  const up = (e: React.PointerEvent) => {
    const s = stroke.current;
    if (s) {
      stroke.current = null;
      const { square } = point(e);
      if (square >= 0) keep(toggle(notes, { from: s.from, to: square, color: s.color }));
      return;
    }
    const p = press.current;
    press.current = null;
    if (!p) return;
    const { square } = point(e);
    if (drag) { setDrag(null); if (square !== p.from) play(square); }
    else if (p.wasSelected && square === p.from) setPicked(null);
  };
  return (
    <div className="mx-auto w-full" style={{ maxWidth: `${look.size}%` }}>
    <div className="relative">
    <svg ref={svg} viewBox="0 0 800 800" className={`block w-full select-none overflow-hidden rounded-lg shadow-xl shadow-black/40 ${onMove || drawing ? 'touch-none' : ''}`} role="img" aria-label={`Échiquier, position ${fen}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onContextMenu={annotate ? (e) => e.preventDefault() : undefined}
      onPointerCancel={() => { press.current = null; stroke.current = null; setDrag(null); }}>
      <defs><radialGradient id="in-check"><stop offset="0" stopColor="#ff1f3d" /><stop offset="0.55" stopColor="#ff1f3d" stopOpacity=".75" /><stop offset="1" stopColor="#ff1f3d" stopOpacity="0" /></radialGradient></defs>
      {pos.board.map((_, i) => {
        const [x, y] = xy(i), isLight = (i % 8 + (i >> 3)) % 2 === 0;
        return (
          <g key={i} data-square={squareName(i)} style={{ cursor: onMove ? 'pointer' : undefined }}>
            <rect x={x * 100} y={y * 100} width="100" height="100" fill={isLight ? light : dark} />
            {last && (i === last.from || i === last.to) && <rect x={x * 100} y={y * 100} width="100" height="100" fill={look.lastMove} opacity=".48" />}
            {i === selected && <rect x={x * 100 + 4} y={y * 100 + 4} width="92" height="92" fill={look.selection} fillOpacity=".4" stroke={look.selection} strokeWidth="8" />}
            {i === checked && <rect data-check x={x * 100} y={y * 100} width="100" height="100" fill="url(#in-check)" />}
            {marks.filter((m) => m.square === i).map((m, k) => <circle key={k} cx={x * 100 + 50} cy={y * 100 + 50} r="46" fill={m.color} fillOpacity=".3" stroke={m.color} strokeWidth="6" />)}
            {look.coords && x === 0 && <text x="5" y={y * 100 + 21} fontSize="18" fontWeight="700" fill={isLight ? dark : light}>{8 - (i >> 3)}</text>}
            {look.coords && y === 7 && <text x={x * 100 + 85} y="793" fontSize="18" fontWeight="700" fill={isLight ? dark : light}>{'abcdefgh'[i % 8]}</text>}
          </g>
        );
      })}
      {pos.board.map((p, i) => {
        if (!p) return null;
        const [x, y] = xy(i);
        let style: React.CSSProperties | undefined;
        if (look.animations && last && i === last.to) {
          const [fx, fy] = xy(last.from);
          style = { '--dx': `${(fx - x) * 100}px`, '--dy': `${(fy - y) * 100}px`, animationDuration: `${look.speed}ms` } as React.CSSProperties;
        }
        return (
          <g key={style ? `${fen}${i}` : i} transform={`translate(${x * 100} ${y * 100})`} pointerEvents="none" opacity={drag?.from === i ? 0.3 : 1}>
            <g className={style ? 'slide' : undefined} style={style}><PieceShape type={typeOf(p)} color={colorOf(p)} set={look.pieces} /></g>
          </g>
        );
      })}
      {look.legal && targets.map((m) => { const [x, y] = xy(m.to); return <circle key={m.to} pointerEvents="none" cx={x * 100 + 50} cy={y * 100 + 50} r={m.captured ? 45 : 15} fill={m.captured ? 'none' : '#111827'} stroke={m.captured ? '#111827' : 'none'} strokeWidth="8" opacity=".35" />; })}
      {notes.filter((n) => n.from === n.to).map((n) => { const [x, y] = xy(n.from); return <rect key={`s${n.from}`} data-note="square" x={x * 100 + 5} y={y * 100 + 5} width="90" height="90" rx="14" fill={n.color} fillOpacity=".35" stroke={n.color} strokeWidth="7" pointerEvents="none" />; })}
      {arrows.map(({ uci, color, faint }, k) => <ArrowShape key={k} from={xy(squareIndex(uci.slice(0, 2)))} to={xy(squareIndex(uci.slice(2, 4)))} color={color} faint={faint} dashed />)}
      {notes.filter((n) => n.from !== n.to).map((n) => <ArrowShape key={`a${n.from}-${n.to}`} from={xy(n.from)} to={xy(n.to)} color={n.color} />)}
      {badge && last && (() => { const [x, y] = xy(last.to), cx = Math.min(776, x * 100 + 86), cy = Math.max(24, y * 100 + 14); return <g pointerEvents="none"><circle cx={cx} cy={cy} r="23" fill={badge.color} stroke="#0f1020" strokeWidth="3" /><text x={cx} y={cy + 8} textAnchor="middle" fontSize="23" fontWeight="800" fill="#0f1020">{badge.icon}</text></g>; })()}
      {drag && pos.board[drag.from] && <g pointerEvents="none" transform={`translate(${drag.x - 60} ${drag.y - 68}) scale(1.2)`}><PieceShape type={typeOf(pos.board[drag.from])} color={colorOf(pos.board[drag.from])} set={look.pieces} /></g>}
    </svg>
    {promoting?.fen === fen && (
      <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/60" role="dialog" aria-label="Choisis la pièce de promotion">
        <div className="card flex gap-1 !p-2">
          {(['q', 'r', 'b', 'n'] as PieceType[]).map((t) => (
            <button key={t} className="btn !p-1" aria-label={{ q: 'Dame', r: 'Tour', b: 'Fou', n: 'Cavalier' }[t as 'q']} onClick={() => { const m = promoting.moves.find((x) => x.promotion === t)!; setPromoting(null); onMove!(m); }}>
              <svg viewBox="0 0 100 100" className="size-12"><PieceShape type={t} color={pos.turn} set={look.pieces} /></svg>
            </button>
          ))}
        </div>
      </div>
    )}
    </div>
    {annotate && (
      <div className="mt-1 flex flex-wrap items-center gap-1" role="toolbar" aria-label="Annotations">
        <button className={`btn !px-2.5 !py-1 !text-xs ${drawing ? 'btn-primary' : ''}`} aria-pressed={drawing} onClick={() => setDrawing(!drawing)}>✎ Dessiner</button>
        {NOTE_COLORS.map(([c, name]) => <button key={c} aria-label={`Couleur ${name}`} aria-pressed={ink === c} onClick={() => setInk(c)} className={`size-6 cursor-pointer rounded-full border-2 ${ink === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
        <button className="btn !px-2.5 !py-1 !text-xs" disabled={!notes.length} onClick={() => keep(notes.slice(0, -1))}>Retirer la dernière</button>
        <button className="btn !px-2.5 !py-1 !text-xs" disabled={!notes.length} onClick={() => keep([])}>Tout effacer</button>
        <span className="w-full text-[11px] text-zinc-500">Clic droit glissé : flèche ; clic droit : case. Tes flèches sont pleines, celles de Neuille en pointillés.</span>
      </div>
    )}
    </div>
  );
}

function ArrowShape({ from, to, color, faint, dashed }: { from: number[]; to: number[]; color: string; faint?: boolean; dashed?: boolean }) {
  const x1 = from[0] * 100 + 50, y1 = from[1] * 100 + 50, x2 = to[0] * 100 + 50, y2 = to[1] * 100 + 50;
  const a = Math.atan2(y2 - y1, x2 - x1), head = (d: number, w: number) => `${x2 - d * Math.cos(a) - w * Math.sin(a)},${y2 - d * Math.sin(a) + w * Math.cos(a)}`;
  return (
    <g fill={color} opacity={faint ? 0.45 : dashed ? 0.95 : 0.75} pointerEvents="none" data-arrow={dashed ? 'engine' : 'mine'}>
      <line x1={x1} y1={y1} x2={x2 - 30 * Math.cos(a)} y2={y2 - 30 * Math.sin(a)} stroke={color} strokeWidth={dashed ? 13 : 19} strokeDasharray={dashed ? '24 12' : undefined} strokeLinecap={dashed ? 'butt' : 'round'} />
      <polygon points={`${x2},${y2} ${head(42, 27)} ${head(42, -27)}`} />
    </g>
  );
}
