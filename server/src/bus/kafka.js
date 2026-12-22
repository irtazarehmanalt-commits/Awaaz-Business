import { Kafka, logLevel, Partitioners } from 'kafkajs';
import { BusUnavailable, deliver, envelope } from './consume.js';
import { DLQ, TOPICS } from './topics.js';
import { config } from '../config.js';
import { logger } from '../logger.js';

export function kafkaBus() {
  const kafka = new Kafka({
    clientId: 'awaaz', brokers: config.kafkaBrokers, logLevel: logLevel.NOTHING,
    connectionTimeout: 2000, requestTimeout: 30000, retry: { retries: 2, initialRetryTime: 200 },
  });
  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  const consumers = new Set();
  const joined = new Set();
  let connected = false, stopped = false, expected = 0;

  const connect = async () => {
    if (connected) return;
    await producer.connect();
    connected = true;
  };
  producer.on('producer.disconnect', () => { connected = false; });

  async function send(topic, value, key) {
    try {
      await connect();
      await producer.send({ topic, messages: [{ key: String(key), value: JSON.stringify(value) }] });
    } catch (err) {
      connected = false;
      throw new BusUnavailable(err.message);
    }
  }

  async function startConsumers(subscriptions) {
    const admin = kafka.admin();
    await admin.connect();
    await admin.createTopics({ topics: [...TOPICS, DLQ].map((topic) => ({ topic, numPartitions: 3 })) });
    await admin.disconnect();
    await Promise.all(subscriptions.map(startOne));
  }

  async function startOne(s) {
    if (stopped) return;
    const consumer = kafka.consumer({
      groupId: `awaaz-${s.group}`, sessionTimeout: 120_000, heartbeatInterval: 3000,
      retry: { retries: 8, initialRetryTime: 300, restartOnFailure: async () => true },
    });
    // The library does not restart after every error (for example "no group coordinator" on a
    // fresh broker), so a dead consumer is replaced here. Consumers must never silently stop.
    let replaced = false;
    const replace = async (reason) => {
      joined.delete(s.group);
      if (replaced || stopped) return;
      replaced = true;
      logger.warn({ group: s.group, err: reason }, 'consumer stopped, starting a new one');
      consumers.delete(consumer);
      await consumer.disconnect().catch(() => {});
      setTimeout(() => startOne(s), 3000);
    };
    consumer.on(consumer.events.CRASH, ({ payload }) => { if (payload.restart) joined.delete(s.group); else replace(payload.error.message); });
    consumer.on(consumer.events.GROUP_JOIN, () => { joined.add(s.group); logger.info({ group: s.group }, 'consumer joined'); });
    consumers.add(consumer);
    try {
      await consumer.connect();
      await consumer.subscribe({ topics: s.topics, fromBeginning: s.group !== 'realtime' });
      await consumer.run({
        eachMessage: async ({ message, heartbeat }) => {
          const beat = setInterval(() => heartbeat().catch(() => {}), 3000); // AI stages can be slow
          try {
            let event = null;
            try { event = JSON.parse(message.value.toString()); } catch { /* handled as a bad event */ }
            await deliver(s, event, send);
          } finally { clearInterval(beat); }
        },
      });
    } catch (err) {
      await replace(err.message);
    }
  }

  return {
    /** Never blocks start-up: the rest of the API must work while Kafka is down. */
    async start(subscriptions) {
      expected = subscriptions.length;
      (async () => {
        while (!stopped) {
          try { await connect(); await startConsumers(subscriptions); return; } catch (err) {
            logger.warn({ err: err.message }, 'kafka unavailable, retrying');
            await new Promise((r) => setTimeout(r, 5000));
          }
        }
      })();
    },
    async publish(type, payload) {
      const event = envelope(type, payload);
      await send(type, event, event.tenantId); // tenant id is the message key
      return event;
    },
    async stop() {
      stopped = true;
      await Promise.allSettled([...[...consumers].map((c) => c.disconnect()), producer.disconnect()]);
    },
    healthy: () => connected && joined.size === expected,
    progress: () => ({ connected, joined: joined.size, expected }),
  };
}
