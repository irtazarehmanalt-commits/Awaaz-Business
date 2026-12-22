import fs from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { boot, login, otps, ownerWithBusiness, run, say } from './helpers.js';
import { Command, Invoice, ProcessedEvent, AuditLog } from '../src/models/index.js';
import { runWithContext } from '../src/context.js';
import { config } from '../src/config.js';

let ctx, owner, tenantId;
beforeAll(async () => {
  ctx = await boot();
  owner = await ownerWithBusiness(ctx.api, '03001111111');
  tenantId = JSON.parse(Buffer.from(owner.accessToken.split('.')[1], 'base64url')).tenantId;
});
afterAll(() => ctx.close());

const get = async (path) => (await ctx.api.get(path).set(owner.auth).expect(200)).body;
const inTenant = (fn) => runWithContext({ tenantId }, fn);

describe('authentication', () => {
  it('rejects bad numbers, wrong codes and more than five attempts', async () => {
    await ctx.api.post('/api/auth/otp/request').send({ phone: '123', role: 'owner' }).expect(400);
    await ctx.api.post('/api/auth/otp/request').send({ phone: '03002222222', role: 'owner' }).expect(200);
    const real = otps.codes.get('+923002222222');
    const wrong = real === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) await ctx.api.post('/api/auth/otp/verify').send({ phone: '03002222222', role: 'owner', code: wrong }).expect(401);
    await ctx.api.post('/api/auth/otp/verify').send({ phone: '03002222222', role: 'owner', code: real }).expect(401);
  });
  it('rate limits code requests per phone', async () => {
    const send = () => ctx.api.post('/api/auth/otp/request').send({ phone: '03003333333', role: 'owner' });
    for (let i = 0; i < 3; i++) await send().expect(200);
    await send().expect(429);
  });
  it('rotates refresh tokens and enforces roles', async () => {
    const s = await login(ctx.api, '03004444444');
    expect(s.onboarded).toBe(false);
    await ctx.api.post('/api/auth/refresh').set('Cookie', s.cookie).send({ role: 'owner' }).expect(200);
    await ctx.api.post('/api/auth/refresh').set('Cookie', s.cookie).send({ role: 'owner' }).expect(401);
    const customer = await login(ctx.api, '03005555555', 'customer');
    await ctx.api.get('/api/summary').set(customer.auth).expect(403);
    await ctx.api.get('/api/my/feed').set(owner.auth).expect(403);
    await ctx.api.get('/api/summary').expect(401);
    await ctx.api.get('/api/summary').set('Authorization', 'Bearer forged.token.value').expect(401);
  });
});

