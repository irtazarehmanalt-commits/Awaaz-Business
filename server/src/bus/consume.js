import crypto from 'node:crypto';
import { ProcessedEvent } from '../models/index.js';
import { runWithContext } from '../context.js';
import { logger } from '../logger.js';
import { metrics } from '../metrics.js';
import { DLQ } from './topics.js';

export class BusUnavailable extends Error {
  status = 503;
  code = 'voice_unavailable';
}

export const envelope = (type, { tenantId, data = {}, eventId, requestId }) => {
  if (!tenantId) throw new Error(`event ${type} has no tenant`);
  return { eventId: eventId || crypto.randomUUID(), type, tenantId: String(tenantId), requestId, at: new Date().toISOString(), data };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Idempotency + retry + dead-letter, shared by the Kafka and in-memory buses.
 * Handlers are themselves safe to repeat, so an event is marked done only after success.
 */
export async function deliver(subscription, event, publishRaw) {
  const { group, handler, onDead, retryDelayMs = 500 } = subscription;
  if (!event?.tenantId || !event.eventId) {
    logger.error({ group }, 'event without tenant context refused');
    await publishRaw(DLQ, { group, error: 'missing tenant context', original: event }, 'unknown');
    return;
  }
  await runWithContext({ tenantId: event.tenantId, requestId: event.requestId }, async () => {
    if (await ProcessedEvent.exists({ group, eventId: event.eventId })) return metrics.events.inc({ group, outcome: 'duplicate' });
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await handler(event);
        await ProcessedEvent.updateOne({ group, eventId: event.eventId }, {}, { upsert: true });
        metrics.events.inc({ group, outcome: 'ok' });
        return;
      } catch (err) {
        logger.warn({ group, type: event.type, attempt, err: err.message }, 'consumer failed');
        if (attempt < 3) await sleep(retryDelayMs * attempt);
        else {
          metrics.events.inc({ group, outcome: 'dead' });
          await publishRaw(DLQ, { group, error: err.message, original: event }, event.tenantId);
          await onDead?.(event, err);
        }
      }
    }
  });
}
