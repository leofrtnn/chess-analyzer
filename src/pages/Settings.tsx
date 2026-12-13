import { BoardSettings } from '../components/BoardSettings';
import { SyncCard } from '../components/SyncCard';

export function Settings() {
  return <div className="space-y-4"><h1 className="text-xl font-black">Réglages</h1><BoardSettings /><SyncCard /></div>;
}
