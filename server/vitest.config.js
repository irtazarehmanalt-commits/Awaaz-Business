import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test', AI_MODE: 'mock', BUS: 'memory', RATE_LIMIT: 'off', REDIS_URL: '', OTP_PER_WINDOW: '3', ADMIN_PHONES: '03000000001',
    },
    hookTimeout: 600_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
