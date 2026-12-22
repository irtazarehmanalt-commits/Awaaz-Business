import { Notification } from '../models/index.js';

const KINDS = {
  'invoice.created': 'invoice', 'invoice.discounted': 'discount', 'invoice.cancelled': 'cancelled',
  'payment.recorded': 'payment', 'reminder.requested': 'reminder', 'message.requested': 'message',
};

/** Delivers messages to customers inside the app (no real SMS or WhatsApp). */
export function notificationWorker(bus) {
  return {
    group: 'notification',
    topics: Object.keys(KINDS),
    async handler(event) {
      const { customerId, customerName, ...data } = event.data;
      await Notification.updateOne({ sourceKey: event.eventId },
        { $setOnInsert: { customerId, kind: KINDS[event.type], data } }, { upsert: true });
      await bus.publish('notification.created', {
        tenantId: event.tenantId, requestId: event.requestId, eventId: `${event.eventId}:n`, data: { customerId, kind: KINDS[event.type] },
      });
    },
  };
}
