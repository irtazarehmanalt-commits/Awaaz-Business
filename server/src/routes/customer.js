import { Router } from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { markRead, messageView, sendMessage } from '../services/chat.js';
import { authenticate } from '../auth/middleware.js';
import { runWithContext } from '../context.js';
import { Business, Customer, CustomerLink, Invoice, Message, Notification, Payment } from '../models/index.js';
import { balanceOf } from '../services/business.js';

/**
 * A customer may belong to several businesses. Each business is read inside its own tenant
 * context and filtered to that customer, so tenant enforcement is never bypassed.
 */
export function customerRoutes(bus, { asOwner = false } = {}) {
  const router = Router();
  router.use(authenticate(asOwner ? 'owner' : 'customer'));
  // An owner reads these chats under the phone number they logged in with, never one sent by the client.
  if (asOwner) {
    router.use(async (req, res, next) => {
      const phone = (await Business.findById(req.user.tenantId))?.ownerPhone;
      if (!phone) return res.status(403).json({ error: 'no_tenant' });
      req.user = { ...req.user, phone };
      next();
    });
  }

  const chatLimit = config.rateLimit
    ? rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.user.phone, message: { error: 'rate_limited' } })
    : (req, res, next) => next();

  /** Runs `work` inside one business, only if that business has added this phone number. */
  async function inBusiness(req, res, work) {
    const { businessId } = req.body || {};
    if (!mongoose.isValidObjectId(businessId)) return res.status(400).json({ error: 'invalid_id' });
    const link = await CustomerLink.findOne({ phone: req.user.phone, tenantId: businessId });
    if (!link) return res.status(404).json({ error: 'not_found' });
    await runWithContext({ tenantId: businessId }, () => work({ tenantId: businessId, customerId: link.customerId }));
  }

  router.get('/feed', async (req, res) => {
    await CustomerLink.updateMany({ phone: req.user.phone, joinedAt: null }, { joinedAt: new Date() });
    const links = await CustomerLink.find({ phone: req.user.phone });
    const feed = await Promise.all(links.map(({ tenantId, customerId }) => runWithContext({ tenantId: String(tenantId) }, async () => {
      const [business, customer, messages, invoices, payments, notifications] = await Promise.all([
        Business.findById(tenantId),
        Customer.findOne({ _id: customerId }),
        Message.find({ customerId }).sort({ createdAt: -1 }).limit(200),
        Invoice.find({ customerId }).sort({ date: -1 }).limit(50),
        Payment.find({ customerId }).sort({ date: -1 }).limit(50),
        Notification.find({ customerId }).sort({ createdAt: -1 }).limit(50),
      ]);
      return {
        business: { id: String(tenantId), name: business?.name, color: business?.color, type: business?.type, ownerName: business?.ownerName, city: business?.city, phone: business?.ownerPhone },
        customer: { name: customer?.name || '', phone: customer?.phone || '' },
        messages: messages.map(messageView),
        due: invoices.reduce((s, i) => s + balanceOf(i), 0),
        invoices: invoices.map((i) => ({ id: String(i._id), number: i.number, items: i.items, total: i.total, discount: i.discount, paid: i.paid, balance: balanceOf(i), status: i.status, acceptance: i.acceptance, date: i.date })),
        payments: payments.map((p) => ({ amount: p.amount, date: p.date })),
        notifications: notifications.map((n) => ({ id: String(n._id), kind: n.kind, data: n.data, read: n.read, date: n.createdAt })),
      };
    })));
    if (asOwner) {
      // Shops that are already one of this owner's contacts have their chat there, as one conversation.
      const phones = feed.map((f) => f.business.phone).filter(Boolean);
      const known = new Set((await runWithContext({ tenantId: req.user.tenantId }, () => Customer.find({ phone: { $in: phones } }))).map((c) => c.phone));
      for (const f of feed) f.inContacts = known.has(f.business.phone);
    }
    res.json(feed);
  });

  router.post('/read', (req, res) => inBusiness(req, res, async (chat) => {
    await Notification.updateMany({ customerId: chat.customerId, read: false }, { read: true });
    await markRead(bus, { ...chat, reader: 'customer' });
    res.json({ ok: true });
  }));
  // The receiver of a bill accepts or rejects it. The sender and the receiver both see the answer.
  router.post('/invoices/:id/:answer', (req, res) => inBusiness(req, res, async (chat) => {
    const answer = { accept: 'accepted', reject: 'rejected' }[req.params.answer];
    if (!answer || !mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'invalid_id' });
    const done = await Invoice.findOneAndUpdate({ _id: req.params.id, customerId: chat.customerId, acceptance: 'pending' },
      { acceptance: answer, respondedAt: new Date() }, { returnDocument: 'after' });
    if (!done) return res.status(409).json({ error: 'not_pending' });
    await bus.publish('invoice.responded', { tenantId: chat.tenantId, data: { customerId: String(chat.customerId), response: answer } }).catch(() => {});
    res.json({ acceptance: answer });
  }));
  router.post('/messages', chatLimit, (req, res) => inBusiness(req, res, async (chat) => {
    const message = await sendMessage(bus, { ...chat, from: 'customer', text: req.body.text });
    if (!message) return res.status(400).json({ error: 'no_text' });
    res.status(201).json(message);
  }));
  return router;
}
