// Checks the shared analysis database named in public/config.json, without writing anything:
// reading works with the public key, a direct write is refused, and the function refuses a malformed upload.
import { readFileSync } from 'node:fs';
const { supabaseUrl, supabaseKey } = JSON.parse(readFileSync('public/config.json', 'utf8'));
if (!supabaseUrl) { console.log('No Supabase project in config.json'); process.exit(0); }
const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'content-type': 'application/json' };
const base = supabaseUrl.replace(/\/$/, '') + '/rest/v1';
let failed = false;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failed = true; };
const read = await fetch(`${base}/shared_analyses?select=fp,depth,engine&limit=1`, { headers });
check(read.ok, `lecture (${read.status})`);
const count = await fetch(`${base}/shared_analyses?select=fp`, { headers: { ...headers, Prefer: 'count=exact', Range: '0-0' } });
console.log(`     analyses partagées : ${count.headers.get('content-range')?.split('/')[1] ?? '?'}`);
const write = await fetch(`${base}/shared_analyses`, { method: 'POST', headers, body: JSON.stringify({ fp: '0'.repeat(32), rank: 999, engine: 'x', depth: 'deep', analysis: {} }) });
check(write.status === 401 || write.status === 403, `écriture directe refusée (${write.status})`);
const bad = await fetch(`${base}/rpc/publish_analysis`, { method: 'POST', headers, body: JSON.stringify({ p_fp: 'pas-une-empreinte', p_analysis: {} }) });
check(bad.ok && (await bad.json()) === false, 'envoi malformé refusé par la fonction');
process.exit(failed ? 1 : 0);
