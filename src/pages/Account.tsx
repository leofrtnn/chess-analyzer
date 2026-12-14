/** My account: link a Chess.com profile, prove it is mine, see its synchronisation, sign in on another device. */
import { useEffect, useState, type ReactNode } from 'react';

type FormEvent = { preventDefault(): void };
import * as api from '../account/client';
import type { Challenge, Link } from '../account/client';
import { Avatar } from '../components/Players';

const ago = (t: number | null) => {
  if (!t) return 'jamais';
  const s = Math.max(0, (Date.now() - t) / 1000);
  return s < 60 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
};
const SYNC: Record<api.SyncState, [string, string]> = {
  synced: ['Synchronisé', '#3ddc97'], running: ['Synchronisation en cours', '#69acfc'], needed: ['Synchronisation nécessaire', '#f9ad5b'], error: ['Erreur de synchronisation', '#f43f5e'], never: ['Pas encore synchronisé', '#a49fba'],
};

function Status({ link }: { link: Link }) {
  return link.status === 'verified'
    ? <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-bold text-gold ring-1 ring-gold/60" data-testid="status-verified">
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true"><path d="M8 1l2 1.6 2.5-.2.6 2.4 2.1 1.4-1 2.3 1 2.3-2.1 1.4-.6 2.4-2.5-.2L8 15l-2-1.6-2.5.2-.6-2.4L.8 9.8l1-2.3-1-2.3L2.9 3.8l.6-2.4 2.5.2z" fill="currentColor" /><path d="M5 8.2l2 2 4-4.2" stroke="#120e26" strokeWidth="1.8" fill="none" /></svg>
      Propriété vérifiée</span>
    : <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold text-zinc-300 ring-1 ring-dashed ring-zinc-500" data-testid="status-followed">Suivi · propriété non vérifiée</span>;
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return <li className="flex gap-3"><b className="grid size-7 shrink-0 place-items-center rounded-full bg-raised font-display text-sm">{n}</b><span className="pt-0.5">{children}</span></li>;
}

function Proof({ challenge, onDone, onCancel, login }: { challenge: Challenge; onDone: () => void; onCancel: () => void; login?: boolean }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [left, setLeft] = useState(challenge.attemptsLeft), [now, setNow] = useState(Date.now()), [copied, setCopied] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const remaining = Math.max(0, challenge.expiresAt - now), expired = remaining === 0;
  const check = async () => {
    setBusy(true); setError('');
    try { await api.verify(challenge.id); onDone(); }
    catch (e) { const err = e as api.AccountError; setError(err.message); if (typeof err.extra.attemptsLeft === 'number') setLeft(err.extra.attemptsLeft); }
    finally { setBusy(false); }
  };
  return (
    <section aria-label="Preuve de propriété" className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-widest text-zinc-500">{login ? 'Connexion' : 'Preuve de propriété'} · {challenge.username}</p>
        <h2 className="font-display text-3xl">Écrivez ce code sur votre profil Chess.com</h2>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <code className="rounded-xl bg-ink px-4 py-3 font-mono text-2xl font-black tracking-wider text-gold ring-1 ring-gold/50 sm:text-3xl" data-testid="proof-code">{challenge.code}</code>
        <button className="btn" onClick={() => { void navigator.clipboard?.writeText(challenge.code).then(() => setCopied(true), () => undefined); }}>{copied ? 'Copié' : 'Copier'}</button>
      </div>
      <ol className="space-y-3 text-sm text-zinc-200">
        <Step n={1}>Ouvrez <a className="text-electric underline" href="https://www.chess.com/settings" target="_blank" rel="noreferrer">les réglages de votre profil Chess.com</a>.</Step>
        <Step n={2}>Collez le code dans le champ <b>« Lieu »</b> (ou <b>« Nom »</b>), puis enregistrez. Votre mot de passe n’est jamais demandé ici.</Step>
        <Step n={3}>Revenez et touchez « Vérifier ». Vous pourrez ensuite retirer le code.</Step>
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={busy || expired || left <= 0} onClick={() => void check()}>{busy ? 'Vérification…' : 'Vérifier'}</button>
        <button className="btn" onClick={onCancel}>Annuler</button>
        <span className="text-xs text-zinc-400">{expired ? 'Code expiré : recommencez pour en obtenir un nouveau.' : `Valable encore ${Math.floor(remaining / 60000)} min ${String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')} s · ${left} essai(s)`}</span>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100">{error}</p>}
      <p className="text-xs text-zinc-500">Chess.com peut mettre quelques minutes à publier un changement de profil. Le code ne sert qu’une fois.</p>
    </section>
  );
}

