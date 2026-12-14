/**
 * Deploys server-account/ to Cloudflare from GitHub Actions. Needs only the CLOUDFLARE_API_TOKEN secret
 * (permissions: Account › D1 › Edit, Account › Workers Scripts › Edit). The database id is found or created here and
 * written to a temporary copy of wrangler.toml, never to the repository. Served on api.neuillechess.com when that zone is
 * on the Cloudflare account; otherwise it stops and says why (no silent workers.dev fallback).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveD1 } from './references/cloudflare';

// personal data live in their own database: separate from the shared analyses and the rating-band references,
// so that they can be backed up, exported and deleted on their own
const r = await resolveD1(process.env, { name: 'neuillechess-accounts', create: true, log: console.log });
// The session cookie is only protected when the server is on the site's own domain: api.neuillechess.com.
// That needs the neuillechess.com zone on this Cloudflare account. Without it, nothing is deployed, unless someone
// explicitly accepts the weaker workers.dev mode (ALLOW_WORKERS_DEV=1): there is no silent fallback.
const DOMAIN = process.env.ACCOUNT_DOMAIN ?? 'api.neuillechess.com';
const zoneName = DOMAIN.split('.').slice(-2).join('.');
const zones = await fetch(`https://api.cloudflare.com/client/v4/zones?name=${zoneName}`, { headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } })
  .then((x) => x.json() as Promise<{ success: boolean; result?: { status: string }[] }>).catch(() => ({ success: false, result: [] }));
const zone = zones.success && zones.result?.length ? zones.result[0] : null;
let config = readFileSync('server-account/wrangler.toml', 'utf8').replace('FILLED_BY_DEPLOYMENT', r.database);
if (zone && zone.status === 'active') {
  config += `\nroutes = [{ pattern = "${DOMAIN}", custom_domain = true }]\nworkers_dev = false\n`;
  console.log(`Zone ${zoneName} active sur Cloudflare : le serveur sera servi sur https://${DOMAIN}.`);
} else if (process.env.ALLOW_WORKERS_DEV === '1') {
  console.log(`ATTENTION : zone ${zoneName} ${zone ? `dans l'état « ${zone.status} »` : 'absente de ce compte Cloudflare'} ; déploiement sur workers.dev demandé explicitement (session conservée dans le navigateur, protection réduite).`);
} else {
  console.error(`BLOCAGE : la zone ${zoneName} ${zone ? `est dans l'état « ${zone.status} »` : "n'est pas gérée par ce compte Cloudflare (ou le jeton ne peut pas la lire)"}.`);
  console.error(`Pour servir le serveur sur ${DOMAIN}, ajoutez ${zoneName} à Cloudflare (serveurs de noms à changer chez le registraire), ou relancez avec ALLOW_WORKERS_DEV=1 pour accepter consciemment le mode workers.dev.`);
  process.exit(2);
}
writeFileSync('server-account/wrangler.deploy.toml', config);
execFileSync('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'server-account/wrangler.deploy.toml'], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: r.account } });
if (zone?.status === 'active') {
  // the custom domain can take a minute to answer
  let ok = false;
  for (let i = 0; i < 12 && !ok; i++) { ok = await fetch(`https://${DOMAIN}/api/account/health`).then((x) => x.ok).catch(() => false); if (!ok) await new Promise((res) => setTimeout(res, 10_000)); }
  console.log(ok ? `Vérifié : https://${DOMAIN}/api/account/health répond.` : `Déployé, mais https://${DOMAIN}/api/account/health ne répond pas encore : à vérifier.`);
  if (!ok) process.exit(3);
}
console.log('Reste à mettre cette adresse dans public/config.json (accountApi) : rien ne la change automatiquement.');
