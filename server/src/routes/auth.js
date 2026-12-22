import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { normalizePhone } from '../phone.js';
import { getOtpProvider, requestOtp, verifyOtp } from '../auth/otp.js';
import { consumeRefresh, issueRefresh, signAccess } from '../auth/tokens.js';
import { Business, CustomerLink } from '../models/index.js';

const ROLES = ['owner', 'customer', 'admin'];
const cookieName = (role) => `rt_${role}`;
const cookieOptions = () => ({ httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/api/auth', maxAge: config.refreshDays * 86400_000 });

async function session(res, claims) {
  const { role, sub, tenantId, phone } = claims;
  res.cookie(cookieName(role), await issueRefresh({ role, sub, tenantId, phone }), cookieOptions());
  return { accessToken: signAccess(claims), role };
}

export function authRoutes() {
  const router = Router();
  if (config.rateLimit) router.use(rateLimit({ windowMs: 10 * 60_000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } }));

  router.post('/otp/request', async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const role = req.body?.role;
    if (!phone || !ROLES.includes(role)) return res.status(400).json({ error: 'invalid_phone' });
    if (role === 'admin' && !config.adminPhones.includes(phone)) return res.status(403).json({ error: 'not_admin' });
    const result = await requestOtp(phone, role);
    res.status(result.ok ? 200 : 429).json(result);
  });

  router.post('/otp/verify', async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const { role, code } = req.body || {};
    if (!phone || !ROLES.includes(role) || !/^\d{6}$/.test(String(code))) return res.status(400).json({ error: 'invalid_code' });
    if (role === 'admin' && !config.adminPhones.includes(phone)) return res.status(403).json({ error: 'not_admin' });
    if (!(await verifyOtp(phone, role, code))) return res.status(401).json({ error: 'invalid_code' });
    await CustomerLink.updateMany({ phone, joinedAt: null }, { joinedAt: new Date() }); // one number, one account
    let claims = { role, sub: phone, phone };
    let onboarded = true;
    if (role === 'owner') {
      // A new phone number creates a new business on first login.
      const business = await Business.findOneAndUpdate({ ownerPhone: phone }, { $setOnInsert: { ownerPhone: phone } }, { upsert: true, returnDocument: 'after' });
      claims = { role, sub: String(business._id), tenantId: String(business._id) };
      onboarded = business.onboarded;
    }
    res.json({ ...(await session(res, claims)), onboarded });
  });

  router.post('/refresh', async (req, res) => {
    const role = req.body?.role;
    const token = ROLES.includes(role) && req.cookies?.[cookieName(role)];
    const claims = token && (await consumeRefresh(token).catch(() => null));
    if (!claims || claims.role !== role) return res.status(401).json({ error: 'unauthorized' });
    res.json(await session(res, claims));
  });

  router.post('/logout', async (req, res) => {
    const role = req.body?.role;
    if (ROLES.includes(role)) {
      const token = req.cookies?.[cookieName(role)];
      if (token) await consumeRefresh(token).catch(() => null);
      res.clearCookie(cookieName(role), { ...cookieOptions(), maxAge: undefined });
    }
    res.json({ ok: true });
  });

  // Only for automated end-to-end tests; never enabled in production.
  if (process.env.E2E_MODE === 'true' && !config.production) {
    router.get('/test-otp', (req, res) => res.json({ code: getOtpProvider().codes?.get(normalizePhone(req.query.phone)) || null }));
  }
  return router;
}
