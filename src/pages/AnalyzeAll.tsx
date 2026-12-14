/**
 * "Analyser toutes mes parties": start, pause, resume or stop the analysis of every game of the profile, and see
 * exactly what is done, running, waiting or failed.
 */
import { DEPTHS } from '../analysis/analyze';
import { eta, type Campaign, type Mode, type Plan } from '../analysis/campaign';
import type { Progress as JobProgress } from '../analysis/progressive';
import type { Game } from '../api/chesscom';
import { Mascot } from '../components/Mascot';
import { Progress } from '../components/ui';
import type { Row } from '../storage/db';

const MODES: [Mode, string, string][] = [
  ['fast', 'Rapide', `profondeur ${DEPTHS.fast.depth} · pour tout voir vite`],
  ['standard', 'Approfondie', `profondeur ${DEPTHS.standard.depth} · plus juste, plus lente`],
];
const duration = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? 'moins d’une minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const label = (g: Game) => `vs ${g.opponent} · ${new Date(g.endTime * 1000).toLocaleDateString('fr-FR')}`;

export function AnalyzeAll({ owner, rows, plan, campaign, live, parallel, missingMonths, loading, busy, onCampaign, onRetryErrors, onLoadEverything, onOpen }: {
  owner: string; rows: Row[]; plan: Plan | null; campaign: Campaign | null; live: Map<string, JobProgress>; parallel: number;
  missingMonths: number; loading: boolean; busy: boolean;
  onCampaign: (c: Campaign | null) => void; onRetryErrors: () => void; onLoadEverything: () => void; onOpen: (id: string) => void;
}) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const c = plan?.counts, total = plan?.total ?? rows.length;
  const start = (mode: Mode) => onCampaign({ mode, paused: false, started: Date.now(), redoErrors: campaign?.redoErrors ?? false, redoObsolete: campaign?.redoObsolete ?? false });
  const left = plan ? plan.queue.length + plan.running.length : 0;
  const time = campaign && left ? eta(left, campaign.mode, parallel) : null;
  const state = !campaign ? 'Arrêtée' : campaign.paused ? 'En pause' : busy ? 'En attente : une analyse que vous avez lancée passe d’abord' : left ? 'En cours' : 'Terminée';
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-center gap-4">
        <Mascot mood={campaign && !campaign.paused && left ? 'analysis' : left ? 'waiting' : 'proud'} size={88} />
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-gold">{owner}</p>
          <h1 className="font-display text-3xl sm:text-4xl">Analyser toutes mes parties</h1>
          <p className="text-sm text-zinc-400" data-testid="campaign-state">{state}{campaign ? ` · mode ${campaign.mode === 'fast' ? 'rapide' : 'approfondi'}` : ''}{time !== null && campaign && !campaign.paused ? ` · reste environ ${duration(time)}` : ''}</p>
        </div>
      </header>

      <section className="card !p-4" aria-label="Avancement">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="campaign-counts">
          {([['done', 'Terminées', 'text-emerald-300'], ['running', 'En cours', 'text-violet-300'], ['pending', 'En attente', 'text-zinc-200'], ['error', 'En erreur', 'text-rose-300'], ['obsolete', 'À refaire', 'text-amber-300']] as const).map(([k, l, color]) => (
            <div key={k} data-count={k}><p className={`text-3xl font-black tabular-nums ${color}`}>{c ? c[k] : '—'}</p><p className="text-xs text-zinc-400">{l}</p></div>
          ))}
        </div>
        <div className="mt-4"><Progress value={total && c ? c.done / total : 0} /></div>
        <p className="mt-1 text-xs text-zinc-500">{c ? `${c.done} sur ${total} partie${total > 1 ? 's' : ''} de cet appareil analysée${c.done > 1 ? 's' : ''} ${campaign ? `en mode ${campaign.mode === 'fast' ? 'rapide' : 'approfondi'} ou mieux` : ''}.` : `${total} partie(s) sur cet appareil. Choisissez un mode pour commencer.`}</p>
      </section>

      <section className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="flex flex-wrap gap-2">
          {!campaign && MODES.map(([m, name, hint]) => (
            <button key={m} className={`btn ${m === 'fast' ? 'btn-primary' : ''} !py-3 text-left`} onClick={() => start(m)} data-mode={m}>
              <b className="block">Analyser en mode {name.toLowerCase()}</b><span className="text-xs opacity-80">{hint}</span>
            </button>
          ))}
          {campaign && !campaign.paused && <button className="btn btn-primary" onClick={() => onCampaign({ ...campaign, paused: true })}>⏸ Mettre en pause</button>}
          {campaign?.paused && <button className="btn btn-primary" onClick={() => onCampaign({ ...campaign, paused: false })}>▶ Reprendre</button>}
          {campaign && <button className="btn" onClick={() => onCampaign(null)}>Annuler les analyses en attente</button>}
          {campaign && <button className="btn" onClick={() => onCampaign({ ...campaign, mode: campaign.mode === 'fast' ? 'standard' : 'fast' })}>Passer en mode {campaign.mode === 'fast' ? 'approfondi' : 'rapide'}</button>}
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
        <section className="card !p-4">
          <h2 className="mb-2 font-bold">En cours</h2>
          <ul className="space-y-2">
            {plan.running.map((i) => { const r = byId.get(i.id), p = live.get(i.id); return r && (
              <li key={i.id}><button className="w-full text-left text-sm" onClick={() => onOpen(r.game.id)}>{label(r.game)} <span className="text-zinc-500">{p ? `${p.phase === 'quick' ? 'passe rapide' : `profondeur ${p.depth}`} · ${p.done}/${p.total}` : 'démarrage'}</span></button>
                <Progress value={p ? p.done / Math.max(1, p.total) : 0} /></li>
            ); })}
          </ul>
        </section>
      )}
      {plan && plan.queue.length > 0 && (
        <section className="card !p-4">
          <h2 className="font-bold">Prochaines parties <span className="text-sm font-normal text-zinc-400">({plan.queue.length} en file)</span></h2>
          <p className="text-xs text-zinc-500">La partie ouverte à l’écran passe toujours en premier, puis les plus récentes.</p>
          <ol className="mt-2 space-y-1 text-sm">{plan.queue.slice(0, 8).map((i) => { const r = byId.get(i.id); return r && <li key={i.id}><button onClick={() => onOpen(r.game.id)}>{label(r.game)}</button></li>; })}</ol>
        </section>
      )}
      {plan && plan.errors.length > 0 && (
        <section className="card !p-4">
          <h2 className="font-bold">Erreurs</h2>
          <ul className="mt-1 space-y-1 text-sm">{plan.errors.slice(0, 10).map((i) => { const r = byId.get(i.id); return r && <li key={i.id}>{label(r.game)} <span className="text-rose-300">{i.error ?? 'erreur'}</span></li>; })}</ul>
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
