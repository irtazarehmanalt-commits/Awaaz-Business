import pino from 'pino';
import { config } from './config.js';
import { getContext } from './context.js';

export const maskPhone = (p = '') => (p.length > 4 ? `${'*'.repeat(p.length - 3)}${p.slice(-3)}` : '***');
export const scrub = (s = '') => String(s).replace(/\+?\d[\d -]{8,}\d/g, (m) => maskPhone(m));

export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: ['phone', '*.phone', 'transcript', '*.transcript', 'english', '*.english', 'req.headers.authorization', 'req.headers.cookie'],
    censor: '[redacted]',
  },
  mixin() {
    const { requestId, tenantId } = getContext();
    return { ...(requestId && { requestId }), ...(tenantId && { tenantId: String(tenantId) }) };
  },
});