describe('every catalogue action, end to end', () => {
  it('create_customer', async () => {
    const c = await run(ctx, owner, 'Add a new customer, Ahmed, phone number 0300-7777777');
    expect(c.status).toBe('done');
    expect(await get('/api/customers')).toEqual([expect.objectContaining({ name: 'Ahmed', phone: '+923007777777' })]);
  });
  it('add_stock, set_price, remove_stock, query_stock', async () => {
    await run(ctx, owner, 'Add 50 packets of tea at Rs. 400 each');
    await run(ctx, owner, 'The price of tea is now 450');
    await run(ctx, owner, 'Remove 5 packets of tea damaged');
    expect(await get('/api/items')).toEqual([{ name: 'tea', stock: 45, unitPrice: 450 }]);
    const q = await run(ctx, owner, 'How many packets of tea do I have?');
    expect(q.results[0].data.list[0].stock).toBe(45);
  });
  it('create_invoice, record_payment, apply_discount', async () => {
    await run(ctx, owner, 'Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought');
    let [invoice] = await get('/api/invoices');
    expect(invoice).toMatchObject({ number: 1, total: 12000, status: 'unpaid', customer: 'Ahmed' });
    await run(ctx, owner, 'Mr. Ahmed has paid Rs. 2,000 today');
    [invoice] = await get('/api/invoices');
    expect(invoice).toMatchObject({ paid: 2000, status: 'partly_paid' });
    await run(ctx, owner, 'Give Mr. Ahmed Rs. 500 off his last bill');
    [invoice] = await get('/api/invoices');
    expect(invoice.balance).toBe(9500);
  });
  it('queries: sales, dues, best customer, one customer', async () => {
    const c = await run(ctx, owner, 'How much did I sell today? Who still owes me money?');
    expect(c.results[0].data).toMatchObject({ total: 11500, count: 1, received: 2000 });
    expect(c.results[1].data.list[0]).toMatchObject({ name: 'Ahmed', due: 9500 });
    const best = await run(ctx, owner, 'Who is my best customer this month?');
    expect(best.results[0].data.list[0].name).toBe('Ahmed');
    const history = await run(ctx, owner, 'Show me the bills of Ahmed');
    expect(history.results[0].data).toMatchObject({ name: 'Ahmed', due: 9500 });
  });
  it('record_expense, query_expenses, query_profit', async () => {
    await run(ctx, owner, 'I paid 3000 for electricity');
    expect((await run(ctx, owner, 'How much did I spend this month?')).results[0].data.total).toBe(3000);
    expect((await run(ctx, owner, 'What is my profit this month?')).results[0].data.total).toBe(8500);
  });
  it('send_reminder, remind_all, send_message reach the customer in real time', async () => {
    const customer = await login(ctx.api, '03007777777', 'customer');
    const socket = connect(`http://127.0.0.1:${ctx.app.port}`, { auth: { token: customer.accessToken }, transports: ['websocket'] });
    await new Promise((resolve, reject) => socket.on('connect', resolve).on('connect_error', reject));
    await new Promise((r) => setTimeout(r, 300));
    const pushed = new Promise((resolve) => socket.once('notification', resolve));
    await run(ctx, owner, 'Remind Mr. Ahmed about his pending payment');
    expect(await pushed).toEqual({ kind: 'reminder' });
    await run(ctx, owner, 'Remind everyone');
    await run(ctx, owner, 'Tell Ahmed that the parts have arrived');
    const [feed] = (await ctx.api.get('/api/my/feed').set(customer.auth).expect(200)).body;
    expect(feed.business.name).toBe('Riaz Store');
    expect(feed.due).toBe(9500);
    expect(feed.notifications.map((n) => n.kind)).toEqual(expect.arrayContaining(['invoice', 'payment', 'discount', 'reminder', 'message']));
    socket.close();
  });
  it('cancel_invoice', async () => {
    await run(ctx, owner, 'Send a bill of 700 to Ahmed');
    await run(ctx, owner, 'Cancel the last bill of Ahmed');
    expect((await get('/api/invoices'))[0]).toMatchObject({ total: 700, status: 'cancelled' });
  });
});

