import Redis from 'ioredis';
import { config } from '../config.js';
import { requireTenant } from '../context.js';
import { logger } from '../logger.js';
import { metrics } from '../metrics.js';
import { debtors, sales } from './business.js';
import { Command } from '../models/index.js';

let redis = null;
export function startCache() {
  if (!config.redisUrl) return;
  redis = new Redis(config.redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 1000, retryStrategy: (n) => Math.min(n * 500, 5000) });
  redis.on('error', () => {}); // reported through the cache status instead
}
export const stopCache = async () => { redis?.disconnect(); redis = null; };
export const cacheUp = () => redis?.status === 'ready';

const key = () => `t:${requireTenant()}:summary`;

export async function invalidateSummary() {
  if (cacheUp()) await redis.del(key()).catch(() => {});
}

async function compute() {
  const [today, due] = await Promise.all([sales('today'), debtors(5)]);
  const pending = await Command.countDocuments({ status: 'ready', expiresAt: { $gt: new Date() } });
  return { sales: today.total, salesCount: today.count, received: today.received, due: due.total, debtors: due.count, top: due.list, pending };
}

export async function getSummary() {
  const started = performance.now();
  let status = 'bypass', data = null;
  if (cacheUp()) {
    try {
      const hit = await redis.get(key());
      status = hit ? 'hit' : 'miss';
      if (hit) data = JSON.parse(hit);
    } catch (err) {
      logger.warn({ err: err.message }, 'redis read failed');
    }
  }
  if (!data) {
    data = await compute(); // MongoDB is always the source of truth
    if (status === 'miss') await redis.set(key(), JSON.stringify(data), 'EX', 60).catch(() => {});
  }
  const ms = Number((performance.now() - started).toFixed(2));
  metrics.cache.inc({ result: status });
  return { ...data, cache: status, ms };
}
