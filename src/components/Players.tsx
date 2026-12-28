/** Who had which colour: never left to a text colour alone. */
import { useEffect, useState } from 'react';
import { fetchCountry, fetchProfile, type Profile } from '../api/chesscom';

const profiles = new Map<string, Promise<Profile | null>>();
export const publicProfile = (name: string) => {
  const key = name.toLowerCase();
  let p = profiles.get(key);
  if (!p) profiles.set(key, (p = fetchProfile(name).catch(() => null)));
  return p;
};

/** Chess.com's own picture for members without one; a plain silhouette if it cannot be loaded. */
const CHESSCOM_DEFAULT = 'https://www.chess.com/bundles/web/images/noavatar_l.84a92436.gif';
const SILHOUETTE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#3a3d52"/><circle cx="40" cy="30" r="15" fill="#c9cbdc"/><path d="M12 80c2-20 14-30 28-30s26 10 28 30z" fill="#c9cbdc"/></svg>')}`;

export function Avatar({ src, name, size }: { src?: string; name: string; size: number }) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = [src, CHESSCOM_DEFAULT].find((u): u is string => !!u && !failed.includes(u)) ?? SILHOUETTE;
  return <img src={url} alt={`Photo de ${name}`} width={size} height={size} loading="lazy" onError={() => setFailed((f) => [...f, url])} className="shrink-0 rounded-xl bg-raised object-cover ring-1 ring-white/10" style={{ width: size, height: size }} />;
}

const SPECIAL: Record<string, string> = { XE: 'gb-eng', XS: 'gb-sct', XW: 'gb-wls' };
/** Flag and country name from the profile. Nothing is shown when Chess.com gives no real country. */
export function Country({ url }: { url?: string }) {
  const code = url?.split('/').pop()?.toUpperCase() ?? '';
  const [name, setName] = useState('');
  const [broken, setBroken] = useState(false);
  useEffect(() => { let live = true; setName(''); setBroken(false); if (url) void fetchCountry(url).then((c) => live && setName(c.name), () => undefined); return () => { live = false; }; }, [url]);
  if (!code) return null;
  const file = SPECIAL[code] ?? (code.startsWith('X') ? '' : code.toLowerCase());
  return (
    <span className="inline-flex items-center gap-1.5">
      {file && !broken && <img src={`https://flagcdn.com/h24/${file}.png`} alt={`Drapeau : ${name || code}`} height="12" className="h-3 rounded-sm" onError={() => setBroken(true)} />}
      <span>{name || code}</span>
    </span>
  );
}

export function PlayerBar({ name, color, rating, score, you, lookup }: { name: string; color: 'w' | 'b'; rating?: number; score: string; you: boolean; lookup: boolean }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => { let live = true; setProfile(null); if (lookup) void publicProfile(name).then((p) => live && setProfile(p)); return () => { live = false; }; }, [name, lookup]);
  return (
    <div className="flex items-center gap-2 rounded-xl px-1 py-1 text-sm">
      <Avatar key={name} src={profile?.avatar} name={name} size={30} />
      <span className={`flex items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-bold ring-1 ring-white/20 ${color === 'w' ? 'bg-white text-black' : 'bg-black text-white'}`}><span aria-hidden="true">{color === 'w' ? '♔' : '♚'}</span>{color === 'w' ? 'Blancs' : 'Noirs'}</span>
      <b className="min-w-0 truncate">{name}</b>
      {!!rating && <span className="t-num text-zinc-400">{rating}</span>}
      {you && <span className="rounded-md bg-violet/30 px-1.5 text-xs font-semibold">Toi</span>}
      <b className="t-num ml-auto text-lg" title="Résultat">{score}</b>
    </div>
  );
}
