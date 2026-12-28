/**
 * "Analyser toutes mes parties": start, pause, resume or stop the analysis of every game of the profile, and see
 * exactly what is done, running, waiting or failed.
 */
import type { ReactNode } from 'react';
import { DEPTHS } from '../analysis/analyze';
import { eta, type Campaign, type Plan } from '../analysis/campaign';
import type { Progress as JobProgress } from '../analysis/progressive';
import type { Game } from '../api/chesscom';
import { Mascot } from '../components/Mascot';
import { Progress, RESULT_COLOR } from '../components/ui';
import type { Row } from '../storage/db';

const duration = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? 'moins d’une minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const day = (g: Game) => new Date(g.endTime * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
/** One game in a list: the opponent, then the day it was played. */
const GameLine = ({ g, children }: { g: Game; children?: ReactNode }) => (
  <span className="flex min-w-0 items-baseline justify-between gap-3"><span className="min-w-0 truncate">contre <b>{g.opponent}</b></span><span className="shrink-0 text-xs text-zinc-500">{children ?? day(g)}</span></span>
);

export function AnalyzeAll({ owner, rows, shared = 0, plan, campaign, live, parallel, missingMonths, loading, busy, onCampaign, onRetryErrors, onLoadEverything, onOpen }: {
  owner: string; rows: Row[]; shared?: number; plan: Plan | null; campaign: Campaign | null; live: Map<string, JobProgress>; parallel: number;
  missingMonths: number; loading: boolean; busy: boolean;
  onCampaign: (c: Campaign | null) => void; onRetryErrors: () => void; onLoadEverything: () => void; onOpen: (id: string) => void;
}) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const c = plan?.counts, total = plan?.total ?? rows.length;
  const start = () => onCampaign({ mode: 'standard', paused: false, started: Date.now(), redoErrors: campaign?.redoErrors ?? false, redoObsolete: campaign?.redoObsolete ?? false });
  const left = plan ? plan.queue.length + plan.running.length : 0;
  const time = campaign && left ? eta(left, campaign.mode, parallel) : null;
  const state = !campaign ? 'Arrêtée' : campaign.paused ? 'En pause' : busy ? 'En attente : une analyse que vous avez lancée passe d’abord' : left ? 'En cours' : 'Terminée';
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <Mascot mood={campaign && !campaign.paused && left ? 'analysis' : left ? 'waiting' : 'proud'} size={88} />
        <div className="min-w-0">
          <h1 className="text-[clamp(1.9rem,4.6vw,2.9rem)] leading-[1.05]">Analyser toutes mes parties</h1>
          <p className="mt-1 text-zinc-400">Les parties de {owner}, analysées par Stockfish sur cet appareil.</p>
        </div>
      </header>

      <section className="rounded-[1.4rem] bg-gradient-to-b from-raised to-panel p-4 ring-1 ring-white/[.07] sm:p-5" aria-label="Avancement">
        <p className="flex flex-wrap items-center gap-x-2 text-sm" data-testid="campaign-state">
          <i className={`size-2 rounded-full ${campaign && !campaign.paused && left && !busy ? 'animate-pulse bg-mint' : 'bg-zinc-500'}`} aria-hidden />
          <b>{state}</b>{time !== null && campaign && !campaign.paused ? <span className="text-zinc-400">, reste environ {duration(time)}</span> : ''}
        </p>
        {shared > 0 && <p className="mt-1 text-sm" style={{ color: RESULT_COLOR.win }} data-testid="shared-received">{shared} partie{shared > 1 ? 's' : ''} déjà analysée{shared > 1 ? 's' : ''} par d’autres joueurs, reçue{shared > 1 ? 's' : ''} sans rien calculer.</p>}
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="campaign-counts">
          {([['done', 'Terminées', RESULT_COLOR.win], ['running', 'En cours', '#b79bff'], ['pending', 'En attente', '#f4f1fb'], ['error', 'En erreur', RESULT_COLOR.loss], ['obsolete', 'À refaire', '#ffc53d']] as const).map(([k, l, color]) => (
            <div key={k} data-count={k} className="rounded-[.9rem] bg-ink/55 px-3 py-2.5 ring-1 ring-white/[.06]"><p className="t-num text-[1.9rem] leading-none" style={{ color: c && c[k] ? color : undefined }}>{c ? c[k] : '—'}</p><p className="mt-1 text-[13px] text-zinc-400">{l}</p></div>
          ))}
        </div>
        <div className="mt-4"><Progress value={total && c ? c.done / total : 0} /></div>
        <p className="mt-1.5 text-xs text-zinc-500">{c ? `${c.done} sur ${total} partie${total > 1 ? 's' : ''} de cet appareil analysée${c.done > 1 ? 's' : ''} en profondeur ${DEPTHS.standard.depth} ou plus.` : `${total} partie(s) sur cet appareil.`}</p>
      </section>

      <section className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="flex flex-wrap gap-2">
          {!campaign && (
            <button className="btn btn-primary !flex-col !items-start !gap-0.5 !px-5 !py-3 text-left" onClick={start} data-mode="standard">
              <b className="block text-base">Lancer l’analyse</b><span className="text-xs font-medium opacity-85">Stockfish, profondeur {DEPTHS.standard.depth} : les résultats servent au profil et aux comparaisons</span>
            </button>
          )}
          {campaign && !campaign.paused && <button className="btn btn-primary" onClick={() => onCampaign({ ...campaign, paused: true })}>⏸ Mettre en pause</button>}
          {campaign?.paused && <button className="btn btn-primary" onClick={() => onCampaign({ ...campaign, paused: false })}>▶ Reprendre</button>}
          {campaign && <button className="btn" onClick={() => onCampaign(null)}>Annuler les analyses en attente</button>}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {missingMonths > 0 && (
          <div className="card !p-3 text-sm">
            <b>Historique incomplet</b>
            <p className="mt-1 text-zinc-400">{missingMonths} mois de parties Chess.com ne sont pas encore sur cet appareil.</p>
            <button className="btn mt-2" disabled={loading} onClick={onLoadEverything}>{loading ? 'Chargement…' : 'Charger tout l’historique'}</button>
          </div>
        )}
        {(c?.error ?? 0) > 0 && (
          <div className="card !p-3 text-sm">
            <b>{c!.error} partie{c!.error > 1 ? 's' : ''} en erreur</b>
            <p className="mt-1 text-zinc-400">Souvent une partie mal formée ou un moteur interrompu.</p>
            <button className="btn mt-2" onClick={onRetryErrors}>Relancer ces parties</button>
          </div>
        )}
        {(c?.obsolete ?? 0) > 0 && campaign && (
          <label className="card flex gap-2 !p-3 text-sm">
            <input type="checkbox" checked={campaign.redoObsolete} onChange={(e) => onCampaign({ ...campaign, redoObsolete: e.target.checked })} />
            <span><b>Refaire {c!.obsolete} analyse{c!.obsolete > 1 ? 's' : ''} obsolète{c!.obsolete > 1 ? 's' : ''}</b><br /><span className="text-zinc-400">Ancienne version de Stockfish, ou profondeur non atteinte sur un appareil lent.</span></span>
          </label>
        )}
      </section>

      {plan && plan.running.length > 0 && (
        <section className="border-t border-edge pt-5">
          <h2 className="text-xl">En cours</h2>
          <ul className="mt-3 space-y-3">
            {plan.running.map((i) => { const r = byId.get(i.id), p = live.get(i.id); return r && (
              <li key={i.id}><button className="mb-1.5 w-full text-left text-sm" onClick={() => onOpen(r.game.id)}><GameLine g={r.game}>{p ? `profondeur ${p.depth}, ${p.done} positions sur ${p.total}` : 'démarrage'}</GameLine></button>
                <Progress value={p ? p.done / Math.max(1, p.total) : 0} /></li>
            ); })}
          </ul>
        </section>
      )}
      {plan && plan.queue.length > 0 && (
        <section className="border-t border-edge pt-5">
          <h2 className="text-xl">Prochaines parties <span className="t-num text-base font-normal text-zinc-400">{plan.queue.length} en file</span></h2>
          <p className="mt-1 text-sm text-zinc-400">La partie ouverte à l’écran passe toujours en premier, puis les plus récentes.</p>
          <ol className="mt-3 divide-y divide-white/[.06] text-sm">{plan.queue.slice(0, 8).map((i) => { const r = byId.get(i.id); return r && <li key={i.id}><button className="w-full py-2 text-left hover:text-white" onClick={() => onOpen(r.game.id)}><GameLine g={r.game} /></button></li>; })}</ol>
        </section>
      )}
      {plan && plan.errors.length > 0 && (
        <section className="border-t border-edge pt-5">
          <h2 className="text-xl">Erreurs</h2>
          <ul className="mt-3 divide-y divide-white/[.06] text-sm">{plan.errors.slice(0, 10).map((i) => { const r = byId.get(i.id); return r && <li key={i.id} className="py-2"><GameLine g={r.game}><span style={{ color: RESULT_COLOR.loss }}>{i.error ?? 'erreur'}</span></GameLine></li>; })}</ul>
        </section>
      )}

      <p className="text-xs leading-relaxed text-zinc-500">
        Stockfish tourne sur votre appareil, {parallel} partie{parallel > 1 ? 's' : ''} à la fois. L’analyse continue tant qu’un onglet NeuilleChess est ouvert, même en arrière-plan ;
        elle s’arrête quand le navigateur est fermé et reprend d’elle-même à la prochaine visite (la file et les résultats sont gardés sur cet appareil).
        Une partie déjà analysée au moins aussi profondément n’est jamais refaite, et chaque partie n’est comptée qu’une fois.
      </p>
    </div>
  );
}
