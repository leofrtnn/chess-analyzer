/**
 * Deploys server-account/ to Cloudflare from GitHub Actions. Needs only the CLOUDFLARE_API_TOKEN secret
 * (permissions: Account › D1 › Edit, Account › Workers Scripts › Edit). The database id is found or created here and
 * written to a temporary copy of wrangler.toml, never to the repository. Prepared but not yet run: no token exists today.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolveD1 } from './references/cloudflare';

// personal data live in their own database: separate from the shared analyses and the rating-band references,
// so that they can be backed up, exported and deleted on their own
const r = await resolveD1(process.env, { name: 'neuillechess-accounts', create: true, log: console.log });
const config = readFileSync('server-account/wrangler.toml', 'utf8').replace('FILLED_BY_DEPLOYMENT', r.database);
writeFileSync('server-account/wrangler.deploy.toml', config);
execFileSync('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'server-account/wrangler.deploy.toml'], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: r.account } });
console.log('Serveur de comptes déployé. Adresse : voir la sortie de wrangler (…workers.dev). Reste à la mettre dans public/config.json (accountApi).');
