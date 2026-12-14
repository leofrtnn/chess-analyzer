/** What kind of game it was: the flow of the advantage, each phase, and its style, every point linked to a real move. */
import { memo, useRef } from 'react';
import type { AnalyzedMove, Category } from '../analysis/analyze';
import { MIN_PHASE_PLIES, MIN_PROFILE_PLIES, type Curve, type Dynamics, type PhaseReport, type Side, type Trait } from '../analysis/curve';
import { smooth } from './TimeChart';
import { CAT, PHASE_FR } from './ui';

const NAME = { w: 'Blancs', b: 'Noirs' } as const;
const INK = { w: '#eceaf6', b: '#8b5cf6' } as const;
const QUALITY: [Category[], string][] = [[['brilliant', 'great', 'best', 'excellent'], '#4ade80'], [['good'], '#a3c585'], [['inaccuracy'], '#fbab3c'], [['mistake'], '#f9703e'], [['blunder'], '#f43f5e']];

function Jump({ ply, labels, onGo, children }: { ply: number; labels: string[]; onGo: (p: number) => void; children?: React.ReactNode }) {
  return <button type="button" className="cursor-pointer rounded px-1 font-semibold underline decoration-edge decoration-2 underline-offset-4 hover:bg-raised hover:decoration-gold" onClick={() => onGo(ply)}>{children ?? (ply ? labels[ply - 1] : 'départ')}</button>;
}

