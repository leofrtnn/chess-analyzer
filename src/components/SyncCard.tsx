import { useState } from 'react';
import { newCode, readCode, syncNow, tidy, writeCode } from '../neuille/sync';
import { Card } from './ui';

export function SyncCard() {
  const [code, setCode] = useState(readCode);
  const [typed, setTyped] = useState('');
  const [state, setState] = useState('');
  const run = async () => { setState('Synchronisation…'); const r = await syncNow(); setState(r === 'ok' ? 'Synchronisé.' : r === 'off' ? 'Le serveur n’est pas activé : tout reste sur cet appareil.' : 'Échec (hors ligne ?). Tes réglages restent sur cet appareil.'); };
  const use = (c: string) => { writeCode(c); setCode(c); setState(''); if (c) void run(); };
  return (
    <Card title="Synchroniser mes appareils" note="Sans compte : un code personnel relie tes réglages et tes conversations. Toute personne qui le connaît peut les lire, garde-le pour toi.">
      {code ? (
        <div className="space-y-2 text-sm">
          <p>Ton code : <code className="select-all rounded bg-raised px-2 py-1 font-bold tracking-wider">{code.match(/.{1,5}/g)!.join('-')}</code></p>
          <div className="flex gap-2"><button className="btn" onClick={run}>Synchroniser maintenant</button><button className="btn" onClick={() => use('')}>Délier cet appareil</button></div>
        </div>
      ) : (
        <div className="space-y-2">
          <button className="btn btn-primary" onClick={() => use(newCode())}>Créer mon code</button>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (tidy(typed).length === 20) use(tidy(typed)); else setState('Un code contient 20 caractères.'); }}>
            <input className="field min-w-0 flex-1" aria-label="Code d’un autre appareil" placeholder="Code d’un autre appareil" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <button className="btn">Relier</button>
          </form>
        </div>
      )}
      {state && <p className="mt-2 text-xs text-zinc-400" role="status">{state}</p>}
    </Card>
  );
}
