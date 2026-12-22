import mongoose from 'mongoose';
import { tenantPlugin } from '../db/tenantPlugin.js';

const { Schema, model } = mongoose;
const ObjectId = Schema.Types.ObjectId;
const opts = { timestamps: true, minimize: false };

/* ---------- Global collections (not owned by one tenant) ---------- */
export const Business = model('Business', new Schema({
  ownerPhone: { type: String, required: true, unique: true },
  name: { type: String, default: '', maxlength: 80 },
  ownerName: { type: String, default: '', maxlength: 60 },
  type: { type: String, enum: ['shop', 'tailor', 'wholesale', 'workshop', 'other'], default: 'shop' },
  color: { type: String, default: '#0f9d77' },
  city: { type: String, default: '', maxlength: 60 },
  language: { type: String, enum: ['ur', 'pa', 'ps', 'sd', 'skr'], default: 'ur' },
  onboarded: { type: Boolean, default: false },
}, opts));

export const Otp = model('Otp', new Schema({
  phone: { type: String, required: true },
  role: { type: String, enum: ['owner', 'customer', 'admin'], required: true },
  codeHash: String,
  attempts: { type: Number, default: 0 },
  sentAt: [Date],
  expiresAt: Date,
  purgeAt: { type: Date, expires: 0 },
}, opts).index({ phone: 1, role: 1 }, { unique: true }));

export const RefreshToken = model('RefreshToken', new Schema({
  jti: { type: String, required: true, unique: true },
  expiresAt: { type: Date, expires: 0 },
}, opts));

// Directory that lets a customer find the businesses that added their phone number.
export const CustomerLink = model('CustomerLink', new Schema({
  phone: { type: String, required: true },
  tenantId: { type: ObjectId, required: true },
  customerId: { type: ObjectId, required: true },
  joinedAt: Date, // the first time this customer logged in
}, opts).index({ phone: 1, tenantId: 1 }, { unique: true }));

export const ProcessedEvent = model('ProcessedEvent', new Schema({
  group: String,
  eventId: String,
  at: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 },
}).index({ group: 1, eventId: 1 }, { unique: true }));

/* ---------- Tenant collections ---------- */
function tenantModel(name, def, setup) {
  const schema = new Schema(def, opts);
  schema.plugin(tenantPlugin);
  setup?.(schema);
  return model(name, schema);
}

export const Customer = tenantModel('Customer', {
  name: { type: String, required: true, maxlength: 80 },
  nameKey: { type: String, required: true },
  phone: String,
  email: { type: String, maxlength: 120 },
  sourceKey: String,
}, (s) => {
  s.index({ tenantId: 1, nameKey: 1 });
  s.index({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
  s.index({ tenantId: 1, sourceKey: 1 }, { unique: true, partialFilterExpression: { sourceKey: { $type: 'string' } } });
});

export const Item = tenantModel('Item', {
  name: { type: String, required: true },
  nameKey: { type: String, required: true },
  unit: { type: String, default: '' },
  stock: { type: Number, default: 0 },
  unitPrice: { type: Number, default: 0 },
  appliedKeys: [String],
  aliases: [String], // other keys for the same item, e.g. the English translation of an Urdu name
}, (s) => { s.index({ tenantId: 1, nameKey: 1 }, { unique: true }); s.index({ tenantId: 1, aliases: 1 }); });

export const Invoice = tenantModel('Invoice', {
  number: { type: Number, required: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  items: [{ _id: false, name: String, quantity: Number, unitPrice: Number }],
  total: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  allocations: [{ _id: false, key: String, amount: Number }],
  discountKeys: [String],
  status: { type: String, enum: ['unpaid', 'partly_paid', 'paid', 'cancelled'], default: 'unpaid' },
  // Set when the customer has a phone number, so someone can answer it: the bill waits for their accept or reject.
  acceptance: { type: String, enum: ['pending', 'accepted', 'rejected'] },
  respondedAt: Date,
  date: { type: Date, default: Date.now },
  sourceKey: { type: String, required: true },
}, (s) => {
  s.index({ tenantId: 1, number: 1 }, { unique: true });
  s.index({ tenantId: 1, sourceKey: 1 }, { unique: true });
  s.index({ tenantId: 1, date: -1 });
  s.index({ tenantId: 1, status: 1, customerId: 1 });
  s.index({ tenantId: 1, customerId: 1, date: -1 });
});

export const Payment = tenantModel('Payment', {
  customerId: { type: ObjectId, ref: 'Customer', required: true },
  amount: { type: Number, required: true },
  date: { type: Date, default: Date.now },
  sourceKey: { type: String, required: true },
}, (s) => {
  s.index({ tenantId: 1, sourceKey: 1 }, { unique: true });
  s.index({ tenantId: 1, date: -1 });
});

export const Expense = tenantModel('Expense', {
  amount: { type: Number, required: true },
  category: { type: String, default: 'other' },
  date: { type: Date, default: Date.now },
  sourceKey: { type: String, required: true },
}, (s) => {
  s.index({ tenantId: 1, sourceKey: 1 }, { unique: true });
  s.index({ tenantId: 1, date: -1 });
});

export const Counter = tenantModel('Counter', { key: String, seq: { type: Number, default: 0 } },
  (s) => s.index({ tenantId: 1, key: 1 }, { unique: true }));

export const Notification = tenantModel('Notification', {
  customerId: { type: ObjectId, required: true },
  kind: { type: String, required: true },
  data: { type: Object, default: {} },
  read: { type: Boolean, default: false },
  sourceKey: { type: String, required: true },
}, (s) => {
  s.index({ tenantId: 1, sourceKey: 1 }, { unique: true });
  s.index({ tenantId: 1, customerId: 1, createdAt: -1 });
});

/** A typed chat message between the business and one customer. */
export const Message = tenantModel('Message', {
  customerId: { type: ObjectId, required: true },
  from: { type: String, enum: ['owner', 'customer'], required: true },
  text: { type: String, required: true, maxlength: 1000 },
  readAt: Date,
}, (s) => s.index({ tenantId: 1, customerId: 1, createdAt: -1 }));

export const Command = tenantModel('Command', {
  status: {
    type: String,
    enum: ['processing', 'ready', 'needs_info', 'needs_choice', 'unsupported', 'unclear',
      'confirmed', 'done', 'failed', 'cancelled', 'expired'],
    default: 'processing',
  },
  language: String,
  transcript: { type: String, default: '' },
  english: { type: String, default: '' },
  actions: { type: Array, default: [] },
  results: { type: Array, default: [] },
  reason: { type: String, default: '' },
  followUpOf: ObjectId,
  customerId: ObjectId, // set when spoken inside one customer's chat
  requestId: String,
  expiresAt: Date,
}, (s) => {
  s.index({ tenantId: 1, createdAt: -1 });
  s.index({ tenantId: 1, customerId: 1, createdAt: -1 });
});

export const AuditLog = tenantModel('AuditLog', {
  eventId: { type: String, required: true },
  type: String,
  requestId: String,
  data: Object,
}, (s) => s.index({ tenantId: 1, eventId: 1 }, { unique: true }));
