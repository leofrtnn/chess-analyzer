import { BoardSettings } from '../components/BoardSettings';
import { SyncCard } from '../components/SyncCard';
import { InstallCard } from '../components/AppBanner';

export function Settings() {
  return <div className="space-y-4"><h1 className="text-xl font-black">Réglages</h1><InstallCard /><BoardSettings /><SyncCard /></div>;
}
