import { Business, Counter, Customer, CustomerLink, Expense, Invoice, Item, Payment } from '../models/index.js';
import { requireTenant } from '../context.js';
import { cleanName, nameKey, singular } from './names.js';
import { periodStart } from './time.js';

export class ActionError extends Error {
  constructor(code, data = {}) {
    super(code);
    this.code = code;
    this.data = data;
  }
}

export const balanceOf = (i) => (i.status === 'cancelled' ? 0 : Math.max(0, i.total - i.discount - i.paid));
const statusFor = (i) => (balanceOf(i) === 0 ? 'paid' : i.paid > 0 ? 'partly_paid' : 'unpaid');
const OPEN = { status: { $in: ['unpaid', 'partly_paid'] } };

async function customerById(id) {
  const customer = await Customer.findOne({ _id: id });
  if (!customer) throw new ActionError('customer_not_found');
  return customer;
}

/** Links a phone number to this customer. A number that already has a shop account counts as joined. */
async function linkPhone(phone, customerId) {
  const joined = await Business.exists({ ownerPhone: phone });
  await CustomerLink.updateOne({ phone, tenantId: requireTenant() }, { customerId, ...(joined && { joinedAt: new Date() }) }, { upsert: true });
}

export async function createCustomer({ name, phone, email, sourceKey }) {
  if (sourceKey) {
    const again = await Customer.findOne({ sourceKey });
    if (again) return again;
  }
  if (phone && (await Customer.exists({ phone }))) throw new ActionError('phone_in_use');
  const customer = await Customer.create({ name: cleanName(name), nameKey: nameKey(name), phone, email, sourceKey });
  if (phone) await linkPhone(phone, customer._id);
  return customer;
}

export async function updateCustomer(id, { name, phone, email }) {
  const customer = await customerById(id);
  const before = customer.phone;
  if (phone && phone !== before && (await Customer.exists({ phone }))) throw new ActionError('phone_in_use');
  Object.assign(customer, { name: cleanName(name), nameKey: nameKey(name), phone: phone || undefined, email: email || undefined });
  await customer.save();
  if (before !== customer.phone) {
    const tenantId = requireTenant();
    if (before) await CustomerLink.deleteOne({ phone: before, tenantId });
    if (phone) await linkPhone(phone, customer._id);
  }
  return customer;
}

