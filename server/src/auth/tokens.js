import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { RefreshToken } from '../models/index.js';

export function signAccess({ sub, role, tenantId, phone }) {
  return jwt.sign({ role, ...(tenantId && { tenantId: String(tenantId) }), ...(phone && { phone }) },
    config.jwtAccessSecret, { subject: String(sub), expiresIn: config.accessTtl, algorithm: 'HS256' });
}
export const verifyAccess = (token) => jwt.verify(token, config.jwtAccessSecret, { algorithms: ['HS256'] });

export async function issueRefresh(claims) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + config.refreshDays * 86400_000);
  await RefreshToken.create({ jti, expiresAt });
  return jwt.sign(claims, config.jwtRefreshSecret, { jwtid: jti, expiresIn: `${config.refreshDays}d`, algorithm: 'HS256' });
}

/** Rotation: a refresh token works once. */
export async function consumeRefresh(token) {
  const { jti, iat, exp, ...claims } = jwt.verify(token, config.jwtRefreshSecret, { algorithms: ['HS256'] });
  const found = await RefreshToken.findOneAndDelete({ jti });
  return found ? claims : null;
}
