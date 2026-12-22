import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate } from '../auth/middleware.js';

/**
 * The platform admin's read-only view across every business. It deliberately reads the raw collections, outside
 * tenant scoping, and returns names, numbers and counts only: never message text, amounts of single bills or audio.
 */
export function adminRoutes() {
  const router = Router();
  router.use(authenticate('admin'));

  router.get('/overview', async (req, res) => {
    const db = mongoose.connection.db;
    const col = (name) => db.collection(name);
    const [businesses, customers, links, talk, bills] = await Promise.all([
      col('businesses').find({}, { projection: { name: 1, ownerName: 1, ownerPhone: 1, city: 1, type: 1, color: 1, createdAt: 1 } }).sort({ createdAt: 1 }).toArray(),
      col('customers').find({}, { projection: { tenantId: 1, name: 1, phone: 1, createdAt: 1 } }).toArray(),
      col('customerlinks').find({}, { projection: { tenantId: 1, customerId: 1, phone: 1, joinedAt: 1 } }).toArray(),
      col('messages').aggregate([{ $group: { _id: { t: '$tenantId', c: '$customerId' }, count: { $sum: 1 }, last: { $max: '$createdAt' } } }]).toArray(),
      col('invoices').aggregate([{ $group: { _id: { t: '$tenantId', c: '$customerId' }, count: { $sum: 1 } } }]).toArray(),
    ]);
    const key = (t, c) => `${t}:${c}`;
    const messages = new Map(talk.map((r) => [key(r._id.t, r._id.c), r]));
    const invoices = new Map(bills.map((r) => [key(r._id.t, r._id.c), r.count]));
    const joined = new Map(links.map((l) => [key(l.tenantId, l.customerId), Boolean(l.joinedAt)]));
    const shopByPhone = new Map(businesses.map((b) => [b.ownerPhone, b]));

    const tree = businesses.map((b) => {
      const contacts = customers.filter((c) => String(c.tenantId) === String(b._id)).map((c) => {
        const k = key(c.tenantId, c._id);
        const shop = c.phone && shopByPhone.get(c.phone);
        return {
          name: c.name, phone: c.phone || '', isShop: Boolean(shop), shopName: shop?.name || '',
          joined: joined.get(k) || false, messages: messages.get(k)?.count || 0, lastMessageAt: messages.get(k)?.last || null,
          bills: invoices.get(k) || 0,
        };
      }).sort((x, y) => y.messages - x.messages || x.name.localeCompare(y.name));
      return {
        id: String(b._id), name: b.name || '', ownerName: b.ownerName || '', phone: b.ownerPhone, city: b.city || '',
        color: b.color, createdAt: b.createdAt, contacts,
        talkedTo: contacts.filter((c) => c.messages > 0).length,
      };
    });

    // Every phone number that has an account or was saved by a shop, with what it is.
    const people = new Map();
    for (const b of businesses) people.set(b.ownerPhone, { phone: b.ownerPhone, shop: b.name || '', savedBy: 0, joined: true });
    for (const c of customers.filter((x) => x.phone)) {
      const p = people.get(c.phone) || { phone: c.phone, shop: '', savedBy: 0, joined: false };
      p.savedBy += 1;
      p.joined ||= joined.get(key(c.tenantId, c._id)) || false;
      people.set(c.phone, p);
    }

    res.json({
      totals: {
        businesses: businesses.length, contacts: customers.length, people: people.size,
        conversations: talk.length, messages: talk.reduce((s, r) => s + r.count, 0), bills: bills.reduce((s, r) => s + r.count, 0),
      },
      tree,
      people: [...people.values()].sort((a, b) => b.savedBy - a.savedBy),
    });
  });
  return router;
}
