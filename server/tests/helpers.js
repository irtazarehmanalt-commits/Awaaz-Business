import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { startServer } from '../src/runtime.js';
import { memoryBus } from '../src/bus/memory.js';
import { MemoryOtpProvider, setOtpProvider } from '../src/auth/otp.js';

export const otps = new MemoryOtpProvider();

export async function boot() {
  setOtpProvider(otps);
  const mongo = process.env.TEST_MONGO_URL ? null : await MongoMemoryServer.create();
  const bus = memoryBus();
  const app = await startServer({ port: 0, mongoUrl: mongo ? mongo.getUri('awaaz') : process.env.TEST_MONGO_URL, bus });
  await mongoose.connection.db.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  const api = supertest(app.server);
  return { api, bus, app, async close() { await app.stop(); await mongo?.stop(); } };
}

export async function login(api, phone, role = 'owner') {
  await api.post('/api/auth/otp/request').send({ phone, role }).expect(200);
  const normal = `+92${phone.replace(/\D/g, '').replace(/^(92|0)/, '')}`;
  const res = await api.post('/api/auth/otp/verify').send({ phone, role, code: otps.codes.get(normal) }).expect(200);
  return { auth: { Authorization: `Bearer ${res.body.accessToken}` }, cookie: res.headers['set-cookie'], ...res.body };
}

export async function ownerWithBusiness(api, phone, name = 'Riaz Store') {
  const session = await login(api, phone);
  await api.put('/api/business').set(session.auth).send({ name, language: 'ur', type: 'shop' }).expect(200);
  return session;
}

/** Speak (as text), wait for the pipeline, return the interpreted command. */
export async function say(ctx, session, text, extra = {}) {
  const res = await ctx.api.post('/api/commands/text').set(session.auth).send({ text, ...extra }).expect(202);
  await ctx.bus.idle();
  return (await ctx.api.get(`/api/commands/${res.body.id}`).set(session.auth).expect(200)).body;
}

export async function run(ctx, session, text) {
  const command = await say(ctx, session, text);
  if (command.status !== 'ready') throw new Error(`"${text}" is ${command.status}: ${JSON.stringify(command.actions)}`);
  await ctx.api.post(`/api/commands/${command.id}/confirm`).set(session.auth).expect(202);
  await ctx.bus.idle();
  return (await ctx.api.get(`/api/commands/${command.id}`).set(session.auth)).body;
}
