import { Server } from 'socket.io';
import { verifyAccess } from '../auth/tokens.js';
import { Business, CustomerLink } from '../models/index.js';
import { invalidateSummary } from '../services/summary.js';
import { config } from '../config.js';

export const ownerRoom = (tenantId) => `tenant:${tenantId}:owner`;
export const customerRoom = (tenantId, customerId) => `tenant:${tenantId}:customer:${customerId}`;
const phoneRoom = (phone) => `phone:${phone}`;

export function startSockets(server) {
  const io = new Server(server, { cors: { origin: config.webOrigin, credentials: true }, maxHttpBufferSize: 10_000 });
  io.use((socket, next) => {
    try {
      socket.user = verifyAccess(socket.handshake.auth?.token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', async (socket) => {
    const { role, tenantId, phone } = socket.user;
    // Rooms are chosen by the server from the verified token; clients cannot ask to join one.
    if (role === 'admin') return undefined; // the admin view is read on demand, not pushed
    let own = phone;
    if (role === 'owner') {
      socket.join(ownerRoom(tenantId));
      // An owner is also a contact of other shops, under their own verified phone number.
      own = (await Business.findById(tenantId))?.ownerPhone;
    }
    if (!own) return;
    socket.join(phoneRoom(own));
    for (const l of await CustomerLink.find({ phone: own })) socket.join(customerRoom(l.tenantId, l.customerId));
  });
  return io;
}

/** Consumer that turns domain events into live pushes and cache invalidation. */
export function realtimeWorker(io) {
  return {
    group: 'realtime',
    topics: ['command.status', 'command.interpreted', 'command.executed', 'customer.created', 'invoice.created', 'invoice.discounted',
      'invoice.cancelled', 'payment.recorded', 'stock.updated', 'expense.recorded', 'notification.created', 'message.sent', 'message.read', 'invoice.responded'],
    async handler(event) {
      const { tenantId, type, data } = event;
      if (type.startsWith('command.')) {
        io?.to(ownerRoom(tenantId)).emit('command', { commandId: data.commandId, status: data.status });
        if (type === 'command.status') return;
      }
      if (type === 'customer.created') {
        for (const l of await CustomerLink.find({ tenantId, customerId: data.customerId })) {
          io?.in(phoneRoom(l.phone)).socketsJoin(customerRoom(tenantId, l.customerId));
        }
      }
      if (type === 'notification.created') io?.to(customerRoom(tenantId, data.customerId)).emit('notification', { kind: data.kind });
      if (type.startsWith('message.') || type === 'invoice.responded') {
        io?.to(customerRoom(tenantId, data.customerId)).emit('message', { type, from: data.from });
        io?.to(ownerRoom(tenantId)).emit('changed', { type });
        return;
      }
      await invalidateSummary();
      io?.to(ownerRoom(tenantId)).emit('changed', { type });
    },
  };
}
