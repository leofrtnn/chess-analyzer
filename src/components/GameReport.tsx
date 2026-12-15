/** The game at a glance: who played, how well, and where it turned. Everything shown comes from the game and its analysis. */
import { memo, useEffect, useRef, useState } from 'react';
import { CATEGORIES, winChance, type AnalyzedMove, type Category } from '../analysis/analyze';
import { frSan } from '../analysis/explain';
import { moveLabel, summarizeGame } from '../analysis/summary';
import type { Moment } from '../analysis/moments';
import type { Game } from '../api/chesscom';
import { parseFen, colorOf, typeOf } from '../chess/chess';
import { BOARD_THEMES } from '../prefs';
import { usePrefs } from '../usePrefs';
import { summarize } from '../stats/stats';
import { PieceShape } from './pieces';
import { Avatar, publicProfile } from './Players';
import { CAT, CADENCE_FR, TRICKY } from './ui';
import { QualityBar, grade } from './visual';

type C = 'w' | 'b';
const NAME = { w: 'Blancs', b: 'Noirs' } as const;

export function timeControl(tc: string): string {
  if (tc.includes('/')) return `${Math.round(Number(tc.split('/')[1]) / 86400)} j par coup`;
  const [base, inc] = tc.split('+').map(Number);
  if (!Number.isFinite(base)) return '';
  return `${base >= 60 ? `${+(base / 60).toFixed(1)} min` : `${base} s`}${inc ? ` + ${inc} s` : ''}`;
}

function Player({ name, color, rating, you, lookup, right }: { name: string; color: C; rating?: number; you: boolean; lookup: boolean; right?: boolean }) {
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  useEffect(() => { let live = true; setAvatar(undefined); if (lookup) void publicProfile(name).then((p) => live && setAvatar(p?.avatar)); return () => { live = false; }; }, [name, lookup]);
  return (
    <div className={`flex min-w-0 flex-col items-center gap-1 text-center sm:flex-row sm:gap-3 ${right ? 'sm:flex-row-reverse sm:text-right' : 'sm:text-left'}`}>
      <span className={`rounded-2xl p-1 ${color === 'w' ? 'bg-zinc-100' : 'bg-black ring-1 ring-zinc-600'}`}><Avatar key={name} src={avatar} name={name} size={56} /></span>
      <span className="min-w-0 max-w-full">
        <b className="block truncate font-display text-lg leading-tight">{name}</b>
        <span className="block text-xs text-zinc-400">{NAME[color]}{rating ? ` · ${rating}` : ''}{you ? ' · toi' : ''}</span>
      </span>
    </div>
  );
}

function Gauge({ value, color }: { value: number | null; color: C }) {
  const r = 42, len = 2 * Math.PI * r, v = value ?? 0;
  return (
    <figure className="flex flex-col items-center">
      <svg viewBox="0 0 100 100" className="size-24 sm:size-28" role="img" aria-label={`Précision des ${NAME[color]} : ${value === null ? 'inconnue' : value.toFixed(1) + ' %'}`}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-edge)" strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color === 'w' ? '#f4f4f5' : '#9554fb'} strokeWidth="9" strokeDasharray={`${(v / 100) * len} ${len}`} transform="rotate(-90 50 50)" />
        <text x="50" y="56" textAnchor="middle" fontSize="21" fontWeight="800" fill="currentColor">{value === null ? '—' : value.toFixed(1)}</text>
      </svg>
      <figcaption className="text-center text-xs text-zinc-400"><b className="block text-sm" style={{ color: grade(value).color }}>{grade(value).label}</b>Précision {NAME[color]}</figcaption>
    </figure>
  );
}

function MiniBoard({ fen, from, to, flipped }: { fen: string; from: number; to: number; flipped: boolean }) {
  const prefs = usePrefs(), [light, dark] = BOARD_THEMES[prefs.theme], board = parseFen(fen).board;
  return (
    <svg viewBox="0 0 800 800" className="size-24 shrink-0 rounded-md sm:size-28" aria-hidden="true">
      {board.map((p, i) => {
        const at = flipped ? 63 - i : i, x = (at % 8) * 100, y = (at >> 3) * 100;
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <rect width="100" height="100" fill={(i + (i >> 3)) % 2 ? dark : light} />
            {(i === from || i === to) && <rect width="100" height="100" fill={prefs.lastMove} opacity=".55" />}
            {p && <PieceShape type={typeOf(p)} color={colorOf(p)} set={prefs.pieces} />}
          </g>
        );
      })}
    </svg>
  );
}

