import { Business, Customer, Invoice, Message, Payment } from '../models/index.js';
import { balanceOf } from './business.js';
import { getContext, runWithContext } from '../context.js';

export const messageView = (m) => ({ id: String(m._id), from: m.from, text: m.text, readAt: m.readAt, date: m.createdAt });

/** Tells both sides to reload. Events carry ids only, never the words. The message is kept even if the bus is down. */
const announce = (bus, type, tenantId, data) =>
  bus.publish(type, { tenantId, requestId: getContext().requestId, data }).catch(() => {});

/**
 * When the contact is itself a shop whose own contact list holds my number, the two chats are one conversation.
 * Each shop keeps its half in its own data; this finds the other half. It only exists when both sides added each other.
 */
export async function peerOf(tenantId, customer) {
  if (!customer?.phone) return null;
  const other = await Business.findOne({ ownerPhone: customer.phone });
  if (!other || String(other._id) === String(tenantId)) return null;
  const me = await Business.findById(tenantId);
  const theirs = await runWithContext({ tenantId: String(other._id) }, () => Customer.findOne({ phone: me?.ownerPhone }));
  return theirs ? { tenantId: String(other._id), customerId: theirs._id } : null;
}
const inPeer = (peer, work) => runWithContext({ tenantId: peer.tenantId }, work);

/** The other shop's half, turned around: what its owner wrote is "theirs" (from the customer side) for me. */
export async function peerMessages(peer, limit = 200) {
  const rows = await inPeer(peer, () => Message.find({ customerId: peer.customerId }).sort({ createdAt: -1 }).limit(limit));
  return rows.map((m) => ({ ...messageView(m), id: `p${m._id}`, from: m.from === 'owner' ? 'customer' : 'owner' }));
}

/** Bills the other shop sent to me, and what I paid it: shown in my chat with it, and answerable there. */
export async function peerBills(peer) {
  return inPeer(peer, async () => {
    const [invoices, payments] = await Promise.all([
      Invoice.find({ customerId: peer.customerId }).sort({ date: -1 }).limit(50),
      Payment.find({ customerId: peer.customerId }).sort({ date: -1 }).limit(50),
    ]);
    return {
      businessId: peer.tenantId,
      invoices: invoices.map((i) => ({ id: String(i._id), number: i.number, items: i.items, total: i.total, discount: i.discount, balance: balanceOf(i), status: i.status, acceptance: i.acceptance, date: i.date })),
      payments: payments.map((p) => ({ id: String(p._id), amount: p.amount, date: p.date })),
    };
  });
}

export async function peerSummary(peer) {
  return inPeer(peer, async () => ({
    unread: await Message.countDocuments({ customerId: peer.customerId, from: 'owner', readAt: null }),
    last: await Message.findOne({ customerId: peer.customerId }).sort({ createdAt: -1 }),
  }));
}

export async function sendMessage(bus, { tenantId, customerId, from, text }) {
  const clean = String(text ?? '').trim().slice(0, 1000);
  if (!clean) return null;
  const message = await Message.create({ customerId, from, text: clean });
  await announce(bus, 'message.sent', tenantId, { customerId: String(customerId), from });
  return messageView(message);
}

/** Marks what the other side wrote as read, in both halves of a shared conversation. */
export async function markRead(bus, { tenantId, customerId, reader, peer }) {
  const from = reader === 'owner' ? 'customer' : 'owner';
  const { modifiedCount } = await Message.updateMany({ customerId, from, readAt: null }, { readAt: new Date() });
  if (modifiedCount) await announce(bus, 'message.read', tenantId, { customerId: String(customerId), from: reader });
  if (peer) {
    const done = await inPeer(peer, () => Message.updateMany({ customerId: peer.customerId, from: 'owner', readAt: null }, { readAt: new Date() }));
    if (done.modifiedCount) await announce(bus, 'message.read', peer.tenantId, { customerId: String(peer.customerId), from: 'customer' });
  }
}
