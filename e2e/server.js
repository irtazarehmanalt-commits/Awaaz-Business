// Self-contained test server: in-memory MongoDB and event bus, mock AI. Needs no Docker or GPU.
import { createRequire } from 'node:module';

Object.assign(process.env, {
  E2E_MODE: 'true', AI_MODE: 'mock', BUS: 'memory', RATE_LIMIT: 'off', REDIS_URL: '', PORT: '4100', WEB_ORIGIN: 'http://localhost:4100', ADMIN_PHONES: '03000000001',
});
const require = createRequire(new URL('../server/package.json', import.meta.url));
const { MongoMemoryServer } = require('mongodb-memory-server');
const external = process.env.TEST_MONGO_URL?.replace('/awaaz_test', '/awaaz_e2e');
const mongo = external ? null : await MongoMemoryServer.create();
const { startServer } = await import('../server/src/runtime.js');
if (external) {
  const mongoose = require('mongoose');
  const c = await mongoose.createConnection(external).asPromise();
  await c.dropDatabase();
  await c.close();
}
await startServer({ mongoUrl: external || mongo.getUri('e2e') });
