// Prints EXPLAIN evidence that the main queries use indexes. Seeds a throw-away database.
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { runWithContext } from '../src/context.js';
import { Command, Customer, Invoice, Item, Message } from '../src/models/index.js';

await mongoose.connect(config.mongoUrl.replace(/\/([^/?]+)(\?|$)/, '/awaaz_explain$2'));
await mongoose.connection.db.dropDatabase();
await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
const tenants = Array.from({ length: 20 }, () => new mongoose.Types.ObjectId());
const customerId = new mongoose.Types.ObjectId();
await Invoice.collection.insertMany(Array.from({ length: 20000 }, (_, i) => ({
  tenantId: tenants[i % 20], number: i, customerId: i % 50 ? new mongoose.Types.ObjectId() : customerId, total: 100, discount: 0, paid: 0,
  status: ['unpaid', 'paid', 'partly_paid'][i % 3], date: new Date(Date.now() - i * 60_000), sourceKey: `k${i}`, items: [],
})));

const queries = {
  'Invoice list (newest first)': () => Invoice.find({}).sort({ date: -1 }).limit(100),
  "Today's sales": () => Invoice.find({ date: { $gte: new Date(Date.now() - 86400_000) } }),
  'Open invoices of one customer': () => Invoice.find({ customerId, status: { $in: ['unpaid', 'partly_paid'] } }),
  'Customer by name': () => Customer.find({ nameKey: 'ahmed' }),
  'Command history': () => Command.find({}).sort({ createdAt: -1 }).limit(30),
  'Chat thread with one contact': () => Message.find({ customerId }).sort({ createdAt: 1 }).limit(200),
  'Stock item by Urdu name or alias': () => Item.find({ $or: [{ nameKey: 'چینی' }, { aliases: 'sugar' }] }),
};

console.log('| Query | Winning plan | Index | Keys examined | Docs examined | Returned | ms |');
console.log('|---|---|---|---|---|---|---|');
await runWithContext({ tenantId: String(tenants[0]) }, async () => {
  for (const [name, q] of Object.entries(queries)) {
    const e = await q().explain('executionStats');
    const plan = JSON.stringify(e.queryPlanner.winningPlan);
    const s = e.executionStats;
    console.log(`| ${name} | ${plan.includes('COLLSCAN') ? 'COLLSCAN' : 'IXSCAN'} | ${[...plan.matchAll(/"indexName":"([^"]+)"/g)].map((m) => m[1]).join(', ')} | ${s.totalKeysExamined} | ${s.totalDocsExamined} | ${s.nReturned} | ${s.executionTimeMillis} |`);
  }
});
await mongoose.connection.db.dropDatabase();
await mongoose.disconnect();
