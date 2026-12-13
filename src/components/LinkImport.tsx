/** Paste one link or several: preview, then analyse or just keep. */
import { useRef, useState } from 'react';
import { DEPTHS, isProvisional, type Analysis, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { LOCAL_OWNER } from '../library/import';
import { NeedPlayer, asGame, findChessCom, findLichess, parseLink, type Found, type GameLink } from '../library/link';
import { fingerprint } from '../library/pgnfile';
import { getResult, readList } from '../storage/db';
import { publicProfile, Avatar } from './Players';
import { CADENCE_FR, ErrorBox, Select } from './ui';
import { Mascot } from './Mascot';

export interface Linked { owner: string; game: Game; }
type Side = 'w' | 'b' | 'none';
interface Item { text: string; link?: GameLink; state: 'search' | 'ready' | 'error' | 'player'; message?: string; found?: Found; side?: Side; known?: Analysis; avatars?: (string | undefined)[]; }
const DEPTH_FR: Record<DepthKey, string> = { fast: 'Rapide', standard: 'Standard', deep: 'Approfondie' };
const day = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export function LinkImport({ me, busy, onImport, onOpen }: {
  /** The player this device follows, to recognise your own games. */
  me: string; busy: boolean;
  onImport: (list: Linked[], depth?: DepthKey) => Promise<void>;
  onOpen: (owner: string, game: Game) => void;
}) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [depth, setDepth] = useState<DepthKey>('standard');
  const [player, setPlayer] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = useRef<AbortController | null>(null);

  const patch = (i: number, p: Partial<Item>) => setItems((old) => old.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const mine = (f: Found, who: string): Side => (who && f.white.name.toLowerCase() === who.toLowerCase() ? 'w' : who && f.black.name.toLowerCase() === who.toLowerCase() ? 'b' : 'none');

  const look = async (list: Item[], extra: string, signal: AbortSignal) => {
    for (const [i, item] of list.entries()) {
      if (signal.aborted || !item.link || item.state !== 'search') continue;
      try {
        const link = item.link;
        const found = link.site === 'lichess' ? await findLichess(link)
          : await findChessCom(link, [extra, me, ...readList('favorites'), ...readList('recent')], (message) => patch(i, { message }), signal);
        if (signal.aborted) return;
        const side = mine(found, me || extra), known = await getResult(fingerprint(found.pgn));
        patch(i, { state: 'ready', found, side, known, message: undefined });
        if (found.site === 'chess.com') void Promise.all([publicProfile(found.white.name), publicProfile(found.black.name)]).then((p) => patch(i, { avatars: p.map((x) => x?.avatar) }));
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        patch(i, { state: e instanceof NeedPlayer ? 'player' : 'error', message: (e as Error).message });
      }
    }
  };
  const start = (value = text, extra = player) => {
    const lines = [...new Set(value.split(/\s+/).filter(Boolean))].slice(0, 20);
    setDone(''); setError('');
    if (!lines.length) { setItems([]); setError('Colle le lien d’une partie Chess.com ou Lichess.'); return; }
    const list = lines.map((line): Item => {
      try { return { text: line, link: parseLink(line), state: 'search' }; }
      catch (e) { return { text: line, state: 'error', message: (e as Error).message }; }
    });
    run.current?.abort();
    run.current = new AbortController();
    setItems(list);
    void look(list, extra, run.current.signal);
  };
  const paste = async () => {
    try { const v = await navigator.clipboard.readText(); setText(v); start(v); }
    catch { setError('Ton navigateur ne me laisse pas lire le presse-papiers : colle le lien dans le champ.'); }
  };
  const cancel = () => { run.current?.abort(); setItems([]); setText(''); setError(''); setDone(''); };

  const linked = (item: Item): Linked => {
    const side = item.side === 'none' ? null : item.side!, game = asGame(item.found!, side);
    const name = side ? item.found![side === 'w' ? 'white' : 'black'].name : '';
    // your own games join your profile; the others are kept apart so they do not weigh on your statistics
    return { game, owner: side ? me || (item.found!.site === 'chess.com' ? name : LOCAL_OWNER) : LOCAL_OWNER };
  };
  const ready = items.filter((i) => i.state === 'ready');
  const add = async (list: Item[], d?: DepthKey) => {
    await onImport(list.map(linked), d);
    setDone(`${list.length} partie(s) dans ton historique.`);
  };
  const needPlayer = items.some((i) => i.state === 'player');

  return (
    <div className="space-y-3">
      <form className="link-box" onSubmit={(e) => { e.preventDefault(); start(); }}>
        <h2 className="text-xl font-bold">Analyser une partie</h2>
        <p className="mb-3 text-sm text-zinc-400">Colle le lien d’une partie Chess.com ou Lichess. Plusieurs liens : un par ligne.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 gap-2">
            <textarea className="field min-w-0 flex-1 resize-y" rows={Math.min(5, Math.max(1, text.split('\n').length))} aria-label="Lien de la partie" placeholder="Colle ton lien ici" value={text} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={(e) => setText(e.target.value)} onPaste={(e) => { const v = e.clipboardData.getData('text'); if (/(chess\.com|lichess\.org)\//i.test(v)) { e.preventDefault(); const next = [text.trim(), v.trim()].filter(Boolean).join('\n'); setText(next); start(next); } }} />
            <button type="button" className="btn !px-3" aria-label="Coller le lien" title="Coller le lien" onClick={() => void paste()}>📋</button>
          </div>
          <button className="btn btn-primary !py-3 sm:!px-6">Analyser</button>
        </div>
        <p className="mt-2 text-xs text-zinc-500">Tu as un fichier ou un PGN ? <a className="text-electric underline" href="#/@import">Importe-le ici</a>.</p>
      </form>
      {error && <ErrorBox>{error}</ErrorBox>}
      {needPlayer && (
        <form className="card flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (player.trim()) start(text, player.trim()); }}>
          <label className="min-w-0 flex-1 text-sm">Pseudo Chess.com d’un des deux joueurs
            <input className="field mt-1 block w-full" aria-label="Pseudo d’un joueur de la partie" value={player} autoCapitalize="none" autoCorrect="off" onChange={(e) => setPlayer(e.target.value)} /></label>
          <button className="btn btn-primary" disabled={!player.trim()}>Chercher la partie</button>
        </form>
      )}
      {items.map((item, i) => {
        const f = item.found;
        if (!f) return (
          <div key={item.text} className="card flex items-center gap-3 !p-3 text-sm" role={item.state === 'search' ? 'status' : 'alert'}>
            <Mascot mood={item.state === 'search' ? 'loading' : item.state === 'player' ? 'thinking' : 'sad'} size={48} />
            <div className="min-w-0"><div className="truncate text-xs text-zinc-500">{item.text}</div>{item.message ?? 'Je récupère la partie…'}</div>
          </div>
        );
        const person = (c: 'w' | 'b', k: number) => {
          const p = c === 'w' ? f.white : f.black;
          return (
            <div className="flex items-center gap-2">
              <Avatar key={p.name} src={item.avatars?.[k]} name={p.name} size={40} />
              <span className={`piece-dot ${c}`} title={c === 'w' ? 'Blancs' : 'Noirs'}>{c === 'w' ? '♔' : '♚'}</span>
              <b className="min-w-0 truncate">{p.name}</b><span className="text-zinc-400">{p.rating || '?'}</span>
              {item.side === c && <span className="rounded bg-violet/30 px-1 text-xs">Toi</span>}
            </div>
          );
        };
        const l = linked(item);
        return (
          <section key={item.text} className="card pop" aria-label={`Partie ${f.white.name} contre ${f.black.name}`}>
            <div className="space-y-2">{person('w', 0)}{person('b', 1)}</div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {([['Résultat', f.result === '1/2-1/2' ? 'Nulle' : f.result === '1-0' ? 'Les Blancs gagnent' : f.result === '0-1' ? 'Les Noirs gagnent' : f.result], ['Cadence', `${CADENCE_FR[f.timeClass] ?? f.timeClass} ${f.timeControl}`], ['Date', day(f.endTime)], ['Coups', String(f.moves)], ['Ouverture', f.opening], ['Source', f.site === 'lichess' ? 'Lichess' : 'Chess.com']] as const)
                .map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-zinc-500">{k}</dt><dd className="truncate">{v}</dd></div>)}
            </dl>
            <label className="mt-3 block text-sm text-zinc-400">Tu jouais <Select label="Ta couleur dans cette partie" value={item.side!} onChange={(side) => patch(i, { side })} options={[['w', 'les Blancs'], ['b', 'les Noirs'], ['none', 'aucun des deux']]} /></label>
            {item.known && <p className="mt-2 text-sm text-mint">Déjà analysée sur cet appareil ({isProvisional(item.known) ? 'analyse rapide' : `analyse ${DEPTH_FR[item.known.depth].toLowerCase()}`}) : rien à recalculer.</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {item.known ? <button className="btn btn-primary" onClick={() => void add([item]).then(() => onOpen(l.owner, l.game))}>Ouvrir la revue</button> : (
                <>
                  <Select label="Type d’analyse" value={depth} onChange={setDepth} options={Object.keys(DEPTHS).map((k): [DepthKey, string] => [k as DepthKey, DEPTH_FR[k as DepthKey]])} />
                  <button className="btn btn-primary" disabled={busy} onClick={() => void add([item], depth)}>{busy ? 'Une analyse est en cours…' : 'Lancer l’analyse'}</button>
                </>
              )}
              <button className="btn" onClick={() => void add([item])}>Importer sans analyser</button>
              <button className="btn" onClick={cancel}>Annuler</button>
            </div>
          </section>
        );
      })}
      {ready.length > 1 && (
        <div className="card flex flex-wrap items-center gap-2">
          <b className="mr-auto text-sm">{ready.length} parties trouvées</b>
          <button className="btn btn-primary" disabled={busy} onClick={() => void add(ready, depth)}>Tout analyser</button>
          <button className="btn" onClick={() => void add(ready)}>Tout importer</button>
        </div>
      )}
      {done && <p className="text-sm text-mint" role="status">{done}</p>}
    </div>
  );
}