const SHOWN: Category[] = [...CATEGORIES];
const HUE: Record<Moment['kind'], string> = { turn: '#a78bfa', worst: '#f43f5e', missed: '#fbab3c', swing: '#60a5fa', conversion: '#22c55e', mate: '#f472b6', lost: '#fb7185' };

export interface ReportProps {
  game: Game; moves: AnalyzedMove[]; names: Record<C, string>; moments: Moment[]; flipped: boolean;
  onGo: (ply: number) => void; onErrors: () => void; onTrain: () => void; lookup: (c: C) => boolean;
}

export const GameReport = memo(function GameReport({ game, moves, names, moments, flipped, onGo, onErrors, onTrain, lookup }: ReportProps) {
  const rating = (c: C) => (c === game.color ? game.rating : game.opponentRating);
  const stats = { w: summarize(moves.filter((m) => m.color === 'w')), b: summarize(moves.filter((m) => m.color === 'b')) };
  const top = Math.max(1, ...SHOWN.flatMap((c) => [stats.w.counts[c], stats.b.counts[c]]));
  const score = game.unfinished ? '*' : game.result === 'draw' ? '½ – ½' : (game.result === 'win') === (game.color === 'w') ? '1 – 0' : '0 – 1';
  const facts = summarizeGame(moves, game.color, game.result === 'win');
  const when = new Date(game.endTime * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  // tapping a count again moves on to the next such move
  const seen = useRef<Record<string, number>>({});
  const next = (c: C, cat: Category) => {
    const list = moves.filter((m) => m.color === c && m.category === cat), key = c + cat;
    const t = list.find((m) => m.ply > (seen.current[key] ?? 0)) ?? list[0];
    if (t) { seen.current[key] = t.ply; onGo(t.ply); }
  };
  const bests = moves.filter((m) => m.category === 'brilliant' || m.category === 'great');
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const bar = (c: C, cat: Category) => {
    const n = stats[c].counts[cat];
    return (
      <button type="button" disabled={!n} onClick={() => next(c, cat)} aria-label={`${CAT[cat].label}, ${NAME[c]} : ${n}`}
        className={`flex min-h-7 items-center gap-2 enabled:cursor-pointer ${c === 'w' ? 'flex-row-reverse' : ''}`}>
        <span className={`h-2.5 flex-1 ${c === 'w' ? 'flex justify-end' : ''}`}><i className="block h-full rounded-full" style={{ width: `${(100 * n) / top}%`, background: CAT[cat].color }} /></span>
        <b className={`w-6 text-sm tabular-nums ${n ? '' : 'text-zinc-600'}`}>{n}</b>
      </button>
    );
  };

  return (
    <article className="space-y-8 py-2" aria-label="Bilan de la partie">
      <header className="space-y-3 border-b border-edge pb-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Player name={names.w} color="w" rating={rating('w')} you={game.color === 'w'} lookup={lookup('w')} />
          <b className="font-display text-3xl tabular-nums sm:text-5xl">{score}</b>
          <Player name={names.b} color="b" rating={rating('b')} you={game.color === 'b'} lookup={lookup('b')} right />
        </div>
        <p className="text-center text-sm text-zinc-300">{[when, CADENCE_FR[game.timeClass] ?? game.timeClass, timeControl(game.timeControl), `${Math.ceil(moves.length / 2)} coups`].filter(Boolean).join(' · ')}</p>
        <p className="text-center font-display text-base">{game.opening}</p>
        {game.source !== 'pgn' && <p className="text-center text-xs text-zinc-500">Classements donnés par le site après la partie.</p>}
        <nav aria-label="Dans ce bilan" className="flex flex-wrap justify-center gap-2">
          <button className="btn" onClick={() => onGo(0)}>Revoir la partie</button>
          <button className="btn" onClick={onErrors}>Mes erreurs</button>
          <button className="btn" disabled={!bests.length} onClick={() => onGo(bests[0].ply)}>Meilleurs moments</button>
          <button className="btn" onClick={() => jump('face-a-face')}>Comparer</button>
          <button className="btn" onClick={onTrain}>M’entraîner</button>
        </nav>
      </header>

      <section id="face-a-face" aria-label="Face à face">
        <h2 className="mb-3 text-xl">Face à face</h2>
        <div className="mb-4 flex justify-center gap-6 sm:gap-20"><Gauge value={stats.w.accuracy} color="w" /><Gauge value={stats.b.accuracy} color="b" /></div>
        <div className="mx-auto mb-4 grid max-w-2xl gap-3 sm:grid-cols-2">
          {(['w', 'b'] as const).map((c) => <div key={c}><p className="mb-1 text-xs text-zinc-400">{c === 'w' ? '♔' : '♚'} {names[c]}</p><QualityBar moves={moves.filter((m) => m.color === c)} legend={false} /></div>)}
        </div>
        <p className="-mt-1 mb-3 text-center text-xs text-zinc-500">Touche un nombre pour voir les coups.</p>
        <div className="mx-auto max-w-2xl">
          <div className="grid grid-cols-[1fr_7.5rem_1fr] items-center gap-2">
            {(['w', 'b'] as const).map((c) => {
              const list = moves.filter((m) => m.color === c && m.tricky), n = list.length, top = Math.max(1, ...SHOWN.flatMap((k) => [stats.w.counts[k], stats.b.counts[k]]));
              const cell = <button key={c} type="button" disabled={!n} onClick={() => list[0] && onGo(list[0].ply)} aria-label={`Délicat, ${NAME[c]} : ${n}`} className={`flex min-h-7 items-center gap-2 enabled:cursor-pointer ${c === 'w' ? 'flex-row-reverse' : ''}`}>
                <span className={`h-2.5 flex-1 ${c === 'w' ? 'flex justify-end' : ''}`}><i className="block h-full rounded-full" style={{ width: `${(100 * n) / top}%`, background: TRICKY.color }} /></span>
                <b className={`w-6 text-sm tabular-nums ${n ? '' : 'text-zinc-600'}`}>{n}</b>
              </button>;
              return c === 'w' ? [cell, <span key="l" className="text-center text-xs" style={{ color: TRICKY.color }}><b>{TRICKY.icon}</b> {TRICKY.label}</span>] : cell;
            })}
          </div>
          {SHOWN.map((cat) => (
            <div key={cat} className="grid grid-cols-[1fr_7.5rem_1fr] items-center gap-2">
              {bar('w', cat)}
              <span className="text-center text-xs" style={{ color: CAT[cat].color }}><b>{CAT[cat].icon}</b> {CAT[cat].label}</span>
              {bar('b', cat)}
            </div>
          ))}
          {game.officialAccuracy !== undefined && <p className="mt-3 text-center text-xs text-zinc-500">Précision officielle Chess.com pour toi : {game.officialAccuracy} % (autre méthode).</p>}
        </div>
      </section>

      <section aria-label="Moments importants">
        <h2 className="mb-1 text-xl">Les moments de la partie</h2>
        <p className="mb-3 text-sm text-zinc-400">{facts.comment}</p>
        {!moments.length ? <p className="text-sm text-zinc-500">Partie linéaire : aucun moment ne ressort.</p> : (
          <ol className="relative ml-2 space-y-4 border-l-2 border-edge pl-4">
            {[...moments].sort((a, b) => a.ply - b.ply).map((x) => {
              const m = moves[x.ply - 1], mine = (w: number) => Math.round(game.color === 'w' ? w : 100 - w);
              return (
                <li key={x.ply} className="relative">
                  <i className="absolute -left-[1.45rem] top-2 size-3 rounded-full ring-4 ring-ink" style={{ background: HUE[x.kind] }} />
                  <button type="button" className="flex w-full cursor-pointer items-center gap-3 rounded-lg text-left hover:bg-raised/60" onClick={() => onGo(x.ply)}>
                    <MiniBoard fen={m.fenAfter} from={m.from} to={m.to} flipped={flipped} />
                    <span className="min-w-0">
                      <b className="block" style={{ color: HUE[x.kind] }}>{x.label.split(' · ')[0]}</b>
                      {x.label.includes(' · ') && <span className="block text-xs text-zinc-400">{x.label.split(' · ').slice(1).join(' · ')}</span>}
                      <span className="block font-display text-lg">{moveLabel(m)} <i className="not-italic text-sm" style={{ color: CAT[m.category].color }}>{CAT[m.category].icon}</i></span>
                      <span className="block text-sm text-zinc-300">Tes chances : {mine(m.winBefore ?? winChance(m.before))} % → {mine(m.winAfter)} %</span>
                      {m.bestUci !== m.uci && <span className="block text-sm text-zinc-500">Le moteur préférait {frSan(m.bestSan)}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </article>
  );
});
