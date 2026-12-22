import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { normalizePhone } from './phone.js';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Tiny .env loader: secrets live only in the environment, never in code.
const envFile = path.join(root, '.env');
if (existsSync(envFile) && process.env.NODE_ENV !== 'test') {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)(?:\s+#.*)?\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const env = process.env;
const production = env.NODE_ENV === 'production';

function secret(name) {
  if (env[name] && env[name].length >= 16) return env[name];
  if (production) throw new Error(`${name} must be set (at least 16 characters)`);
  return crypto.randomBytes(32).toString('hex'); // per-process secret for dev and tests
}

export const config = {
  root,
  production,
  port: Number(env.PORT || 4000),
  mongoUrl: env.MONGO_URL || 'mongodb://127.0.0.1:27018/awaaz',
  redisUrl: env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  bus: env.BUS || 'kafka', // kafka | memory
  kafkaBrokers: (env.KAFKA_BROKERS || '127.0.0.1:9092').split(','),
  runWorkers: (env.RUN_WORKERS || 'true') === 'true',
  jwtAccessSecret: secret('JWT_ACCESS_SECRET'),
  jwtRefreshSecret: secret('JWT_REFRESH_SECRET'),
  otpSecret: secret('OTP_SECRET'),
  accessTtl: '15m',
  refreshDays: 7,
  otpTtlMs: 5 * 60_000,
  otpMaxAttempts: 5,
  otpPerWindow: Number(env.OTP_PER_WINDOW || 3),
  webOrigin: env.WEB_ORIGIN || 'http://localhost:5173',
  cookieSecure: env.COOKIE_SECURE === 'true',
  rateLimit: env.RATE_LIMIT !== 'off',
  uploadDir: env.UPLOAD_DIR || path.join(os.tmpdir(), 'awaaz-audio'),
  maxAudioBytes: Number(env.MAX_AUDIO_BYTES || 2 * 1024 * 1024),
  maxAudioSeconds: Number(env.MAX_AUDIO_SECONDS || 30),
  pendingTtlMs: Number(env.PENDING_TTL_MS || 5 * 60_000),
  ai: {
    mode: env.AI_MODE || 'local', // local | groq | mock
    serviceUrl: env.AI_SERVICE_URL || 'http://127.0.0.1:8000',
    translator: env.TRANSLATOR || 'nllb', // nllb | llm
    interpreter: env.INTERPRETER || '', // ollama | groq | rules (default depends on mode)
    ollamaUrl: env.OLLAMA_URL || 'http://127.0.0.1:11434',
    ollamaModel: env.OLLAMA_MODEL || 'qwen3:4b',
    groqKey: env.GROQ_API_KEY || '',
    groqSttModel: env.GROQ_STT_MODEL || 'whisper-large-v3',
    groqLlmModel: env.GROQ_LLM_MODEL || 'llama-3.3-70b-versatile',
  },
  // Platform admins, by phone number (comma separated). Empty: nobody can log in as admin.
  adminPhones: (env.ADMIN_PHONES || '').split(',').map((p) => normalizePhone(p.trim())).filter(Boolean),
  logLevel: env.LOG_LEVEL || (env.NODE_ENV === 'test' ? 'silent' : 'info'),
};
