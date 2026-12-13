import { useState } from 'react';
import { createBackup, restoreBackup } from '../storage/backup';
import { Card } from './ui';

export function BackupCard() {
  const [message, setMessage] = useState('');
  const save = async () => {
    const url = URL.createObjectURL(new Blob([await createBackup()], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `neuillechess-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Card title="Sauvegarde de mes analyses" note="Tes parties et analyses sont enregistrées dans ce navigateur. Ce fichier permet de les mettre à l’abri ou de les reprendre sur un autre appareil.">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-primary" onClick={() => void save().catch(() => setMessage('La sauvegarde a échoué.'))}>Télécharger la sauvegarde</button>
        <label className="btn">Restaurer un fichier<input type="file" accept=".json,application/json" className="hidden" onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setMessage('Restauration…');
          void file.text().then(restoreBackup).then((r) => setMessage(`${r.games} parties et ${r.analyses} analyses restaurées.`), (err) => setMessage((err as Error).message));
        }} /></label>
      </div>
      {message && <p className="mt-2 text-sm text-amber-200" role="status">{message}</p>}
    </Card>
  );
}
