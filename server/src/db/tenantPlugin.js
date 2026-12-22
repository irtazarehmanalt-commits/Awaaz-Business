import mongoose from 'mongoose';
import { requireTenant, TenantError } from '../context.js';

const QUERY_OPS = [
  'find', 'findOne', 'countDocuments', 'distinct', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany',
  'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'replaceOne',
];

/**
 * The single place where tenant isolation is enforced. Every tenant-owned schema uses it.
 * It fails closed: with no tenant context, every read and write throws.
 */
export function tenantPlugin(schema) {
  schema.add({ tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true } });

  schema.pre(QUERY_OPS, function scopeQuery() {
    const tenantId = requireTenant();
    const asked = this.getQuery().tenantId;
    if (asked !== undefined && String(asked) !== String(tenantId)) throw new TenantError('Cross-tenant query refused');
    this.where({ tenantId });
    const update = this.getUpdate?.();
    if (update) {
      delete update.tenantId;
      if (update.$set) delete update.$set.tenantId;
      if (update.$unset) delete update.$unset.tenantId;
    }
  });

  schema.pre('aggregate', function scopeAggregate() {
    const tenantId = new mongoose.Types.ObjectId(String(requireTenant()));
    this.pipeline().unshift({ $match: { tenantId } });
  });

  schema.pre('validate', function stampDocument() {
    const tenantId = requireTenant();
    if (!this.tenantId) this.tenantId = tenantId;
    else if (String(this.tenantId) !== String(tenantId)) throw new TenantError('Cross-tenant write refused');
  });

  // Operations that cannot be scoped safely are forbidden.
  schema.pre(['estimatedDocumentCount', 'insertMany', 'bulkWrite'], function refuse() {
    throw new TenantError('This operation is not allowed on tenant data');
  });
}
