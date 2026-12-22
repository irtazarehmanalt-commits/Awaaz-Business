import { Router } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { authenticate, withTenant } from '../auth/middleware.js';
import { Business, Command, Customer, Expense, CustomerLink, Invoice, Item, Message, Notification, Payment } from '../models/index.js';
import { cancelCommand, chooseCustomer, CommandError, confirmCommand, createCommand, getCommand, sniffAudio } from '../services/commands.js';
import { markRead, messageView, peerBills, peerMessages, peerOf, peerSummary, sendMessage } from '../services/chat.js';
import { getSummary } from '../services/summary.js';
import { ActionError, balanceOf, createCustomer, customerDue, debtors, expenses, sales, updateCustomer } from '../services/business.js';
import { periodStart } from '../services/time.js';
import { cleanName } from '../services/names.js';
import { normalizePhone } from '../phone.js';
import { getContext } from '../context.js';
import { statusOf } from '../pipeline/understand.js';
import { transcribe, translate } from '../pipeline/providers.js';
import { SAMPLES } from '../pipeline/samples.js';

const LANGUAGES = ['ur', 'pa', 'ps', 'sd', 'skr'];

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxAudioBytes, files: 1, fields: 4, fieldSize: 200 } }).single('audio');

function checkedAudio(req) {
  if (!req.file) return null;
  const mime = sniffAudio(req.file.buffer);
  if (!mime) throw new CommandError('invalid_audio', 415);
  return { audio: req.file.buffer, mime };
}

const view = (c) => ({
  id: String(c._id), customerId: c.customerId ? String(c.customerId) : undefined, status: c.status, language: c.language, transcript: c.transcript, reason: c.reason,
  actions: c.actions, results: c.results.map(({ events, ...r }) => r), createdAt: c.createdAt, expiresAt: c.expiresAt,
});

export const mockEnabled = () => config.ai.mode === 'mock' || process.env.ALLOW_TEXT_INJECTION === 'true';

/** The chat a request was spoken in. Looked up inside the tenant, so another shop's id is refused. */
async function chatCustomer(id) {
  if (!id) return undefined;
  if (!mongoose.isValidObjectId(id) || !(await Customer.exists({ _id: id }))) throw new CommandError('customer_not_found', 404);
  return id;
}

function customerFields(body) {
  const text = (v) => String(v ?? '').trim();
  const name = text(body?.name).slice(0, 80);
  if (!cleanName(name)) throw new CommandError('name_required');
  const phone = text(body?.phone) ? normalizePhone(text(body.phone)) : undefined;
  if (phone === null) throw new CommandError('invalid_phone');
  const email = text(body?.email).toLowerCase() || undefined;
  if (email && (email.length > 120 || !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(email))) throw new CommandError('invalid_email');
  return { name, phone, email };
}