function LinkRow({ link, onChange, onOpen, onProve }: { link: Link; onChange: () => void; onOpen: (u: string) => void; onProve: (u: string) => void }) {
  const [busy, setBusy] = useState(''), [note, setNote] = useState(''), [confirm, setConfirm] = useState(false);
  const [label, color] = SYNC[busy === 'sync' ? 'running' : link.sync.state];
  const act = async (what: string, run: () => Promise<unknown>) => { setBusy(what); setNote(''); try { await run(); onChange(); } catch (e) { setNote((e as Error).message); } finally { setBusy(''); } };
  return (
    <li className="grid gap-4 py-5 sm:grid-cols-[auto_1fr_auto] sm:items-center" data-testid={`link-${link.username}`}>
      <Avatar src={link.avatar ?? undefined} name={link.display ?? link.username} size={64} />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2"><b className="font-display text-2xl">{link.display ?? link.username}</b><Status link={link} /></div>
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-zinc-300" data-testid="sync-state">
          <i className={`size-2 rounded-full ${link.sync.state === 'running' || busy === 'sync' ? 'animate-pulse' : ''}`} style={{ background: color }} />{label}
          <span className="w-full text-zinc-500 sm:w-auto"><span className="max-sm:hidden">· </span>dernière synchronisation {ago(link.sync.lastSyncAt)} · {link.sync.games} partie(s) sur le serveur</span>
        </p>
        {link.sync.error && <p className="text-xs text-rose-300">{link.sync.error}</p>}
        {note && <p role="alert" className="text-xs text-amber-200">{note}</p>}
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <button className="btn btn-primary" onClick={() => onOpen(link.username)}>Mes statistiques</button>
        <button className="btn" disabled={!!busy} onClick={() => void act('sync', async () => { const r = await api.requestSync(link.username); setNote(r.note ?? (r.error ? r.error : `${r.newGames} nouvelle(s) partie(s).`)); })}>Synchroniser</button>
        {link.status === 'followed' && <button className="btn" onClick={() => onProve(link.username)}>Prouver la propriété</button>}
        {!confirm ? <button className="btn" onClick={() => setConfirm(true)}>Dissocier</button>
          : <button className="btn !border-rose-500 !text-rose-200" disabled={!!busy} onClick={() => void act('unlink', () => api.unlink(link.username))}>Confirmer la dissociation</button>}
      </div>
    </li>
  );
}