async function nextInvoiceNumber() {
  const c = await Counter.findOneAndUpdate({ key: 'invoice' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return c.seq;
}

const ARABIC = /[\u0600-\u06FF]/;
const keysOf = (...names) => [...new Set(names.filter(Boolean).map(singular).filter(Boolean))];

/** The saved item called by this name, or by its alias (another word for it), or null. */
export async function findItem(name, alias) {
  const keys = keysOf(name, alias);
  if (!keys.length) return null;
  const all = await Item.find({ $or: [{ nameKey: { $in: keys } }, { aliases: { $in: keys } }] });
  // The exact name wins over an alias match.
  return all.find((i) => i.nameKey === singular(name)) || all.find((i) => i.aliases.includes(singular(name))) || all[0] || null;
}

/**
 * The item for a stock change, made if new. A spoken Urdu name replaces an older English one
 * (which becomes an alias), so items saved before this change move to the owner's own words.
 */
async function itemFor(name, alias) {
  const found = await findItem(name, alias);
  const k = singular(name);
  if (!found) {
    await Item.updateOne({ nameKey: k }, { $setOnInsert: { name: cleanName(name) || k }, $addToSet: { aliases: { $each: keysOf(alias).filter((a) => a !== k) } } }, { upsert: true });
    return k;
  }
  const extra = keysOf(name, alias).filter((a) => a !== found.nameKey);
  if (ARABIC.test(name) && !ARABIC.test(found.name) && !(await Item.exists({ nameKey: k }))) {
    await Item.updateOne({ _id: found._id }, { $set: { name: cleanName(name), nameKey: k }, $addToSet: { aliases: { $each: [found.nameKey, ...extra].filter((a) => a !== k) } } });
    return k;
  }
  if (extra.length) await Item.updateOne({ _id: found._id }, { $addToSet: { aliases: { $each: extra } } });
  return found.nameKey;
}

/** Stock changes are idempotent: the same key is applied once. */
async function moveStock(name, delta, key, extra = {}, alias) {
  const k = await itemFor(name, alias);
  await Item.updateOne({ nameKey: k, appliedKeys: { $ne: key } }, { $inc: { stock: delta }, $set: extra, $push: { appliedKeys: key } });
  return Item.findOne({ nameKey: k });
}

export async function createInvoice({ customerId, items, sourceKey }) {
  const customer = await customerById(customerId);
  let invoice = await Invoice.findOne({ sourceKey });
  if (!invoice) {
    const total = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
    invoice = await Invoice.create({ number: await nextInvoiceNumber(), customerId, items, total, sourceKey, acceptance: customer.phone ? 'pending' : undefined });
  }
  for (const [n, line] of invoice.items.entries()) {
    const item = await findItem(line.name);
    if (item) await moveStock(item.name, -line.quantity, `${sourceKey}:${n}`);
  }
  return { invoice, customer };
}

export async function recordPayment({ customerId, amount, sourceKey }) {
  const customer = await customerById(customerId);
  await Payment.updateOne({ sourceKey }, { $setOnInsert: { customerId, amount, date: new Date() } }, { upsert: true });
  // Oldest open invoice first. Allocations carry the key, so a retry never pays twice.
  const done = await Invoice.find({ 'allocations.key': sourceKey });
  let left = amount - done.flatMap((i) => i.allocations).filter((a) => a.key === sourceKey).reduce((s, a) => s + a.amount, 0);
  const open = await Invoice.find({ customerId, ...OPEN, 'allocations.key': { $ne: sourceKey } }).sort({ date: 1 });
  for (const invoice of open) {
    if (left <= 0) break;
    const part = Math.min(left, balanceOf(invoice));
    invoice.paid += part;
    invoice.allocations.push({ key: sourceKey, amount: part });
    invoice.status = statusFor(invoice);
    await invoice.save();
    left -= part;
  }
  return { customer, amount, remaining: await customerDue(customerId), advance: left };
}

export async function applyDiscount({ customerId, amount, sourceKey }) {
  const customer = await customerById(customerId);
  let invoice = await Invoice.findOne({ discountKeys: sourceKey });
  if (!invoice) {
    invoice = await Invoice.findOne({ customerId, ...OPEN }).sort({ date: -1, number: -1 });
    if (!invoice) throw new ActionError('no_open_invoice');
    if (amount > balanceOf(invoice)) throw new ActionError('discount_too_big', { balance: balanceOf(invoice) });
    invoice.discount += amount;
    invoice.discountKeys.push(sourceKey);
    invoice.status = statusFor(invoice);
    await invoice.save();
  }
  return { customer, amount, invoice };
}

export async function cancelInvoice({ customerId }) {
  const customer = await customerById(customerId);
  const invoice = await Invoice.findOne({ customerId, status: 'unpaid' }).sort({ date: -1, number: -1 });
  if (!invoice) throw new ActionError('no_unpaid_invoice');
  invoice.status = 'cancelled';
  await invoice.save();
  for (const [n, line] of invoice.items.entries()) {
    const item = await findItem(line.name);
    if (item) await moveStock(item.name, line.quantity, `cancel:${invoice._id}:${n}`);
  }
  return { customer, invoice };
}

export async function addStock({ itemName, alias, quantity, unitPrice, sourceKey }) {
  return moveStock(itemName, quantity, sourceKey, unitPrice ? { unitPrice } : {}, alias);
}
export async function removeStock({ itemName, alias, quantity, sourceKey }) {
  const item = await findItem(itemName, alias);
  if (!item) throw new ActionError('item_not_found');
  if (!item.appliedKeys.includes(sourceKey) && item.stock < quantity) throw new ActionError('not_enough_stock', { stock: item.stock });
  return moveStock(itemName, -quantity, sourceKey, {}, alias);
}
export async function setPrice({ itemName, alias, unitPrice }) {
  const k = await itemFor(itemName, alias);
  return Item.findOneAndUpdate({ nameKey: k }, { $set: { unitPrice } }, { returnDocument: 'after' });
}

export async function addExpense({ amount, category = 'other', sourceKey }) {
  await Expense.updateOne({ sourceKey }, { $setOnInsert: { amount, category, date: new Date() } }, { upsert: true });
  return { amount, category };
}

/* ---------- Questions ---------- */
export async function customerDue(customerId) {
  const open = await Invoice.find({ customerId, ...OPEN });
  return open.reduce((s, i) => s + balanceOf(i), 0);
}

const sumStage = (expr) => [{ $group: { _id: null, total: { $sum: expr }, count: { $sum: 1 } } }];

export async function sales(period) {
  const since = periodStart(period);
  const [s] = await Invoice.aggregate([{ $match: { date: { $gte: since }, status: { $ne: 'cancelled' } } }, ...sumStage({ $subtract: ['$total', '$discount'] })]);
  const [p] = await Payment.aggregate([{ $match: { date: { $gte: since } } }, ...sumStage('$amount')]);
  return { period, total: s?.total || 0, count: s?.count || 0, received: p?.total || 0 };
}

export async function expenses(period) {
  const [e] = await Expense.aggregate([{ $match: { date: { $gte: periodStart(period) } } }, ...sumStage('$amount')]);
  return { period, total: e?.total || 0, count: e?.count || 0 };
}

export async function debtors(limit = 50) {
  const rows = await Invoice.aggregate([
    { $match: OPEN },
    { $group: { _id: '$customerId', due: { $sum: { $subtract: [{ $subtract: ['$total', '$discount'] }, '$paid'] } } } },
    { $match: { due: { $gt: 0 } } },
    { $sort: { due: -1 } },
  ]);
  const people = await Customer.find({ _id: { $in: rows.map((r) => r._id) } }); // one query, no N+1
  const names = new Map(people.map((c) => [String(c._id), c.name]));
  return {
    total: rows.reduce((s, r) => s + r.due, 0),
    count: rows.length,
    list: rows.slice(0, limit).map((r) => ({ customerId: String(r._id), name: names.get(String(r._id)), due: r.due })),
  };
}

export async function bestCustomers(period) {
  const rows = await Invoice.aggregate([
    { $match: { date: { $gte: periodStart(period) }, status: { $ne: 'cancelled' } } },
    { $group: { _id: '$customerId', total: { $sum: { $subtract: ['$total', '$discount'] } } } },
    { $sort: { total: -1 } },
    { $limit: 3 },
  ]);
  const people = await Customer.find({ _id: { $in: rows.map((r) => r._id) } });
  const names = new Map(people.map((c) => [String(c._id), c.name]));
  return { period, list: rows.map((r) => ({ name: names.get(String(r._id)), total: r.total })) };
}

export async function stockList(itemName, alias) {
  const one = itemName && (await findItem(itemName, alias));
  const items = itemName ? (one ? [one] : []) : await Item.find({}).sort({ stock: 1 }).limit(50);
  return { item: itemName || '', list: items.map((i) => ({ name: i.name, stock: i.stock, unitPrice: i.unitPrice })) };
}

export async function customerHistory(customerId) {
  const customer = await customerById(customerId);
  const invoices = await Invoice.find({ customerId }).sort({ date: -1 }).limit(10);
  const payments = await Payment.find({ customerId }).sort({ date: -1 }).limit(10);
  return {
    name: customer.name,
    due: await customerDue(customerId),
    invoices: invoices.map((i) => ({ number: i.number, total: i.total, status: i.status, date: i.date })),
    payments: payments.map((p) => ({ amount: p.amount, date: p.date })),
  };
}
