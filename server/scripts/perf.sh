#!/usr/bin/env bash
# Redis hit/miss timings and load test against a server started with E2E_MODE=true RATE_LIMIT=off.
cd "$(dirname "$0")/.."
B=${BASE_URL:-http://localhost:4000}
curl -s -X POST $B/api/auth/otp/request -H 'content-type: application/json' -d '{"phone":"03001234567","role":"owner"}' >/dev/null
CODE=$(curl -s "$B/api/auth/test-otp?phone=03001234567" | node -pe 'JSON.parse(require("fs").readFileSync(0)).code')
TOKEN=$(curl -s -X POST $B/api/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"03001234567\",\"role\":\"owner\",\"code\":\"$CODE\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')
TOKEN=$TOKEN BASE_URL=$B node -e '
const get = async () => (await fetch(process.env.BASE_URL + "/api/summary", { headers: { authorization: "Bearer " + process.env.TOKEN } })).json();
const { execSync } = require("child_process");
const times = { miss: [], hit: [] };
(async () => {
  for (let i = 0; i < 20; i++) {
    execSync("docker compose -f ../docker-compose.yml exec -T redis redis-cli flushall", { stdio: "ignore" });
    for (const r of [await get(), await get()]) times[r.cache]?.push(r.ms);
  }
  console.log("| Cache result | Samples | Median ms | Mean ms |\n|---|---|---|---|");
  for (const [k, v] of Object.entries(times)) { v.sort((a, b) => a - b); console.log(`| ${k} | ${v.length} | ${v[v.length >> 1]} | ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)} |`); }
})();'
echo
TOKEN=$TOKEN BASE_URL=$B node scripts/loadtest.js
