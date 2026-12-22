import http from 'node:http';
import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { kafkaBus } from './bus/kafka.js';
import { memoryBus } from './bus/memory.js';
import { pipelineWorker, sweepAudio } from './workers/pipeline.js';
import { executorWorker } from './workers/executor.js';
import { notificationWorker } from './workers/notification.js';
import { auditWorker } from './workers/audit.js';
import { realtimeWorker, startSockets } from './realtime/socket.js';
import { startCache, stopCache } from './services/summary.js';
import { logger } from './logger.js';

export async function startServer({ port = config.port, mongoUrl = config.mongoUrl, bus } = {}) {
  await mongoose.connect(mongoUrl, { serverSelectionTimeoutMS: 10_000 });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  startCache();
  bus ||= config.bus === 'memory' ? memoryBus() : kafkaBus();
  const server = http.createServer(createApp(bus));
  const io = startSockets(server);
  const workers = config.runWorkers ? [pipelineWorker(bus), executorWorker(bus), notificationWorker(bus), auditWorker()] : [];
  await bus.start([...workers, realtimeWorker(io)]);
  const sweeper = setInterval(() => sweepAudio().catch(() => {}), 60_000);
  await new Promise((resolve) => server.listen(port, resolve));
  logger.info({ port: server.address().port, bus: config.bus, ai: config.ai.mode }, 'awaaz server listening');
  return {
    server, io, bus,
    port: server.address().port,
    async stop() {
      clearInterval(sweeper);
      io.close();
      await bus.stop();
      await stopCache();
      await mongoose.disconnect();
    },
  };
}
