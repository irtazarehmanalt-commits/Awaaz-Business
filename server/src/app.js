import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import multer from 'multer';
import { config } from './config.js';
import { enterRequest } from './context.js';
import { logger, scrub } from './logger.js';
import { metrics } from './metrics.js';
import { authRoutes } from './routes/auth.js';
import { mockEnabled, ownerRoutes } from './routes/owner.js';
import { customerRoutes } from './routes/customer.js';
import { adminRoutes } from './routes/admin.js';
import { cacheUp } from './services/summary.js';

export function createApp(bus) {
  const app = express();
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], styleSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"], connectSrc: ["'self'"], mediaSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: true,
    strictTransportSecurity: config.cookieSecure,
  }));
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), geolocation=(), payment=(), microphone=(self)');
    next();
  });

  // Request id follows the request into logs and Kafka events.
  app.use((req, res, next) => {
    const requestId = /^[\w-]{8,64}$/.test(req.headers['x-request-id'] || '') ? req.headers['x-request-id'] : crypto.randomUUID();
    res.set('x-request-id', requestId);
    const started = process.hrtime.bigint();
    enterRequest({ requestId }, () => {
      res.on('finish', () => {
        const seconds = Number(process.hrtime.bigint() - started) / 1e9;
        const route = req.route ? `${req.baseUrl}${req.route.path}` : 'other';
        metrics.http.observe({ method: req.method, route, status: res.statusCode }, seconds);
        if (req.path.startsWith('/api')) logger.info({ requestId, method: req.method, route, status: res.statusCode, ms: Math.round(seconds * 1000) }, 'request');
      });
      next();
    });
  });

  app.use('/api', cors({ origin: config.webOrigin, credentials: true }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  if (config.rateLimit) app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    const db = mongoose.connection.readyState === 1;
    res.status(db ? 200 : 503).json({ mongo: db, kafka: bus.healthy(), redis: cacheUp() });
  });
  app.get('/api/config', (req, res) => res.json({ mock: mockEnabled(), maxAudioSeconds: config.maxAudioSeconds }));
  // Metrics are for the internal network only.
  app.get('/metrics', async (req, res) => {
    if (!/^(::1|127\.|::ffff:127\.|::ffff:172\.|172\.)/.test(req.socket.remoteAddress || '')) return res.sendStatus(404);
    res.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  });

  app.use('/api/auth', authRoutes());
  app.use('/api/my', customerRoutes(bus));
  app.use('/api/admin', adminRoutes());
  app.use('/api/inbox', customerRoutes(bus, { asOwner: true })); // before /api, which is owner-only
  app.use('/api', ownerRoutes(bus));
  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  const dist = path.join(config.root, 'web', 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) return res.status(413).json({ error: 'audio_too_large' });
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && status !== 503) logger.error({ err: scrub(err.message) }, 'request failed');
    res.status(status).json({ error: err.code && typeof err.code === 'string' ? err.code : status >= 500 ? 'server_error' : 'bad_request' });
  });
  return app;
}
