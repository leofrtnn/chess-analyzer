import { BoardSettings } from '../components/BoardSettings';
import { SyncCard } from '../components/SyncCard';
import { InstallCard } from '../components/AppBanner';
import { PageHead } from '../components/ui';

export function Settings() {
  return <div className="space-y-4"><PageHead title="Réglages">L’échiquier, les pièces et l’affichage. Tout est enregistré sur cet appareil.</PageHead><InstallCard /><BoardSettings /><SyncCard /></div>;
}