export function Account({ onOpen }: { onOpen: (username: string) => void }) {
  const [server, setServer] = useState<string | null>(null);
  const [links, setLinks] = useState<Link[] | null>(null);
  const [username, setUsername] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [challenge, setChallenge] = useState<{ c: Challenge; login?: boolean } | null>(null);
  const [transfer, setTransfer] = useState<{ code: string; expiresAt: number } | null>(null);
  const [code, setCode] = useState(''), [mode, setMode] = useState<'link' | 'login'>('link'), [confirmDelete, setConfirmDelete] = useState(false);
  const load = async () => {
    if (!api.hasSession()) { setLinks([]); return; }
    try { setLinks((await api.me()).links); } catch (e) { if ((e as api.AccountError).status === 401) setLinks([]); else setError((e as Error).message); }
  };
  useEffect(() => { void api.accountApi().then((u) => { setServer(u); if (u) void load(); }); }, []);
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(''); try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const prove = (u: string, login = false) => run(async () => { setChallenge({ c: (await api.startChallenge(u, login ? 'login' : 'link')).challenge, login }); });
  const submit = (e: FormEvent, how: 'verify' | 'follow') => { e.preventDefault(); void (how === 'verify' ? prove(username) : run(async () => { await api.follow(username); setUsername(''); await load(); })); };

  if (server === null) return null;
  if (!server) return (
    <section className="mx-auto max-w-2xl space-y-3 py-8" aria-label="Mon compte">
      <h1 className="font-display text-4xl">Mon compte</h1>
      <p className="text-zinc-300">Les comptes NeuilleChess ne sont pas encore activés sur ce site : le serveur qui conserve l’association et synchronise les parties n’est pas encore en ligne.</p>
      <p className="text-sm text-zinc-500">En attendant, vos parties restent sur cet appareil, comme aujourd’hui.</p>
    </section>
  );
  if (challenge) return <div className="mx-auto max-w-2xl py-6"><Proof challenge={challenge.c} login={challenge.login} onCancel={() => setChallenge(null)} onDone={() => { setChallenge(null); void load(); }} /></div>;

  const signedIn = links !== null && api.hasSession() && links.length > 0;
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-6" aria-label="Mon compte">
      <header>
        <p className="text-xs uppercase tracking-widest text-zinc-500">Compte NeuilleChess</p>
        <h1 className="font-display text-4xl">{signedIn ? 'Mes profils Chess.com' : 'Associer mon profil Chess.com'}</h1>
        <p className="mt-1 text-sm text-zinc-400">L’association est gardée sur le serveur : elle vous suit d’un appareil à l’autre, et vos nouvelles parties arrivent sans rien saisir. Aucun mot de passe Chess.com n’est jamais demandé.</p>
      </header>
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100">{error}</p>}

      {signedIn && <ul className="divide-y divide-edge border-y border-edge">{links!.map((l) => <LinkRow key={l.username} link={l} onChange={() => void load()} onOpen={onOpen} onProve={(u) => void prove(u)} />)}</ul>}

      <section aria-label={signedIn ? 'Ajouter un profil' : 'Associer un profil'} className="space-y-3">
        {!signedIn && <div className="flex gap-2"><button className={`tab ${mode === 'link' ? '' : ''}`} aria-selected={mode === 'link'} onClick={() => setMode('link')}>Première fois</button><button className="tab" aria-selected={mode === 'login'} onClick={() => setMode('login')}>J’ai déjà un compte</button></div>}
        {mode === 'link' || signedIn ? (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => submit(e, 'verify')}>
            <input className="field min-w-0 flex-1 basis-full sm:basis-auto" aria-label="Pseudo Chess.com" placeholder="Votre pseudo Chess.com" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <button className="btn btn-primary" disabled={busy || !username.trim()} type="submit">C’est mon profil</button>
            <button className="btn" disabled={busy || !username.trim()} type="button" onClick={(e) => submit(e as unknown as FormEvent, 'follow')}>Seulement le suivre</button>
            <p className="w-full text-xs text-zinc-500">« C’est mon profil » demande une preuve et donne le statut vérifié. « Seulement le suivre » n’en demande pas : le profil reste marqué « non vérifié ».</p>
          </form>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2">
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.loginWithCode(code); setCode(''); await load(); }); }}>
              <h2 className="font-display text-lg">Avec un code de connexion</h2>
              <p className="text-xs text-zinc-400">Sur un appareil déjà connecté : Mon compte › « Connecter un autre appareil ».</p>
              <input className="field w-full font-mono uppercase" aria-label="Code de connexion" placeholder="ABCD-EFGH" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
              <button className="btn btn-primary" disabled={busy || code.trim().length < 9} type="submit">Se connecter</button>
            </form>
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void prove(username, true); }}>
              <h2 className="font-display text-lg">Avec mon profil Chess.com</h2>
              <p className="text-xs text-zinc-400">Si votre profil est déjà vérifié : une nouvelle preuve vous reconnecte.</p>
              <input className="field w-full" aria-label="Pseudo Chess.com vérifié" placeholder="Votre pseudo Chess.com" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" spellCheck={false} />
              <button className="btn" disabled={busy || !username.trim()} type="submit">Prouver et me connecter</button>
            </form>
          </div>
        )}
      </section>

      {signedIn && (
        <section aria-label="Appareils et données" className="space-y-4 border-t border-edge pt-6">
          <h2 className="font-display text-xl">Appareils et données</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" disabled={busy} onClick={() => void run(async () => setTransfer(await api.transferCode()))}>Connecter un autre appareil</button>
            <button className="btn" onClick={() => void api.logout().then(() => setLinks([]))}>Se déconnecter</button>
            <button className="btn" onClick={() => void run(async () => { await api.logoutAll(); setLinks([]); })}>Déconnecter tous mes appareils</button>
            {!confirmDelete ? <button className="btn" onClick={() => setConfirmDelete(true)}>Supprimer mon compte</button>
              : <button className="btn !border-rose-500 !text-rose-200" onClick={() => void run(async () => { await api.deleteAccount(); setLinks([]); setConfirmDelete(false); })}>Confirmer : tout supprimer</button>}
          </div>
          {transfer && <p className="text-sm text-zinc-300" data-testid="transfer-code">Sur l’autre appareil, saisissez <code className="rounded bg-ink px-2 py-1 font-mono text-lg font-bold text-gold">{transfer.code}</code> dans Mon compte › J’ai déjà un compte. Valable 10 minutes, une seule fois.</p>}
          {confirmDelete && <p className="text-xs text-rose-200">La suppression efface le compte, toutes ses sessions et ses associations, ainsi que les parties synchronisées sur le serveur. Exception : les parties d’un profil qu’un autre compte suit aussi restent pour ce compte (ce sont des parties publiques de Chess.com, rattachées au profil et non à vous). Les parties et analyses gardées sur cet appareil ne sont pas touchées.</p>}
        </section>
      )}
    </div>
  );
}