export function ownerRoutes(bus) {
  const router = Router();
  router.use(authenticate('owner'));

  const voiceLimit = config.rateLimit
    ? rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user.tenantId, message: { error: 'rate_limited' } })
    : (req, res, next) => next();

  const chatLimit = config.rateLimit
    ? rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user.tenantId, message: { error: 'rate_limited' } })
    : (req, res, next) => next();

  // Multer runs before the tenant context is opened, so the context survives the upload.
  router.post('/commands', voiceLimit, upload, withTenant, async (req, res) => {
    const business = await Business.findById(req.user.tenantId);
    const { sampleId, followUpOf } = req.body || {};
    const file = checkedAudio(req);
    const sample = mockEnabled() && typeof sampleId === 'string' ? sampleId : undefined;
    if (!file && !sample) throw new CommandError('no_audio');
    if (followUpOf && !mongoose.isValidObjectId(followUpOf)) throw new CommandError('invalid_id');
    const customerId = await chatCustomer(req.body?.customerId);
    const command = await createCommand(bus, { language: business.language, ...file, sampleId: sample, followUpOf, customerId });
    res.status(202).json(view(command));
  });

  router.post('/business/speech', voiceLimit, upload, withTenant, async (req, res) => {
    const business = await Business.findById(req.user.tenantId);
    const file = checkedAudio(req);
    if (!file) throw new CommandError('no_audio');
    const language = LANGUAGES.includes(req.body?.language) ? req.body.language : business.language;
    try {
      const heard = await transcribe({ buffer: file.audio, filename: `name.${file.mime.split('/')[1]}`, language });
      if (heard.unclear) return res.json({ text: '' });
      res.json({ text: heard.text.replace(/[.۔]+$/, '').slice(0, 80) });
    } catch {
      throw new CommandError('voice_unavailable', 503);
    }
  });

  router.use(withTenant);

  if (mockEnabled()) {
    router.post('/commands/text', voiceLimit, async (req, res) => {
      const text = String(req.body?.text || '').trim().slice(0, 500);
      if (!text) throw new CommandError('no_text');
      const business = await Business.findById(req.user.tenantId);
      const customerId = await chatCustomer(req.body.customerId);
      res.status(202).json(view(await createCommand(bus, { language: business.language, text, followUpOf: req.body.followUpOf || undefined, customerId })));
    });
    router.get('/samples', (req, res) => res.json(SAMPLES.map(({ id, language, transcript }) => ({ id, language, transcript }))));
  }

  const idParam = (req) => {
    if (!mongoose.isValidObjectId(req.params.id)) throw new CommandError('not_found', 404);
    return req.params.id;
  };

  router.get('/commands', async (req, res) => res.json((await Command.find({}).sort({ createdAt: -1 }).limit(30)).map(view)));
  router.get('/commands/:id', async (req, res) => res.json(view(await getCommand(idParam(req)))));
  router.post('/commands/:id/confirm', async (req, res) => res.status(202).json(view(await confirmCommand(bus, idParam(req)))));
  router.post('/commands/:id/cancel', async (req, res) => res.json(view(await cancelCommand(idParam(req)))));
  router.post('/commands/:id/choose', async (req, res) => {
    const { actionIndex, customerId, create } = req.body || {};
    if (!Number.isInteger(actionIndex) || !(create === true || mongoose.isValidObjectId(customerId))) throw new CommandError('invalid_choice');
    res.json(view(await chooseCustomer(idParam(req), { actionIndex, customerId, create }, statusOf)));
  });

  router.get('/business', async (req, res) => {
    const b = await Business.findById(req.user.tenantId);
    res.json({ name: b.name, ownerName: b.ownerName, type: b.type, color: b.color, city: b.city, language: b.language, onboarded: b.onboarded, phone: b.ownerPhone });
  });
  router.put('/business', async (req, res) => {
    const changes = {};
    for (const key of ['name', 'ownerName', 'type', 'color', 'city', 'language']) {
      if (req.body?.[key] !== undefined) changes[key] = String(req.body[key]).trim();
    }
    if (changes.name === '') throw new CommandError('name_required');
    if (changes.color && !/^#[0-9a-f]{6}$/i.test(changes.color)) throw new CommandError('invalid_color');
    const b = await Business.findById(req.user.tenantId);
    Object.assign(b, changes);
    b.onboarded = Boolean(b.name);
    await b.validate().catch(() => { throw new CommandError('invalid_profile'); });
    await b.save();
    res.json({ ok: true, onboarded: b.onboarded });
  });

  router.get('/summary', async (req, res) => {
    const summary = await getSummary();
    res.set('X-Cache', summary.cache).set('X-Cache-Ms', String(summary.ms)).json(summary);
  });

  // One screen of numbers for this business: never more than a handful of grouped queries.
  router.get('/dashboard', async (req, res) => {
    const since = periodStart('week'); // the last 7 days, today included
    const [today, week, month, spent, due, customers, waiting, low, unread, daily, paidDaily, top] = await Promise.all([
      sales('today'), sales('week'), sales('month'), expenses('month'), debtors(5),
      Customer.countDocuments({}), Invoice.countDocuments({ acceptance: 'pending', status: { $ne: 'cancelled' } }),
      Item.countDocuments({ stock: { $lte: 5 } }), Message.countDocuments({ from: 'customer', readAt: null }),
      Invoice.aggregate([
        { $match: { date: { $gte: since }, status: { $ne: 'cancelled' } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: '+05:00' } }, total: { $sum: { $subtract: ['$total', '$discount'] } }, count: { $sum: 1 } } },
      ]),
      Payment.aggregate([
        { $match: { date: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: '+05:00' } }, total: { $sum: '$amount' } } },
      ]),
      Invoice.aggregate([
        { $match: { date: { $gte: periodStart('month') }, status: { $ne: 'cancelled' } } },
        { $group: { _id: '$customerId', total: { $sum: { $subtract: ['$total', '$discount'] } } } },
        { $sort: { total: -1 } }, { $limit: 5 },
        { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'c' } },
      ]),
    ]);
    const sold = new Map(daily.map((d) => [d._id, d]));
    const got = new Map(paidDaily.map((d) => [d._id, d.total]));
    const days = Array.from({ length: 7 }, (_, n) => {
      const day = new Date(since.getTime() + 5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);
      return { day, sales: sold.get(day)?.total || 0, bills: sold.get(day)?.count || 0, received: got.get(day) || 0 };
    });
    res.json({
      today: today.total, todayBills: today.count, received: today.received, week: week.total, month: month.total,
      monthReceived: month.received, expenses: spent.total, profit: month.total - spent.total,
      due: due.total, debtors: due.list, customers, waiting, lowStock: low, unread, days,
      top: top.map((r) => ({ id: String(r._id), name: r.c[0]?.name || '', total: r.total })),
    });
  });

  router.get('/invoices', async (req, res) => {
    // populate() fetches all customers in one query: no N+1.
    const invoices = await Invoice.find({}).sort({ date: -1 }).limit(100).populate('customerId', 'name');
    res.json(invoices.map((i) => ({
      id: String(i._id), number: i.number, customer: i.customerId?.name, items: i.items,
      total: i.total, discount: i.discount, paid: i.paid, balance: balanceOf(i), status: i.status, acceptance: i.acceptance, date: i.date,
    })));
  });
  const contact = (c) => ({ id: String(c._id), name: c.name, phone: c.phone || '', email: c.email || '' });

  // Saves through the service and tells live screens. The customer is saved even if the event bus is down.
  async function saveCustomer(req, res, save) {
    const customer = await save(customerFields(req.body)).catch((err) => {
      if (err instanceof ActionError) throw new CommandError(err.code, err.code === 'customer_not_found' ? 404 : 409);
      throw err;
    });
    await bus.publish('customer.created', {
      tenantId: req.user.tenantId, requestId: getContext().requestId,
      data: { customerId: String(customer._id), customerName: customer.name },
    }).catch(() => {});
    res.json(contact(customer));
  }
  router.post('/customers', (req, res) => saveCustomer(req, res, createCustomer));
  router.put('/customers/:id', (req, res) => saveCustomer(req, res, (fields) => updateCustomer(idParam(req), fields)));

  router.get('/customers', async (req, res) => {
    const customers = await Customer.find({}).sort({ name: 1 }).limit(200);
    const open = await Invoice.find({ status: { $in: ['unpaid', 'partly_paid'] } });
    const due = new Map();
    for (const i of open) due.set(String(i.customerId), (due.get(String(i.customerId)) || 0) + balanceOf(i));
    // Latest activity per customer, so the list is ordered like a chat list.
    const last = new Map();
    for (const Model of [Invoice, Payment, Command, Message]) {
      for (const r of await Model.aggregate([{ $group: { _id: '$customerId', at: { $max: '$createdAt' } } }])) {
        const id = String(r._id);
        if (!last.has(id) || last.get(id) < r.at) last.set(id, r.at);
      }
    }
    const chats = await Message.aggregate([
      { $sort: { createdAt: 1 } },
      { $group: { _id: '$customerId', preview: { $last: '$text' }, previewAt: { $last: '$createdAt' }, unread: { $sum: { $cond: [{ $and: [{ $eq: ['$from', 'customer'] }, { $not: ['$readAt'] }] }, 1, 0] } } } },
    ]);
    const talk = new Map(chats.map((r) => [String(r._id), r]));
    const rows = customers.map((c) => ({
      ...contact(c), due: due.get(String(c._id)) || 0, lastAt: last.get(String(c._id)) || c.createdAt,
      preview: talk.get(String(c._id))?.preview || '', previewAt: talk.get(String(c._id))?.previewAt, unread: talk.get(String(c._id))?.unread || 0,
    }));
    // A contact that is also a shop: its half of the conversation counts too.
    const shopPhones = new Set((await Business.find({ ownerPhone: { $in: customers.map((c) => c.phone).filter(Boolean) } })).map((b) => b.ownerPhone));
    for (const row of rows.filter((r) => shopPhones.has(r.phone))) {
      const peer = await peerOf(req.user.tenantId, row);
      if (!peer) continue;
      const { unread, last: latest } = await peerSummary(peer);
      row.unread += unread;
      if (latest && (!row.previewAt || latest.createdAt > row.previewAt)) {
        row.preview = latest.text;
        if (latest.createdAt > row.lastAt) row.lastAt = latest.createdAt;
      }
    }
    res.json(rows.map(({ previewAt, ...r }) => r).sort((a, b) => b.lastAt - a.lastAt));
  });

  router.get('/customers/:id/chat', async (req, res) => {
    const customerId = idParam(req);
    const customer = await Customer.findOne({ _id: customerId });
    if (!customer) throw new CommandError('customer_not_found', 404);
    const link = customer.phone && (await CustomerLink.findOne({ phone: customer.phone, tenantId: req.user.tenantId }));
    const peer = await peerOf(req.user.tenantId, customer);
    const [commands, invoices, payments, notes, messages] = await Promise.all([
      Command.find({ customerId }).sort({ createdAt: -1 }).limit(30),
      Invoice.find({ customerId }).sort({ date: -1 }).limit(50),
      Payment.find({ customerId }).sort({ date: -1 }).limit(50),
      Notification.find({ customerId, kind: { $in: ['message', 'reminder'] } }).sort({ createdAt: -1 }).limit(30),
      Message.find({ customerId }).sort({ createdAt: -1 }).limit(200),
    ]);
    res.json({
      customer: { ...contact(customer), due: await customerDue(customerId), joined: Boolean(link?.joinedAt) },
      messages: [...messages.map(messageView), ...(peer ? await peerMessages(peer) : [])],
      commands: commands.map(view),
      invoices: invoices.map((i) => ({
        id: String(i._id), number: i.number, items: i.items, total: i.total, discount: i.discount,
        balance: balanceOf(i), status: i.status, acceptance: i.acceptance, date: i.date,
      })),
      incoming: peer ? await peerBills(peer) : null,
      payments: payments.map((p) => ({ id: String(p._id), amount: p.amount, date: p.date })),
      notes: notes.map((n) => ({ id: String(n._id), kind: n.kind, data: n.data, date: n.createdAt })),
    });
  });
  async function existing(req) {
    const customer = await Customer.findOne({ _id: idParam(req) });
    if (!customer) throw new CommandError('customer_not_found', 404);
    return customer;
  }
  router.post('/customers/:id/messages', chatLimit, async (req, res) => {
    const customer = await existing(req);
    if (!customer.phone) throw new CommandError('no_phone', 409); // without a number they can never log in to read it
    const message = await sendMessage(bus, { tenantId: req.user.tenantId, customerId: customer._id, from: 'owner', text: req.body?.text });
    if (!message) throw new CommandError('no_text');
    res.status(201).json(message);
  });
  router.post('/customers/:id/read', async (req, res) => {
    const customer = await existing(req);
    await markRead(bus, { tenantId: req.user.tenantId, customerId: customer._id, reader: 'owner', peer: await peerOf(req.user.tenantId, customer) });
    res.json({ ok: true });
  });

  router.get('/customers/:id/due', async (req, res) => res.json({ due: await customerDue(idParam(req)) }));
  router.get('/items', async (req, res) => res.json((await Item.find({}).sort({ name: 1 }).limit(200)).map((i) => ({ name: i.name, stock: i.stock, unitPrice: i.unitPrice }))));
  router.get('/payments', async (req, res) => {
    const payments = await Payment.find({}).sort({ date: -1 }).limit(100).populate('customerId', 'name');
    res.json(payments.map((p) => ({ amount: p.amount, date: p.date, customer: p.customerId?.name })));
  });
  router.get('/expenses', async (req, res) => res.json((await Expense.find({}).sort({ date: -1 }).limit(100)).map((e) => ({ amount: e.amount, category: e.category, date: e.date }))));

  // Turn a single tapped translation into text (used by "listen" helpers).
  router.post('/translate', voiceLimit, async (req, res) => {
    const text = String(req.body?.text || '').slice(0, 300);
    const business = await Business.findById(req.user.tenantId);
    res.json({ text: await translate({ text, language: business.language }) });
  });

  return router;
}
