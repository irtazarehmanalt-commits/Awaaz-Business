import * as biz from '../services/business.js';
import { normalizePhone } from '../phone.js';

const money = { type: 'number', exclusiveMinimum: 0, maximum: 100_000_000 };
const quantity = { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000 };
const text = (max = 80) => ({ type: 'string', minLength: 1, maxLength: max });
const period = { type: 'string', enum: ['today', 'week', 'month', 'year', 'all'] };

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const invoiceRef = (i) => ({ id: String(i._id), number: i.number, total: i.total, status: i.status });
const event = (type, data) => ({ type, data });
const forCustomer = (customer) => ({ customerId: String(customer._id), customerName: customer.name });

/**
 * The action catalogue: the ONLY things the system can ever do.
 * schema      strict JSON schema for the parameters
 * customer    'required' | 'optional' | undefined  (resolved to a saved customer before confirmation)
 * run         executes after validation and owner confirmation; returns { result, events }
 */
export const ACTIONS = {
  create_customer: {
    kind: 'write', description: 'Add a new customer (name, optional phone number)',
    schema: obj({ name: text(), phone: { type: 'string', pattern: '^\\+923\\d{9}$' } }, ['name']),
    async run(p, { sourceKey }) {
      const c = await biz.createCustomer({ name: p.name, phone: p.phone && normalizePhone(p.phone), sourceKey });
      return { result: { ...forCustomer(c), phone: c.phone }, events: [event('customer.created', forCustomer(c))] };
    },
  },
  create_invoice: {
    kind: 'write', customer: 'required', description: 'Create and send a bill/invoice to a customer (credit sale)',
    schema: obj({
      customerName: text(),
      items: { type: 'array', minItems: 1, maxItems: 20, items: obj({ name: text(), quantity, unitPrice: money }, ['name', 'quantity', 'unitPrice']) },
    }, ['customerName', 'items']),
    async run(p, { sourceKey, customerId }) {
      const { invoice, customer } = await biz.createInvoice({ customerId, items: p.items, sourceKey });
      const result = { ...forCustomer(customer), invoice: invoiceRef(invoice) };
      return { result, events: [event('invoice.created', result)] };
    },
  },
  record_payment: {
    kind: 'write', customer: 'required', description: 'A customer paid money to the owner',
    schema: obj({ customerName: text(), amount: money }, ['customerName', 'amount']),
    async run(p, { sourceKey, customerId }) {
      const r = await biz.recordPayment({ customerId, amount: p.amount, sourceKey });
      const result = { ...forCustomer(r.customer), amount: r.amount, remaining: r.remaining, advance: r.advance };
      return { result, events: [event('payment.recorded', result)] };
    },
  },
  apply_discount: {
    kind: 'write', customer: 'required', description: 'Take money off the last bill of a customer',
    schema: obj({ customerName: text(), amount: money }, ['customerName', 'amount']),
    async run(p, { sourceKey, customerId }) {
      const r = await biz.applyDiscount({ customerId, amount: p.amount, sourceKey });
      const result = { ...forCustomer(r.customer), amount: r.amount, invoice: invoiceRef(r.invoice) };
      return { result, events: [event('invoice.discounted', result)] };
    },
  },
  cancel_invoice: {
    kind: 'write', customer: 'required', description: 'Cancel the last unpaid bill of a customer (made by mistake)',
    schema: obj({ customerName: text() }, ['customerName']),
    async run(p, { customerId }) {
      const r = await biz.cancelInvoice({ customerId });
      const result = { ...forCustomer(r.customer), invoice: invoiceRef(r.invoice) };
      return { result, events: [event('invoice.cancelled', result)] };
    },
  },
  add_stock: {
    kind: 'write', description: 'Goods arrived: add quantity of an item to stock, optional selling price per unit',
    schema: obj({ itemName: text(), alias: text(), quantity, unitPrice: money }, ['itemName', 'quantity']),
    async run(p, { sourceKey }) {
      const i = await biz.addStock({ ...p, sourceKey });
      const result = { itemName: i.name, quantity: p.quantity, stock: i.stock, unitPrice: i.unitPrice };
      return { result, events: [event('stock.updated', result)] };
    },
  },
  remove_stock: {
    kind: 'write', description: 'Remove damaged, lost or used items from stock',
    schema: obj({ itemName: text(), alias: text(), quantity }, ['itemName', 'quantity']),
    async run(p, { sourceKey }) {
      const i = await biz.removeStock({ ...p, sourceKey });
      const result = { itemName: i.name, quantity: p.quantity, stock: i.stock };
      return { result, events: [event('stock.updated', result)] };
    },
  },
  set_price: {
    kind: 'write', description: 'Change the selling price of an item',
    schema: obj({ itemName: text(), alias: text(), unitPrice: money }, ['itemName', 'unitPrice']),
    async run(p) {
      const i = await biz.setPrice(p);
      const result = { itemName: i.name, unitPrice: i.unitPrice };
      return { result, events: [event('stock.updated', result)] };
    },
  },
  record_expense: {
    kind: 'write', description: 'The owner spent money (rent, electricity, salary, transport...)',
    schema: obj({ amount: money, category: text(40) }, ['amount']),
    async run(p, { sourceKey }) {
      const result = await biz.addExpense({ ...p, sourceKey });
      return { result, events: [event('expense.recorded', result)] };
    },
  },
  send_reminder: {
    kind: 'write', customer: 'required', description: 'Remind one customer about pending payment',
    schema: obj({ customerName: text() }, ['customerName']),
    async run(p, { customerId }) {
      const due = await biz.customerDue(customerId);
      if (!due) throw new biz.ActionError('nothing_due');
      const result = { customerId: String(customerId), customerName: p.customerName, due };
      return { result, events: [event('reminder.requested', result)] };
    },
  },
  remind_all: {
    kind: 'write', description: 'Remind every customer who owes money',
    schema: obj({}),
    async run() {
      const d = await biz.debtors(500);
      if (!d.count) throw new biz.ActionError('nothing_due');
      return {
        result: { count: d.count, total: d.total },
        events: d.list.map((r) => event('reminder.requested', { customerId: r.customerId, customerName: r.name, due: r.due })),
      };
    },
  },
  send_message: {
    kind: 'write', customer: 'required', description: 'Send a short message to a customer (order ready, shop closed...)',
    schema: obj({ customerName: text(), message: text(300) }, ['customerName', 'message']),
    async run(p, { customerId }) {
      const result = { customerId: String(customerId), customerName: p.customerName, message: p.message };
      return { result, events: [event('message.requested', result)] };
    },
  },
  query_sales: {
    kind: 'query', description: 'How much did I sell (today, week, month)',
    schema: obj({ period }), async run(p) { return { result: await biz.sales(p.period || 'today'), events: [] }; },
  },
  query_dues: {
    kind: 'query', customer: 'optional', description: 'Who owes me money, or how much one customer owes',
    schema: obj({ customerName: text() }),
    async run(p, { customerId }) {
      if (customerId) return { result: { customerName: p.customerName, total: await biz.customerDue(customerId) }, events: [] };
      return { result: await biz.debtors(), events: [] };
    },
  },
  query_best_customer: {
    kind: 'query', description: 'Who is my best customer',
    schema: obj({ period }), async run(p) { return { result: await biz.bestCustomers(p.period || 'month'), events: [] }; },
  },
  query_stock: {
    kind: 'query', description: 'How much stock is left, of one item or everything',
    schema: obj({ itemName: text(), alias: text() }), async run(p) { return { result: await biz.stockList(p.itemName, p.alias), events: [] }; },
  },
  query_customer: {
    kind: 'query', customer: 'required', description: 'Show the bills and payments of one customer',
    schema: obj({ customerName: text() }, ['customerName']),
    async run(p, { customerId }) { return { result: await biz.customerHistory(customerId), events: [] }; },
  },
  query_expenses: {
    kind: 'query', description: 'How much did I spend',
    schema: obj({ period }), async run(p) { return { result: await biz.expenses(p.period || 'month'), events: [] }; },
  },
  query_profit: {
    kind: 'query', description: 'Money in versus money out (earnings)',
    schema: obj({ period }),
    async run(p) {
      const s = await biz.sales(p.period || 'month');
      const e = await biz.expenses(p.period || 'month');
      return { result: { period: s.period, sales: s.total, expenses: e.total, total: s.total - e.total }, events: [] };
    },
  },
};
