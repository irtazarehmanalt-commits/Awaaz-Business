import { AuditLog } from '../models/index.js';
import { TOPICS } from '../bus/topics.js';

const PERSONAL = new Set(['customerName', 'name', 'phone', 'message']);
const strip = (data) => Object.fromEntries(Object.entries(data || {}).filter(([k]) => !PERSONAL.has(k)));

export function auditWorker() {
  return {
    group: 'audit',
    topics: TOPICS,
    async handler(event) {
      await AuditLog.updateOne({ eventId: event.eventId },
        { $setOnInsert: { type: event.type, requestId: event.requestId, data: strip(event.data) } }, { upsert: true });
    },
  };
}
