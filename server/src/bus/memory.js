// In-process stand-in for Kafka, used by tests and by the offline mock mode.
import { BusUnavailable, deliver, envelope } from './consume.js';
import { DLQ } from './topics.js';

export function memoryBus() {
  const subs = [];
  const chains = new Map();
  const bus = {
    down: false,
    dead: [],
    async start(subscriptions) { subs.push(...subscriptions); },
    async publish(type, payload) {
      if (bus.down) throw new BusUnavailable('bus down');
      const event = envelope(type, payload);
      dispatch(type, JSON.parse(JSON.stringify(event)));
      return event;
    },
    /** Resolves when every queued event has been handled. */
    async idle() {
      let seen;
      do { seen = [...chains.values()]; await Promise.all(seen); } while ([...chains.values()].some((c) => !seen.includes(c)));
    },
    async stop() { await bus.idle(); subs.length = 0; },
    healthy: () => !bus.down,
  };
  const raw = async (topic, message) => { if (topic === DLQ) bus.dead.push(message); };
  function dispatch(type, event) {
    for (const s of subs.filter((x) => x.topics.includes(type))) {
      const key = `${s.group}:${event.tenantId}`; // ordered per group and tenant, like a Kafka partition
      const next = (chains.get(key) || Promise.resolve()).then(() => deliver({ retryDelayMs: 5, ...s }, event, raw)).catch(() => {});
      chains.set(key, next);
    }
  }
  bus.dispatch = dispatch;
  return bus;
}
