import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

export class TenantError extends Error {
  constructor(message = 'No tenant context') {
    super(message);
    this.name = 'TenantError';
    this.status = 403;
  }
}

// The async wrapper matters: Mongoose queries are lazy, so they must be awaited inside the context.
export function runWithContext(ctx, fn) {
  return storage.run({ ...storage.getStore(), ...ctx }, async () => await fn());
}
export function enterRequest(ctx, next) {
  return storage.run(ctx, next);
}
export const getContext = () => storage.getStore() || {};
export function requireTenant() {
  const { tenantId } = getContext();
  if (!tenantId) throw new TenantError();
  return tenantId;
}
