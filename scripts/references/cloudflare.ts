/**
 * Everything Cloudflare can do by itself from one API token: check the token, find the account, find or create
 * the D1 database. The token is the only thing a person has to create; it lives in a GitHub secret.
 */
export interface Resolved { account: string; database: string; created: boolean; tokenStatus: string; }
type F = typeof fetch;

async function call<T>(f: F, token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await f(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; errors?: { code?: number; message: string }[]; result?: T };
  if (!res.ok || !body.success) {
    const why = body.errors?.map((e) => `${e.code ?? ''} ${e.message}`.trim()).join('; ') || `HTTP ${res.status}`;
    // the token is only ever in the header: it cannot appear in this message
    throw new Error(`Cloudflare ${path.replace(/\/accounts\/[0-9a-f]+/, '/accounts/…')} : ${why}`);
  }
  return body.result as T;
}

/** Fills in the account and the database when they were not given, creating the database if it does not exist. */
export async function resolveD1(env: Record<string, string | undefined>, opts: { name: string; create: boolean; log?: (m: string) => void }, f: F = fetch): Promise<Resolved> {
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('Secret CLOUDFLARE_API_TOKEN absent : c’est la seule configuration qui doit être faite par une personne.');
  const log = opts.log ?? (() => {});
  // an account token is checked on its account, a user token on /user/tokens/verify: either is fine
  let tokenStatus = 'inconnu';
  try { tokenStatus = (await call<{ status: string }>(f, token, '/user/tokens/verify')).status; } catch { tokenStatus = 'jeton de compte (vérifié par l’accès au compte)'; }
  let account = env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const accounts = await call<{ id: string; name: string }[]>(f, token, '/accounts?per_page=50');
    if (accounts.length !== 1) throw new Error(`Le jeton donne accès à ${accounts.length} comptes : ajoutez le secret CLOUDFLARE_ACCOUNT_ID pour choisir.`);
    account = accounts[0].id;
    log('Compte Cloudflare trouvé automatiquement.');
  }
  let database = env.D1_DATABASE_ID, created = false;
  if (!database) {
    const list = await call<{ uuid: string; name: string }[]>(f, token, `/accounts/${account}/d1/database?name=${encodeURIComponent(opts.name)}&per_page=50`);
    const found = list.find((d) => d.name === opts.name);
    if (found) { database = found.uuid; log(`Base D1 « ${opts.name} » trouvée.`); }
    else if (opts.create) {
      database = (await call<{ uuid: string }>(f, token, `/accounts/${account}/d1/database`, { method: 'POST', body: JSON.stringify({ name: opts.name }) })).uuid;
      created = true;
      log(`Base D1 « ${opts.name} » créée.`);
    } else throw new Error(`Base D1 « ${opts.name} » introuvable (création non demandée).`);
  }
  return { account, database, created, tokenStatus };
}

/**
 * Read-only look at what production needs, for the check mode: is the domain a Cloudflare zone of this token,
 * which secrets exist (presence only, never a value). Never throws: every answer is informative.
 */
export async function infrastructure(env: Record<string, string | undefined>, account: string, domain: string, f: F = fetch) {
  const token = env.CLOUDFLARE_API_TOKEN!;
  const out: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID ? 'présent' : 'absent' };
  try {
    const zones = await call<{ name: string; status: string }[]>(f, token, `/zones?name=${encodeURIComponent(domain)}&per_page=5`);
    out.zone = zones.length ? `zone ${domain} trouvée (état : ${zones[0].status})` : `zone ${domain} absente de ce compte Cloudflare`;
  } catch (e) { out.zone = `lecture des zones impossible avec ce jeton (${(e as Error).message})`; }
  try {
    const dbs = await call<{ name: string }[]>(f, token, `/accounts/${account}/d1/database?per_page=50`);
    out.d1 = dbs.map((d) => d.name).join(', ') || 'aucune';
  } catch (e) { out.d1 = `liste impossible (${(e as Error).message})`; }
  try {
    const sub = await call<{ subdomain: string }>(f, token, `/accounts/${account}/workers/subdomain`);
    out.workersDev = sub.subdomain ? 'sous-domaine workers.dev configuré' : 'pas de sous-domaine workers.dev';
  } catch (e) { out.workersDev = `inconnu (${(e as Error).message})`; }
  return out;
}
