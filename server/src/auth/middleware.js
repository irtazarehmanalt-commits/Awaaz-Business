import { verifyAccess } from './tokens.js';
import { enterRequest, getContext } from '../context.js';

export function authenticate(role) {
  return (req, res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    try {
      req.user = verifyAccess(token);
    } catch {
      return res.status(401).json({ error: 'unauthorized' });
    }
    if (req.user.role !== role) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}

/** The tenant comes only from the verified token, never from a header, query or body. */
export function withTenant(req, res, next) {
  if (!req.user?.tenantId) return res.status(403).json({ error: 'no_tenant' });
  enterRequest({ ...getContext(), tenantId: req.user.tenantId }, next);
}
