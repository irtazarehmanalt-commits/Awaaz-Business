// Tenant isolation checks: two real businesses, one attacker. Run with: npm run test:isolation
Object.assign(process.env, { NODE_ENV: 'test', AI_MODE: 'mock', BUS: 'memory', RATE_LIMIT: 'off', REDIS_URL: '' });
const { boot, ownerWithBusiness, run, say, login } = await import('../tests/helpers.js');
const { Customer, Invoice } = await import('../src/models/index.js');

const ctx = await boot();
let failed = 0;
const check = (name, pass) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); if (!pass) failed++; };
const refused = (p) => p.then(() => false, (e) => /tenant/i.test(e.message));

const a = await ownerWithBusiness(ctx.api, '03001000001', 'Shop A');
const b = await ownerWithBusiness(ctx.api, '03001000002', 'Shop B');
const idOf = (s) => JSON.parse(Buffer.from(s.accessToken.split('.')[1], 'base64url')).tenantId;
await run(ctx, b, 'Add a new customer, Secret, phone number 0300-9999999');
await run(ctx, b, 'Send a bill of 5000 to Secret');
const bCommand = await say(ctx, b, 'Send a bill of 10 to Secret');
const get = (s, url) => ctx.api.get(url).set(s.auth);

check('1. A cannot list B\'s invoices', (await get(a, '/api/invoices')).body.length === 0);
check('2. A cannot list B\'s customers', (await get(a, '/api/customers')).body.length === 0);
check('3. A cannot read B\'s command by id', (await get(a, `/api/commands/${bCommand.id}`)).status === 404);
check('4. A cannot confirm B\'s pending command', (await ctx.api.post(`/api/commands/${bCommand.id}/confirm`).set(a.auth)).status === 404);
check('5. A query without tenant context is refused', await refused(Invoice.find({}).then((x) => x)));
check('6. A write without tenant context is refused', await refused(Customer.create({ name: 'x', nameKey: 'x' })));
check('7. A tenant id sent by the client is ignored', (await get(a, `/api/invoices?tenantId=${idOf(b)}`).set('X-Tenant-Id', idOf(b))).body.length === 0);
check('8. A\'s dashboard shows none of B\'s money', (await get(a, '/api/summary')).body.sales === 0);
await run(ctx, a, 'Add a new customer, Mine, phone number 0300-9999999');
check('9. The same phone number is allowed once per tenant', (await get(a, '/api/customers')).body.length === 1);
const customer = await login(ctx.api, '03009999999', 'customer');
const feed = (await get(customer, '/api/my/feed')).body;
check('10. The customer sees each business separately', feed.length === 2 && feed.find((f) => f.business.name === 'Shop A').invoices.length === 0);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll tenant isolation checks passed');
await ctx.close();
process.exit(failed ? 1 : 0);
