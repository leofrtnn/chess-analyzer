#!/usr/bin/env bash
# Creates the D1 database if needed, deploys the Worker and points the built site at it.
set -euo pipefail
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then echo "No CLOUDFLARE_API_TOKEN secret: nothing deployed, analyses stay on each device."; exit 1; fi
if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  # the account the token belongs to (the token is never printed)
  CLOUDFLARE_ACCOUNT_ID=$(curl -sf -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/accounts | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).result??[];if(r.length!==1){console.error(r.length+" comptes Cloudflare pour ce jeton : renseigner CLOUDFLARE_ACCOUNT_ID");process.exit(1)}console.log(r[0].id)})')
  export CLOUDFLARE_ACCOUNT_ID
fi
wrangler="npx --yes wrangler@4"
id_of() { $wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(d=>d.name==="neuillechess")?.uuid??""))'; }
id=$(id_of)
if [ -z "$id" ]; then $wrangler d1 create neuillechess; id=$(id_of); fi
cat > wrangler.json <<EOF
{ "name": "neuillechess-api", "main": "server-cf/worker.ts", "compatibility_date": "2026-01-01", "workers_dev": true,
  "d1_databases": [{ "binding": "DB", "database_name": "neuillechess", "database_id": "$id" }] }
EOF
$wrangler deploy
sub=$(curl -sf -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/subdomain" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).result.subdomain))')
url="https://neuillechess-api.$sub.workers.dev"
curl -sf --retry 8 --retry-all-errors --retry-delay 5 "$url/api/health"
# keep the other settings of config.json (accountApi): only apiUrl changes
[ -d dist ] && API_URL="$url" node -e 'const f="dist/config.json",fs=require("fs");let c={};try{c=JSON.parse(fs.readFileSync(f,"utf8"))}catch{};c.apiUrl=process.env.API_URL;fs.writeFileSync(f,JSON.stringify(c,null,1))'
echo "Shared database: $url"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "Base partagée en ligne : $url — à écrire dans public/config.json (apiUrl)" >> "$GITHUB_STEP_SUMMARY" || true