function Spark({ curve, from, to }: { curve: Curve; from: number; to: number }) {
  const W = 200, H = 44, pts = curve.points.slice(from, to + 1), top = curve.limit + curve.band;
  const x = (i: number) => (pts.length > 1 ? (i / (pts.length - 1)) * W : W / 2), y = (v: number) => 2 + (1 - (v + top) / (2 * top)) * (H - 4);
  const runs: [number, number][][] = [[]];
  pts.forEach((p, i) => (p.value === null ? runs.push([]) : runs[runs.length - 1].push([x(i), y(p.value)])));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-11 w-full" aria-hidden="true" preserveAspectRatio="none">
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#4b4470" strokeWidth="1" />
      {runs.filter((r) => r.length > 1).map((r, k) => <path key={k} d={smooth(r)} fill="none" stroke="#d8ccff" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

const pct = (w: number | null, side: Side) => (w === null ? '—' : `${Math.round(side === 'w' ? w : 100 - w)} %`);

function PhaseBlock({ r, curve, labels, onGo }: { r: PhaseReport; curve: Curve; labels: string[]; onGo: (p: number) => void }) {
  if (!r.enough) return (
    <div className="border-t border-edge pt-3 sm:border-t-0 sm:pt-0">
      <h3 className="font-display text-lg">{PHASE_FR[r.phase]}</h3>
      <p className="text-sm text-zinc-500">{r.plies} demi-coup(s) seulement : trop peu pour un bilan (minimum {MIN_PHASE_PLIES}).</p>
    </div>
  );
  const side = (c: Side) => {
    const s = r[c], n = Math.max(1, s.moves);
    const errs = s.counts.mistake + s.counts.blunder;
    return (
      <div className="grid grid-cols-[3.2rem_1fr_auto] items-center gap-2 text-sm">
        <span className="text-xs text-zinc-400">{NAME[c]}</span>
        <span className="flex h-2 overflow-hidden rounded-full bg-edge" role="img" aria-label={`Qualité des coups des ${NAME[c]} : ${QUALITY.map(([ks]) => `${ks.reduce((a, k) => a + s.counts[k], 0)} ${CAT[ks[0]].label.toLowerCase()}`).join(', ')}`}>
          {QUALITY.map(([ks, color]) => { const k = ks.reduce((a, q) => a + s.counts[q], 0); return k ? <i key={color} style={{ width: `${(100 * k) / n}%`, background: color }} /> : null; })}
        </span>
        <b className="w-10 text-right tabular-nums" title="Précision">{s.accuracy === null ? '—' : Math.round(s.accuracy)}</b>
        <span />
        <span className="col-span-2 text-xs text-zinc-400">{errs ? `${errs} erreur(s) ou gaffe(s)` : 'aucune erreur'}{s.counts.inaccuracy ? ` · ${s.counts.inaccuracy} imprécision(s)` : ''}{s.missed ? ` · ${s.missed} occasion(s) manquée(s)` : ''}</span>
      </div>
    );
  };
  return (
    <div className="min-w-0 border-t border-edge pt-3 sm:border-t-0 sm:pt-0">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-lg">{PHASE_FR[r.phase]}</h3>
        <span className="text-xs text-zinc-400">coups <Jump ply={r.from} labels={labels} onGo={onGo}>{Math.ceil(r.from / 2)}</Jump>–{Math.ceil(r.to / 2)}</span>
      </div>
      <button type="button" className="block w-full cursor-pointer" aria-label={`Aller au début de la phase : ${PHASE_FR[r.phase]}`} onClick={() => onGo(r.from)}><Spark curve={curve} from={r.from - 1} to={r.to} /></button>
      <p className="mb-2 text-xs text-zinc-400">Chances des Blancs : <b className="text-zinc-200">{pct(r.winStart, 'w')}</b> → <b className="text-zinc-200">{pct(r.winEnd, 'w')}</b></p>
      <div className="space-y-2">{side('w')}{side('b')}</div>
    </div>
  );
}

function TraitRow({ t, labels, onGo }: { t: Trait; labels: string[]; onGo: (p: number) => void }) {
  const seen = useRef(-1);
  const scale = t.unit === '%' || t.unit === ' %' ? 100 : Math.max(t.threshold * 2, t.value, 1);
  const next = () => { const p = t.plies.find((q) => q > seen.current) ?? t.plies[0]; seen.current = p; onGo(p); };
  return (
    <li className={`grid grid-cols-[minmax(0,9.5rem)_1fr_auto] items-center gap-x-3 gap-y-0.5 py-1.5 ${t.met ? '' : 'opacity-60'}`}>
      <b className={t.met ? 'text-gold' : 'font-medium text-zinc-300'}>{t.label}{t.met && t.side ? ` · ${NAME[t.side]}` : ''}</b>
      <span className="relative h-2 rounded-full bg-edge" role="img" aria-label={`${t.label} : ${t.value}${t.unit}, seuil ${t.threshold}${t.unit}${t.met ? ', atteint' : ', non atteint'}`}>
        <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (100 * t.value) / scale)}%`, background: t.met ? 'var(--color-gold)' : '#6b6390' }} />
        <i className="absolute -inset-y-1 w-0.5 bg-zinc-300" style={{ left: `${Math.min(100, (100 * t.threshold) / scale)}%` }} title={`Seuil : ${t.threshold}${t.unit}`} />
      </span>
      <span className="text-right text-sm tabular-nums">{t.value}{t.unit}{t.met && t.plies.length > 0 && <button type="button" className="ml-2 cursor-pointer text-xs text-electric underline underline-offset-2" onClick={next}>voir</button>}</span>
      <span className="col-span-3 text-xs text-zinc-500">{t.criterion}</span>
    </li>
  );
}

export const GameProfile = memo(function GameProfile({ curve, dyn, phases, traits, labels, moves, onGo }: {
  curve: Curve; dyn: Dynamics; phases: PhaseReport[]; traits: Trait[] | null; labels: string[]; moves: AnalyzedMove[]; onGo: (ply: number) => void;
}) {
  const present = new Set(phases.map((p) => p.phase));
  const met = traits?.filter((t) => t.met) ?? [];
  const rows: [string, { side: Side; ply: number; to?: number }[], string][] = [
    ['Initiative', dyn.initiative ? [dyn.initiative] : [], 'Personne n’a pris d’avantage durable (4 demi-coups à 62 % ou plus).'],
    ['L’avantage change de camp', dyn.changes.map((c) => ({ side: c.to, ply: c.ply })), 'Jamais : le même camp a gardé l’avantage, ou personne ne l’a eu.'],
    ['Domination', dyn.periods.map((p) => ({ side: p.side, ply: p.from, to: p.to })), 'Aucune période de 3 coups ou plus avec le même camp mieux.'],
    ['Occasion de conclure', dyn.conclude, 'Aucun camp n’a atteint 90 % de chances de gain.'],
    ['Position gagnante perdue', dyn.lostWins, 'Aucune.'],
    ['Retournement en un coup', dyn.reversals, 'Aucun.'],
  ];

  return (
    <article className="space-y-8 py-2" aria-label="Profil de la partie">
      <section aria-label="Dynamique de la partie">
        <h2 className="mb-3 text-xl">La dynamique</h2>
        {dyn.share.n < 2 ? <p className="text-sm text-zinc-500">Pas assez de positions évaluées.</p> : <>
          <div className="mb-1 flex h-3 overflow-hidden rounded-full" role="img" aria-label={`Positions où les Blancs sont mieux : ${dyn.share.w} %, équilibre : ${dyn.share.eq} %, Noirs mieux : ${dyn.share.b} %`}>
            <i style={{ width: `${dyn.share.w}%`, background: INK.w }} /><i style={{ width: `${dyn.share.eq}%`, background: '#463d70' }} /><i style={{ width: `${dyn.share.b}%`, background: INK.b }} />
          </div>
          <p className="mb-4 flex justify-between text-xs text-zinc-400"><span>Blancs mieux {dyn.share.w} %</span><span>équilibre {dyn.share.eq} %</span><span>Noirs mieux {dyn.share.b} %</span></p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[13rem_1fr]">
            {rows.map(([label, list, none]) => (
              <div key={label} className="contents">
                <dt className="text-zinc-400">{label}</dt>
                <dd className="min-w-0">{!list.length ? <span className="text-zinc-500">{none}</span> : list.slice(0, 8).map((e, k) => (
                  label === 'L’avantage change de camp'
                    ? <span key={k} className="mr-3 inline-flex items-center gap-1"><Jump ply={e.ply} labels={labels} onGo={onGo} />→<i className="size-2 rounded-full ring-1 ring-zinc-500" style={{ background: INK[e.side] }} />{NAME[e.side]}</span>
                    : <span key={k} className="mr-3 inline-flex items-center gap-1"><i className="size-2 rounded-full ring-1 ring-zinc-500" style={{ background: INK[e.side] }} />{NAME[e.side]}
                      <Jump ply={e.ply} labels={labels} onGo={onGo} />{e.to !== undefined && <>→ <Jump ply={e.to} labels={labels} onGo={onGo} /></>}</span>
                ))}{list.length > 8 && <span className="text-zinc-500">+{list.length - 8}</span>}</dd>
              </div>
            ))}
          </dl>
        </>}
      </section>

      <section aria-label="Les phases">
        <h2 className="mb-3 text-xl">Les phases</h2>
        <div className="grid gap-6 sm:grid-cols-3">
          {phases.map((r) => <PhaseBlock key={r.phase} r={r} curve={curve} labels={labels} onGo={onGo} />)}
          {(['opening', 'middlegame', 'endgame'] as const).filter((p) => !present.has(p)).map((p) => (
            <div key={p} className="border-t border-edge pt-3 sm:border-t-0 sm:pt-0"><h3 className="font-display text-lg text-zinc-500">{PHASE_FR[p]}</h3><p className="text-sm text-zinc-500">{p === 'endgame' ? 'La partie s’est terminée avant la finale.' : 'Pas de coups dans cette phase.'}</p></div>
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-500">Barre : qualité des coups, du meilleur (vert) à la gaffe (rouge). Nombre : précision sur 100. Petite courbe : l’avantage pendant la phase.</p>
      </section>

      <section aria-label="Style de la partie">
        <h2 className="mb-1 text-xl">Le style</h2>
        {!traits ? <p className="text-sm text-zinc-500">Partie trop courte pour établir un profil ({moves.length} demi-coups évalués, il en faut {MIN_PROFILE_PLIES}).</p> : <>
          <p className="mb-2 text-sm text-zinc-300">{met.length ? <>Cette partie est <b className="text-gold">{met.map((t) => t.label.toLowerCase()).join(', ')}</b>.</> : 'Aucun critère de style n’atteint son seuil : partie sans caractère marqué.'}</p>
          <ul className="divide-y divide-edge/60">{traits.map((t) => <TraitRow key={t.key} t={t} labels={labels} onGo={onGo} />)}</ul>
          <p className="mt-2 text-xs text-zinc-500">Trait vertical : seuil à atteindre. Chaque critère est mesuré sur les coups analysés ; « voir » montre les coups concernés.</p>
        </>}
      </section>
    </article>
  );
});
