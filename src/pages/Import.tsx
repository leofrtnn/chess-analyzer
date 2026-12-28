import { useState } from 'react';
import { DEPTHS, type DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { BackupCard } from '../components/BackupCard';
import { LinkImport, type Linked } from '../components/LinkImport';
import { readList } from '../storage/db';
import { Card, ErrorBox, PageHead, Select } from '../components/ui';
import { LOCAL_OWNER, toImportedGame } from '../library/import';
import { readPgnText, type ImportReport, type ImportedPgn } from '../library/pgnfile';

const ownerOf = (imp: ImportedPgn, me: string) =>
  me.trim() && [imp.headers.White, imp.headers.Black].some((n) => n?.trim().toLowerCase() === me.trim().toLowerCase()) ? me.trim() : LOCAL_OWNER;

/** Chess.com username, a link to one game, or a PGN: every way to bring games in, on one page. */
export function Import({ defaultName, busy, onAdd, onSearch, onLinks, onOpenLinked }: {
  defaultName: string; busy: boolean;
  onSearch: (username: string) => void; onLinks: (list: Linked[], depth?: DepthKey) => Promise<void>; onOpenLinked: (owner: string, id: string) => void;
  /** Saves the games in a profile and returns how many were not already there. */
  onAdd: (owner: string, games: Game[], analyze?: DepthKey) => Promise<number>;
}) {
  const [text, setText] = useState('');
  const [me, setMe] = useState(defaultName);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [name, setName] = useState(defaultName);
  const known = [...new Set([...readList('favorites'), ...readList('recent')])].slice(0, 8);

  const read = (value: string) => {
    setMessage(''); setError('');
    if (!value.trim()) { setReport(null); setError('Colle un PGN ou choisis un fichier.'); return; }
    setReport(readPgnText(value));
  };
  const files = async (list: FileList | null) => {
    if (!list?.length) return;
    const all = [...list];
    if (all.reduce((s, f) => s + f.size, 0) > 5_000_000) { setError('Fichier trop lourd (5 Mo au maximum).'); return; }
    const value = (await Promise.all(all.map((f) => f.text()))).join('\n\n');
    setText(value); read(value);
  };
  const addAll = async () => {
    const groups = new Map<string, Game[]>();
    for (const imp of report!.games) { const o = ownerOf(imp, me); groups.set(o, [...(groups.get(o) ?? []), toImportedGame(imp, me)]); }
    let added = 0;
    for (const [owner, games] of groups) added += await onAdd(owner, games);
    const already = report!.games.length - added;
    setMessage(`${added} partie(s) ajoutée(s)${already ? `, ${already} déjà présente(s)` : ''}. ${[...groups.keys()].map((o) => (o === LOCAL_OWNER ? 'Mes imports' : o)).join(' et ')}.`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHead title="Importer mes parties">Depuis Chess.com, par le lien d’une partie ou avec un fichier PGN.</PageHead>
      <form className="card" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
        <h2 className="mb-1 text-lg font-bold">Synchroniser avec Chess.com</h2>
        <p className="mb-2 text-sm text-zinc-400">Toutes vos parties publiques, sans compte ni mot de passe. Les nouvelles arrivent à chaque visite.</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="field flex-1" placeholder="Pseudo Chess.com" aria-label="Pseudo Chess.com" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary" disabled={!name.trim()}>Synchroniser</button>
        </div>
        {known.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{known.map((u) => <button type="button" key={u} className="btn !py-1 !text-xs" onClick={() => onSearch(u)}>{u}</button>)}</div>}
      </form>
      <LinkImport me={defaultName} busy={busy} onImport={onLinks} onOpen={(o, g) => onOpenLinked(o, g.id)} />
      <Card title="Importer un PGN" info="PGN de n’importe quelle source : Chess.com, Lichess, partie notée à la main…">
        <div className={`rounded-xl border-2 border-dashed p-3 ${over ? 'border-violet bg-violet/10' : 'border-edge'}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void files(e.dataTransfer.files); else { const v = e.dataTransfer.getData('text'); setText(v); read(v); } }}>
          <textarea className="field h-40 w-full font-mono !text-xs" aria-label="PGN" placeholder={'Colle ton PGN ici, ou dépose un fichier .pgn\n\n1. e4 e5 2. Nf3 Nc6 …'} value={text} onChange={(e) => setText(e.target.value)} />
          <label className="btn mt-2">Choisir un fichier<input type="file" accept=".pgn,.txt,text/plain" multiple className="sr-only" onChange={(e) => void files(e.target.files)} /></label>
        </div>
        <label className="mt-3 block text-sm text-zinc-400">Ton nom dans ces parties (facultatif)
          <input className="field mt-1 block w-full" value={me} onChange={(e) => setMe(e.target.value)} autoCapitalize="none" autoCorrect="off" placeholder="Pseudo Chess.com ou nom dans le PGN" />
        </label>
        <p className="mt-1 text-xs text-zinc-500">Les parties à ton nom rejoignent ton profil. Les autres vont dans « Mes imports ».</p>
        <button className="btn btn-primary mt-3" onClick={() => read(text)}>Vérifier le PGN</button>
      </Card>
      {error && <ErrorBox>{error}</ErrorBox>}
      {report && (
        <Card title={`${report.games.length} partie(s) lisible(s) sur ${report.total}`} note={report.duplicates ? `${report.duplicates} doublon(s) ignoré(s) dans ce texte.` : undefined}>
          {report.errors.length > 0 && <div className="mb-3"><ErrorBox><ul>{report.errors.slice(0, 10).map((e) => <li key={e.index + e.message}>{e.message}</li>)}</ul></ErrorBox></div>}
          {report.games.length > 1 && <button className="btn btn-primary mb-3" onClick={() => void addAll()}>Ajouter les {report.games.length} parties</button>}
          {message && <p className="mb-3 text-sm text-mint" role="status">{message}</p>}
          <ul className="space-y-2">
            {report.games.map((imp) => (
              <li key={imp.fp} className="flex flex-wrap items-center gap-2 rounded-xl border border-edge p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <b>{imp.headers.White ?? 'Blancs'} – {imp.headers.Black ?? 'Noirs'}</b>
                  <div className="text-xs text-zinc-500">{imp.parsed.moves.length} demi-coups, {imp.unfinished ? 'partie inachevée (hors taux de victoire)' : `résultat ${imp.headers.Result}`}{imp.headers.Date ? `, le ${imp.headers.Date}` : ''}</div>
                </div>
                <Select label="Analyser" value="" onChange={(d) => d && void onAdd(ownerOf(imp, me), [toImportedGame(imp, me)], d as DepthKey)}
                  options={[['', busy ? 'Analyse en cours…' : 'Analyser…'], ...(busy ? [] : Object.keys(DEPTHS).filter((k) => k !== 'fast').map((k): [string, string] => [k, { fast: 'Rapide', standard: 'Standard', deep: 'Profonde' }[k as DepthKey]]))]} />
              </li>
            ))}
          </ul>
          {report.games.length === 1 && <button className="btn mt-3" onClick={() => void addAll()}>Ajouter au profil</button>}
        </Card>
      )}
      <BackupCard />
    </div>
  );
}
