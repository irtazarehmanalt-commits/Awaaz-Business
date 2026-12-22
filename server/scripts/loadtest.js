// Load test of the read APIs against a running server. Usage: TOKEN=<owner access token> npm run loadtest
import autocannon from 'autocannon';

const base = process.env.BASE_URL || 'http://localhost:4000';
if (!process.env.TOKEN) throw new Error('Set TOKEN to an owner access token');
console.log('| Endpoint | Req/s (avg) | p50 ms | p97.5 ms | p99 ms | Errors | Non-2xx |');
console.log('|---|---|---|---|---|---|---|');
for (const path of ['/api/summary', '/api/dashboard', '/api/invoices', '/api/customers', '/api/commands']) {
  const r = await autocannon({ url: base + path, connections: 20, duration: 10, headers: { authorization: `Bearer ${process.env.TOKEN}` } });
  console.log(`| GET ${path} | ${r.requests.average} | ${r.latency.p50} | ${r.latency.p97_5} | ${r.latency.p99} | ${r.errors} | ${r.non2xx} |`);
}
