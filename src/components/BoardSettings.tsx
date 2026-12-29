/** Board appearance, with a live preview. Every change applies everywhere at once and is remembered. */
import { PIECE_SETS, PieceShape } from './pieces';
import { playSound } from '../sound/play';
import { Board } from './Board';
import { BOARD_THEMES, DEFAULTS, setPrefs, type BoardTheme, type PieceSet, type Prefs } from '../prefs';
import { usePrefs } from '../usePrefs';
import { Card } from './ui';

const Toggle = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center justify-between gap-3 py-1 text-sm">{label}<input type="checkbox" className="size-5 accent-violet" checked={value} onChange={(e) => onChange(e.target.checked)} /></label>
);
const COLORS: [keyof Pick<Prefs, 'arrow' | 'selection' | 'lastMove'>, string][] = [['arrow', 'Flèches du moteur'], ['selection', 'Case sélectionnée'], ['lastMove', 'Dernier coup']];

export function BoardSettings() {
  const p = usePrefs();
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <div className="lg:sticky lg:top-2 lg:self-start">
        <Board fen="r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 5" flipped={p.flip} last={{ from: 5, to: 26 }} arrows={[{ uci: 'f3g5', color: p.arrow }]} />
        <p className="mt-1 text-center text-xs text-zinc-500">Aperçu en direct</p>
      </div>
      <div className="space-y-4">
        <Card title="Cases">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((k) => { const [light, dark, name] = BOARD_THEMES[k]; return (
              <button key={k} aria-pressed={p.theme === k} onClick={() => setPrefs({ theme: k })} className={`cursor-pointer rounded-xl border-2 p-1.5 text-xs ${p.theme === k ? 'border-violet' : 'border-edge'}`}>
                <svg viewBox="0 0 40 20" className="w-full rounded" aria-hidden="true"><rect width="40" height="20" fill={light} />{[0, 1, 2, 3].map((i) => <rect key={i} x={i * 10} y={i % 2 ? 0 : 10} width="10" height="10" fill={dark} />)}</svg>{name}
              </button>); })}
          </div>
        </Card>
        <Card title="Pièces">
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(PIECE_SETS) as PieceSet[]).map((set) => (
              <button key={set} aria-pressed={p.pieces === set} onClick={() => setPrefs({ pieces: set })} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-1.5 text-left text-sm ${p.pieces === set ? 'border-violet' : 'border-edge'}`}>
                <svg viewBox="0 0 400 200" className="w-28 shrink-0 rounded-lg" aria-hidden="true">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} x={(i % 4) * 100} y={Math.floor(i / 4) * 100} width="100" height="100" fill={BOARD_THEMES[p.theme][(i + Math.floor(i / 4)) % 2]} />)}
                  {(['w', 'b'] as const).map((c, row) => (['k', 'q', 'n', 'p'] as const).map((t, i) => <g key={c + t} transform={`translate(${i * 100} ${row * 100})`}><PieceShape type={t} color={c} set={set} /></g>))}
                </svg>
                <span className="min-w-0"><b className="block">{PIECE_SETS[set].name}</b><span className="block truncate text-xs text-zinc-500">{PIECE_SETS[set].by}</span></span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">Jeux de pièces libres, réunis par Lichess. Auteurs et licences : <a className="underline underline-offset-2" href="pieces/CREDITS.txt" target="_blank" rel="noreferrer">crédits</a>.</p>
        </Card>
        <Card title="Sons">
          <Toggle label="Sons des coups" value={p.sound} onChange={(sound) => { setPrefs({ sound }); if (sound) playSound('move'); }} />
          <label className="block py-1 text-sm">Volume : {Math.round(p.volume * 100)} %<input type="range" min="0" max="100" step="5" value={Math.round(p.volume * 100)} disabled={!p.sound} onChange={(e) => setPrefs({ volume: Number(e.target.value) / 100 })} onPointerUp={() => playSound('move')} className="w-full accent-violet" /></label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {([['move', 'Coup'], ['capture', 'Prise'], ['castle', 'Roque'], ['check', 'Échec'], ['promote', 'Promotion'], ['illegal', 'Coup interdit'], ['end', 'Fin de partie']] as const).map(([k, l]) => (
              <button key={k} className="chip" disabled={!p.sound} onClick={() => playSound(k)}>{l}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-zinc-500">Des sons de bois, fabriqués pour NeuilleChess.</p>
        </Card>
        <Card title="Affichage">
          {COLORS.map(([k, label]) => <label key={k} className="flex items-center justify-between gap-3 py-1 text-sm">{label}<input type="color" value={p[k]} onChange={(e) => setPrefs({ [k]: e.target.value })} className="h-7 w-12 cursor-pointer rounded bg-transparent" /></label>)}
          <Toggle label="Coordonnées" value={p.coords} onChange={(coords) => setPrefs({ coords })} />
          <Toggle label="Coups légaux" value={p.legal} onChange={(legal) => setPrefs({ legal })} />
          <Toggle label="Noirs en bas (hors revue de partie)" value={p.flip} onChange={(flip) => setPrefs({ flip })} />
          <Toggle label="Animations des pièces" value={p.animations} onChange={(animations) => setPrefs({ animations })} />
          <label className="block py-1 text-sm">Durée d’un déplacement : {p.speed} ms<input type="range" min="80" max="600" step="20" value={p.speed} disabled={!p.animations} onChange={(e) => setPrefs({ speed: Number(e.target.value) })} className="w-full accent-violet" /></label>
          <label className="block py-1 text-sm">Taille de l’échiquier : {p.size} %<input type="range" min="60" max="100" step="5" value={p.size} onChange={(e) => setPrefs({ size: Number(e.target.value) })} className="w-full accent-violet" /></label>
          <button className="btn mt-2" onClick={() => setPrefs(DEFAULTS)}>Restaurer les réglages par défaut</button>
        </Card>
      </div>
    </div>
  );
}
