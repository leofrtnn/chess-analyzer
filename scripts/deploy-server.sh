#!/usr/bin/env bash
# Creates the D1 database if needed, deploys the Worker and points the built site at it.
set -euo pipefail
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then echo "No Cloudflare secrets: analyses stay on each device."; exit 0; fi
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
API_URL="$url" node -e 'const f="dist/config.json",fs=require("fs");let c={};try{c=JSON.parse(fs.readFileSync(f,"utf8"))}catch{};c.apiUrl=process.env.API_URL;fs.writeFileSync(f,JSON.stringify(c,null,1))'
echo "Shared database: $url"