describe('confirmation and safety', () => {
  it('runs nothing before Confirm, and confirms only once', async () => {
    const before = (await get('/api/invoices')).length;
    const c = await say(ctx, owner, 'Send a bill of 100 to Ahmed');
    expect(c.status).toBe('ready');
    expect(await get('/api/invoices')).toHaveLength(before);
    const results = await Promise.all([1, 2, 3].map(() => ctx.api.post(`/api/commands/${c.id}/confirm`).set(owner.auth)));
    expect(results.map((r) => r.status).sort()).toEqual([202, 409, 409]);
    await ctx.bus.idle();
    expect(await get('/api/invoices')).toHaveLength(before + 1);
  });
  it('cancel and expiry stop a pending action', async () => {
    const a = await say(ctx, owner, 'Send a bill of 101 to Ahmed');
    await ctx.api.post(`/api/commands/${a.id}/cancel`).set(owner.auth).expect(200);
    await ctx.api.post(`/api/commands/${a.id}/confirm`).set(owner.auth).expect(409);
    const b = await say(ctx, owner, 'Send a bill of 102 to Ahmed');
    await inTenant(() => Command.updateOne({ _id: b.id }, { expiresAt: new Date(Date.now() - 1000) }));
    const res = await ctx.api.post(`/api/commands/${b.id}/confirm`).set(owner.auth).expect(409);
    expect(res.body.error).toBe('expired');
  });
  it('asks for a missing amount and accepts it from the next sentence', async () => {
    const c = await say(ctx, owner, 'Send a bill to Ahmed for the fan');
    expect(c.status).toBe('needs_info');
    expect(c.actions[0].missing).toContain('amount');
    await ctx.api.post(`/api/commands/${c.id}/confirm`).set(owner.auth).expect(409);
    const next = await say(ctx, owner, '3000 rupees', { followUpOf: c.id });
    expect(next.status).toBe('ready');
    expect(next.actions[0].params.items[0]).toMatchObject({ name: 'fan', unitPrice: 3000 });
  });
  it('asks which customer when two share a name, and offers to add unknown ones', async () => {
    await run(ctx, owner, 'Add a new customer, Ahmed Khan');
    const c = await say(ctx, owner, 'Ahmed paid 100');
    expect(c.status).toBe('needs_choice');
    expect(c.actions[0].options).toHaveLength(2);
    const chosen = await ctx.api.post(`/api/commands/${c.id}/choose`).set(owner.auth).send({ actionIndex: 0, customerId: c.actions[0].options[0].id }).expect(200);
    expect(chosen.body.status).toBe('ready');
    const u = await say(ctx, owner, 'Send a bill of 900 to Zubair');
    expect(u.status).toBe('needs_choice');
    const added = await ctx.api.post(`/api/commands/${u.id}/choose`).set(owner.auth).send({ actionIndex: 0, create: true }).expect(200);
    expect(added.body.actions.map((a) => a.intent)).toEqual(['create_customer', 'create_invoice']);
    await ctx.api.post(`/api/commands/${u.id}/confirm`).set(owner.auth).expect(202);
    await ctx.bus.idle();
    expect((await get('/api/invoices'))[0].customer).toBe('Zubair');
  });
  it('lets the owner swap a misheard customer for any saved contact', async () => {
    await run(ctx, owner, 'Add a new customer, Hassan');
    const hassan = (await get('/api/customers')).find((c) => c.name === 'Hassan');
    const c = await say(ctx, owner, 'Send a bill of 300 to Hasan Sweets');
    expect(c.status).toBe('needs_choice');
    // "Add new" first, then the owner sees the mistake and picks the saved contact instead.
    const added = await ctx.api.post(`/api/commands/${c.id}/choose`).set(owner.auth).send({ actionIndex: 0, create: true }).expect(200);
    expect(added.body.actions.map((a) => a.intent)).toEqual(['create_customer', 'create_invoice']);
    const fixed = await ctx.api.post(`/api/commands/${c.id}/choose`).set(owner.auth).send({ actionIndex: 1, customerId: hassan.id }).expect(200);
    expect(fixed.body.status).toBe('ready');
    expect(fixed.body.actions.map((a) => a.intent)).toEqual(['create_invoice']);
    expect(fixed.body.actions[0].customer).toMatchObject({ id: hassan.id, name: 'Hassan' });
    // A command that was already ready can still be pointed at someone else.
    const other = (await get('/api/customers')).find((x) => x.name === 'Zubair');
    const again = await ctx.api.post(`/api/commands/${c.id}/choose`).set(owner.auth).send({ actionIndex: 0, customerId: other.id }).expect(200);
    expect(again.body.actions[0].customer.name).toBe('Zubair');
    await ctx.api.post(`/api/commands/${c.id}/confirm`).set(owner.auth).expect(202);
    await ctx.bus.idle();
    expect((await get('/api/invoices'))[0]).toMatchObject({ customer: 'Zubair', total: 300 });
    // Actions without a customer cannot be given one.
    const stock = await say(ctx, owner, 'Add 5 packets of tea');
    await ctx.api.post(`/api/commands/${stock.id}/choose`).set(owner.auth).send({ actionIndex: 0, customerId: hassan.id }).expect(409);
  });
  it('answers honestly when it cannot do something', async () => {
    const c = await say(ctx, owner, 'Book me a flight to Karachi');
    expect(c.status).toBe('unsupported');
    await ctx.api.post(`/api/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });
  it('processes mock audio, rejects fake and oversized uploads', async () => {
    const res = await ctx.api.post('/api/commands').set(owner.auth).field('sampleId', 'ur-stock').expect(202);
    await ctx.bus.idle();
    const c = await get(`/api/commands/${res.body.id}`);
    expect(c.status).toBe('ready');
    expect(c.transcript).toMatch(/چائے/);
    await ctx.api.post('/api/commands').set(owner.auth).attach('audio', Buffer.from('<html>not audio</html>'), 'x.webm').expect(415);
    await ctx.api.post('/api/commands').set(owner.auth).attach('audio', Buffer.alloc(3 * 1024 * 1024), 'big.webm').expect(413);
  });
  it('deletes raw audio after processing', async () => {
    const webm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(64)]);
    await ctx.api.post('/api/commands').set(owner.auth).attach('audio', webm, 'a.webm').expect(202);
    await ctx.bus.idle();
    expect(await fs.readdir(config.uploadDir).catch(() => [])).toHaveLength(0);
  });
});

describe('events and resilience', () => {
  it('ignores a repeated event (idempotent consumers)', async () => {
    const c = await run(ctx, owner, 'Send a bill of 250 to Zubair');
    const count = await inTenant(() => Invoice.countDocuments({}));
    const event = { eventId: `confirm:${c.id}`, type: 'command.confirmed', tenantId, data: { commandId: c.id } };
    ctx.bus.dispatch('command.confirmed', event);
    ctx.bus.dispatch('command.confirmed', { ...event, eventId: 'different-id' });
    await ctx.bus.idle();
    expect(await inTenant(() => Invoice.countDocuments({}))).toBe(count);
    expect(await ProcessedEvent.countDocuments({ group: 'executor', eventId: event.eventId })).toBe(1);
  });
  it('sends a poisoned message to the dead-letter topic after retries', async () => {
    ctx.bus.dispatch('command.confirmed', { eventId: 'poison', type: 'command.confirmed', tenantId, data: { commandId: 'not-an-id' } });
    await ctx.bus.idle();
    expect(ctx.bus.dead.at(-1)).toMatchObject({ group: 'executor', original: { eventId: 'poison' } });
  });
  it('audits events without personal data', async () => {
    const logs = await inTenant(() => AuditLog.find({ type: 'invoice.created' }));
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0].data.customerName).toBeUndefined();
  });
  it('keeps everything except voice working while Kafka is down', async () => {
    const pending = await say(ctx, owner, 'Send a bill of 260 to Zubair');
    ctx.bus.down = true;
    const res = await ctx.api.post('/api/commands/text').set(owner.auth).send({ text: 'Send a bill of 1 to Zubair' }).expect(503);
    expect(res.body.error).toBe('voice_unavailable');
    await ctx.api.post(`/api/commands/${pending.id}/confirm`).set(owner.auth).expect(503);
    expect((await get(`/api/commands/${pending.id}`)).status).toBe('ready');
    await get('/api/invoices');
    await get('/api/summary');
    ctx.bus.down = false;
    await ctx.api.post(`/api/commands/${pending.id}/confirm`).set(owner.auth).expect(202);
    await ctx.bus.idle();
  });
});

describe('customer chats', () => {
  let shop, sara;
  const as = (method, path) => ctx.api[method](path).set(shop.auth);
  const chat = async () => (await as('get', `/api/customers/${sara.id}/chat`).expect(200)).body;
  beforeAll(async () => { shop = await ownerWithBusiness(ctx.api, '03006060606', 'Chat Shop'); });

  it('adds and edits a customer from the form, with checks', async () => {
    await as('post', '/api/customers').send({ name: ' ' }).expect(400);
    await as('post', '/api/customers').send({ name: 'Sara', phone: '12' }).expect(400);
    await as('post', '/api/customers').send({ name: 'Sara', email: 'a?b@x.com' }).expect(400);
    sara = (await as('post', '/api/customers').send({ name: 'Sara', phone: '0300-6161616' }).expect(200)).body;
    await as('post', '/api/customers').send({ name: 'Other', phone: '03006161616' }).expect(409);
    const edited = (await as('put', `/api/customers/${sara.id}`).send({ name: 'Sara Bibi', phone: '03006262626', email: 'Sara@Example.com' }).expect(200)).body;
    expect(edited).toMatchObject({ phone: '+923006262626', email: 'sara@example.com' });
    const buyer = await login(ctx.api, '03006262626', 'customer');
    expect((await ctx.api.get('/api/my/feed').set(buyer.auth).expect(200)).body).toHaveLength(1);
    await ctx.bus.idle();
  });

  it('uses the chat customer when no name, or a misheard one, is spoken', async () => {
    for (const text of ['Send a bill of 700', 'Send a bill of 800 to Zed']) {
      const c = await say(ctx, shop, text, { customerId: sara.id });
      expect(c).toMatchObject({ status: 'ready', customerId: sara.id });
      expect(c.actions[0].customer.id).toBe(sara.id);
    }
    const [latest] = (await chat()).commands;
    await as('post', `/api/commands/${latest.id}/confirm`).expect(202);
    await ctx.bus.idle();
    const after = await chat();
    expect(after.invoices).toEqual([expect.objectContaining({ total: 800, balance: 800 })]);
    expect(after.customer.due).toBe(800);
    expect((await as('get', '/api/customers').expect(200)).body[0]).toMatchObject({ id: sara.id, due: 800 });
  });

  it('carries messages both ways, with read receipts, only between those two', async () => {
    await as('post', `/api/customers/${sara.id}/messages`).send({ text: '  ' }).expect(400);
    await as('post', `/api/customers/${sara.id}/messages`).send({ text: 'Your order is ready' }).expect(201);
    const buyer = await login(ctx.api, '03006262626', 'customer');
    const mine = async () => (await ctx.api.get('/api/my/feed').set(buyer.auth).expect(200)).body[0];
    const businessId = (await mine()).business.id;
    expect((await mine()).messages).toEqual([expect.objectContaining({ from: 'owner', text: 'Your order is ready' })]);
    expect((await chat()).customer.joined).toBe(true);
    await ctx.api.post('/api/my/read').set(buyer.auth).send({ businessId }).expect(200);
    await ctx.api.post('/api/my/messages').set(buyer.auth).send({ businessId, text: 'Coming' }).expect(201);
    expect((await as('get', '/api/customers').expect(200)).body[0]).toMatchObject({ preview: 'Coming', unread: 1 });
    await as('post', `/api/customers/${sara.id}/read`).expect(200);
    expect((await chat()).messages.every((m) => m.readAt)).toBe(true);

    const stranger = await login(ctx.api, '03007070707', 'customer');
    await ctx.api.post('/api/my/messages').set(stranger.auth).send({ businessId, text: 'hi' }).expect(404);
    await ctx.api.post(`/api/customers/${sara.id}/messages`).set(owner.auth).send({ text: 'x' }).expect(404);
    await ctx.bus.idle();
  });

  it('lets a shop owner chat as a contact of other shops, under their own number', async () => {
    const other = await ownerWithBusiness(ctx.api, '03008080808', 'Jat Store');
    const jat = (await as('post', '/api/customers').send({ name: 'Jat', phone: '03008080808' }).expect(200)).body;
    await as('post', `/api/customers/${jat.id}/messages`).send({ text: 'Salam from Chat Shop' }).expect(201);
    expect((await as('get', `/api/customers/${jat.id}/chat`).expect(200)).body.customer.joined).toBe(true); // they logged in
    const inbox = (await ctx.api.get('/api/inbox/feed').set(other.auth).expect(200)).body;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ business: { name: 'Chat Shop' }, messages: [expect.objectContaining({ text: 'Salam from Chat Shop' })] });
    await ctx.api.post('/api/inbox/messages').set(other.auth).send({ businessId: inbox[0].business.id, text: 'Salam back' }).expect(201);
    expect((await as('get', `/api/customers/${jat.id}/chat`).expect(200)).body.messages[0]).toMatchObject({ from: 'customer', text: 'Salam back' });
    await ctx.api.get('/api/inbox/feed').expect(401);
    await ctx.api.get('/api/inbox/feed').set((await login(ctx.api, '03008080808', 'customer')).auth).expect(403);
    await ctx.bus.idle();
  });

  it('joins two shops that added each other into one conversation', async () => {
    const a = await ownerWithBusiness(ctx.api, '03009090909', 'Shop A');
    const b = await ownerWithBusiness(ctx.api, '03009191919', 'Shop B');
    const toB = (await ctx.api.post('/api/customers').set(a.auth).send({ name: 'B', phone: '03009191919' }).expect(200)).body;
    const toA = (await ctx.api.post('/api/customers').set(b.auth).send({ name: 'A', phone: '03009090909' }).expect(200)).body;
    const say = (s, id, text) => ctx.api.post(`/api/customers/${id}/messages`).set(s.auth).send({ text }).expect(201);
    const thread = async (s, id) => (await ctx.api.get(`/api/customers/${id}/chat`).set(s.auth).expect(200)).body.messages;
    const texts = (list) => list.map((m) => `${m.from}:${m.text}`).sort();

    await say(a, toB.id, 'hi from A');
    await say(b, toA.id, 'hello from B');
    expect(texts(await thread(a, toB.id))).toEqual(['customer:hello from B', 'owner:hi from A']);
    expect(texts(await thread(b, toA.id))).toEqual(['customer:hi from A', 'owner:hello from B']);
    const list = async (s) => (await ctx.api.get('/api/customers').set(s.auth).expect(200)).body[0];
    expect(await list(a)).toMatchObject({ unread: 1 });

    await ctx.api.post(`/api/customers/${toB.id}/read`).set(a.auth).expect(200); // A opens the chat
    expect(await list(a)).toMatchObject({ unread: 0 });
    const seen = async (s, id, text) => (await thread(s, id)).find((m) => m.text === text).readAt;
    expect(await seen(b, toA.id, 'hello from B')).toBeTruthy(); // A read it, so B sees the tick
    expect(await seen(a, toB.id, 'hi from A')).toBeFalsy(); // B has not opened the chat yet
    await ctx.api.post(`/api/customers/${toA.id}/read`).set(b.auth).expect(200);
    expect(await seen(a, toB.id, 'hi from A')).toBeTruthy();
    const feed = (await ctx.api.get('/api/inbox/feed').set(a.auth).expect(200)).body;
    expect(feed[0].inContacts).toBe(true);
    await ctx.bus.idle();
  });

  it('sends a bill shop to shop: it arrives in their chat, they answer it, both Bills lists show it', async () => {
    const a = await ownerWithBusiness(ctx.api, '03009292929', 'Asad Traders');
    const b = await ownerWithBusiness(ctx.api, '03009393939', 'Bilal Store');
    const toB = (await ctx.api.post('/api/customers').set(a.auth).send({ name: 'Bilal', phone: '03009393939' }).expect(200)).body;
    const toA = (await ctx.api.post('/api/customers').set(b.auth).send({ name: 'Asad', phone: '03009292929' }).expect(200)).body;
    const done = await run(ctx, a, 'Send a bill of 1000 to Bilal');
    expect(done.status).toBe('done');

    const mine = (await ctx.api.get(`/api/customers/${toB.id}/chat`).set(a.auth).expect(200)).body;
    expect(mine.invoices[0]).toMatchObject({ total: 1000, acceptance: 'pending' });
    const theirs = (await ctx.api.get(`/api/customers/${toA.id}/chat`).set(b.auth).expect(200)).body;
    expect(theirs.invoices).toHaveLength(0); // not their own sale
    expect(theirs.incoming.invoices[0]).toMatchObject({ total: 1000, acceptance: 'pending' });
    const { businessId, invoices: [bill] } = theirs.incoming;

    await ctx.api.post(`/api/inbox/invoices/${bill.id}/accept`).set(a.auth).send({ businessId }).expect(404); // not theirs to answer
    await ctx.api.post(`/api/inbox/invoices/${bill.id}/accept`).set(b.auth).send({ businessId }).expect(200);
    await ctx.api.post(`/api/inbox/invoices/${bill.id}/reject`).set(b.auth).send({ businessId }).expect(409); // answered once
    expect((await ctx.api.get('/api/invoices').set(a.auth).expect(200)).body[0]).toMatchObject({ customer: 'Bilal', acceptance: 'accepted' });
    const received = (await ctx.api.get('/api/inbox/feed').set(b.auth).expect(200)).body[0];
    expect(received.business.name).toBe('Asad Traders');
    expect(received.invoices[0]).toMatchObject({ total: 1000, acceptance: 'accepted' });
    await ctx.bus.idle();
  });

  it('gives each owner a dashboard of their own numbers', async () => {
    const d = (await as('get', '/api/dashboard').expect(200)).body;
    expect(d.days).toHaveLength(7);
    expect(d.days.at(-1).sales).toBe(800); // the bill sent in the chat above, today
    expect(d).toMatchObject({ today: 800, customers: 2, waiting: 1, top: [expect.objectContaining({ name: 'Sara', total: 800 })] });
    await ctx.api.get('/api/dashboard').set((await login(ctx.api, '03006262626', 'customer')).auth).expect(403);
  });

  it('shows the admin every shop, contact and conversation, to admins only', async () => {
    await ctx.api.post('/api/auth/otp/request').send({ phone: '03006060606', role: 'admin' }).expect(403);
    await ctx.api.get('/api/admin/overview').set(shop.auth).expect(403);
    const admin = await login(ctx.api, '03000000001', 'admin');
    const o = (await ctx.api.get('/api/admin/overview').set(admin.auth).expect(200)).body;
    const chatShop = o.tree.find((b) => b.name === 'Chat Shop');
    expect(chatShop).toMatchObject({ phone: '+923006060606', talkedTo: 2 });
    expect(chatShop.contacts).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Jat', isShop: true, shopName: 'Jat Store', joined: true })]));
    expect(JSON.stringify(o)).not.toContain('Salam from Chat Shop'); // counts only, never what was said
    expect(o.totals.businesses).toBeGreaterThan(3);
  });

  it('never opens another business\'s chat', async () => {
    await ctx.api.get(`/api/customers/${sara.id}/chat`).set(owner.auth).expect(404);
    await ctx.api.put(`/api/customers/${sara.id}`).set(owner.auth).send({ name: 'Stolen' }).expect(404);
    await ctx.api.post('/api/commands/text').set(owner.auth).send({ text: 'Send a bill of 1', customerId: sara.id }).expect(404);
  });
});

describe('stock in the owner words', () => {
  it('saves an Urdu name, merges translations of it, and renames an older English item', async () => {
    const biz = await import('../src/services/business.js');
    await inTenant(async () => {
      await biz.addStock({ itemName: 'چینی', alias: 'sugar', quantity: 20, sourceKey: 'u1' });
      await biz.addStock({ itemName: 'چینی', alias: 'Chinese', quantity: 5, sourceKey: 'u2' });
      await biz.addStock({ itemName: 'sugar', quantity: 1, sourceKey: 'u3' }); // typed in English
      await biz.addStock({ itemName: 'rice', quantity: 10, sourceKey: 'u4' }); // saved before, in English
      await biz.removeStock({ itemName: 'چاول', alias: 'rice', quantity: 2, sourceKey: 'u5' });
    });
    const items = await get('/api/items');
    const sugar = items.filter((i) => i.name === 'چینی');
    expect(sugar).toHaveLength(1);
    expect(sugar[0].stock).toBe(26);
    expect(items.find((i) => i.name === 'چاول')?.stock).toBe(8);
    expect(items.some((i) => ['sugar', 'chinese', 'rice'].includes(i.name.toLowerCase()))).toBe(false);
  });
});

