import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { billFallback } from '../src/pipeline/understand.js';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { extractNumbers, normalizeNumbers } from '../src/pipeline/numbers.js';
import { interpretRules } from '../src/pipeline/rules.js';
import { buildActions, ground, toRaw } from '../src/pipeline/understand.js';
import { validateAction } from '../src/catalogue/validate.js';
import { ACTIONS } from '../src/catalogue/actions.js';
import { matchCustomers } from '../src/services/names.js';
import { normalizePhone } from '../src/phone.js';
import { sniffAudio } from '../src/services/commands.js';
import { maskPhone, scrub } from '../src/logger.js';
import { runWithContext } from '../src/context.js';
import { Customer, Invoice } from '../src/models/index.js';

describe('numbers and phones', () => {
  it('reads spoken amounts', () => {
    expect(extractNumbers('twelve thousand rupees')).toEqual([12000]);
    expect(extractNumbers('Rs. 12,000 and five hundred')).toEqual([12000, 500]);
    expect(extractNumbers('1.5 lakh')).toEqual([150000]);
    expect(extractNumbers('50 packets at 400 each')).toEqual([50, 400]);
    expect(normalizeNumbers('phone 0300-1234567')).toContain('03001234567');
  });
  it('normalises Pakistani mobile numbers', () => {
    for (const p of ['0300-1234567', '+92 300 1234567', '923001234567', '3001234567']) expect(normalizePhone(p)).toBe('+923001234567');
    expect(normalizePhone('12345')).toBeNull();
  });
  it('masks phone numbers in logs', () => {
    expect(maskPhone('+923001234567')).toBe('**********567');
    expect(scrub('call 0300-1234567 now')).not.toContain('1234');
  });
});

describe('rule interpreter', () => {
  const intents = (t) => interpretRules(t).map((a) => a.intent);
  it.each([
    ['Send an invoice of Rs. 5,000 to Mr. Ahmed for the product he bought.', ['create_invoice']],
    ['Mr. Ahmed has paid Rs. 2,000 today.', ['record_payment']],
    ['Add 50 packets of tea at Rs. 400 each.', ['add_stock']],
    ['Remind Mr. Bilal about his pending payment.', ['send_reminder']],
    ['How much did I sell today? Who still owes me money?', ['query_sales', 'query_dues']],
    ['Add a new customer, Sana, phone number 0300-1234567.', ['create_customer']],
    ['Give Mr. Ahmed Rs. 500 off his last bill, and tell me who my best customer is this month.', ['apply_discount', 'query_best_customer']],
    ['Remind everyone who has not paid', ['remind_all']],
    ['I paid 3000 for electricity', ['record_expense']],
    ['Tell Sana that her suit is ready', ['send_message']],
    ['What will the weather be tomorrow?', ['unsupported']],
  ])('%s', (text, expected) => expect(intents(text)).toEqual(expected));

  it('applies a self-correction', () => {
    expect(interpretRules('Send a bill of 5000 to Ahmed, no, make it 6,000')[0]).toMatchObject({ amount: 6000, customerName: 'Ahmed' });
  });
  it('handles a correction and a currency inside one sentence', () => {
    expect(interpretRules('Send Ahmed a bill of 5000, no, make it 6000.')).toEqual([{ intent: 'create_invoice', customerName: 'Ahmed', amount: 6000 }]);
    expect(interpretRules('Give Mr. Ahmed Rs. 500 off his last bill')[0]).toMatchObject({ customerName: 'Ahmed', amount: 500 });
  });
  it('merges a follow-up into the waiting request', () => {
    const first = interpretRules('Send a bill to Ahmed for the fan');
    expect(interpretRules('3000 rupees', first)[0]).toMatchObject({ intent: 'create_invoice', customerName: 'Ahmed', amount: 3000 });
    expect(interpretRules('no, make it 3500', interpretRules('Send Ahmed a bill of 3000'))[0].amount).toBe(3500);
  });
});

describe('validation and grounding', () => {
  it('rejects unknown actions and extra or missing fields', () => {
    expect(validateAction('drop_database', {}).unknown).toBe(true);
    expect(validateAction('record_payment', { customerName: 'A' }).missing).toEqual(['amount']);
    expect(validateAction('record_payment', { customerName: 'A', amount: -5 }).ok).toBe(false);
    expect(validateAction('record_payment', { customerName: 'A', amount: 5, admin: true }).ok).toBe(false);
  });
  it('every catalogue action has a strict schema', () => {
    for (const a of Object.values(ACTIONS)) expect(a.schema.additionalProperties).toBe(false);
  });
  it('drops values the owner never said', () => {
    const g = ground({ intent: 'record_payment', customerName: 'Bilal', amount: 9999 }, 'Ahmed paid something');
    expect(g.amount).toBeUndefined();
    expect(g.customerName).toBeUndefined();
  });
  it('asks which Ahmed, and asks for a missing amount', () => {
    const customers = [{ _id: '1', name: 'Ahmed Khan' }, { _id: '2', name: 'Ahmad Ali' }];
    expect(matchCustomers('Ahmed', customers)).toHaveLength(2);
    expect(buildActions([{ intent: 'record_payment', customerName: 'Ahmed', amount: 100 }], 'Ahmed paid 100', customers).status).toBe('needs_choice');
    expect(buildActions([{ intent: 'record_payment', customerName: 'Ahmed' }], 'Ahmed paid', customers).status).toBe('needs_info');
  });
  it('suggests, but never picks, a similar-sounding customer', () => {
    const { actions, status } = buildActions([{ intent: 'send_reminder', customerName: 'Balal' }], 'Remind Balal', [{ _id: '1', name: 'Bilal' }, { _id: '2', name: 'Sana' }]);
    expect(status).toBe('needs_choice');
    expect(actions[0].options.map((o) => o.name)).toEqual(['Bilal']);
  });
  it('round-trips stored actions for corrections', () => {
    const { actions } = buildActions([{ intent: 'create_invoice', customerName: 'Ali', amount: 500, itemName: 'fan' }], 'Ali fan 500', []);
    expect(toRaw(actions)[0]).toMatchObject({ customerName: 'Ali', amount: 500, itemName: 'fan' });
  });
  it('checks real audio content', () => {
    expect(sniffAudio(Buffer.from('<script>alert(1)</script>'))).toBeNull();
    expect(sniffAudio(Buffer.from('1a45dfa3000000000000000000000000', 'hex'))).toBe('audio/webm');
  });
});

describe('tenant plugin', () => {
  let mongo;
  const A = new mongoose.Types.ObjectId().toString();
  const B = new mongoose.Types.ObjectId().toString();
  beforeAll(async () => {
    const external = process.env.TEST_MONGO_URL;
    mongo = external ? null : await MongoMemoryServer.create();
    await mongoose.connect(external ? external.replace('/awaaz_test', '/awaaz_unit') : mongo.getUri('unit'));
    if (external) await mongoose.connection.db.dropDatabase();
  });
  afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });

  it('fails closed with no tenant context', async () => {
    await expect(Customer.find({})).rejects.toThrow(/tenant/i);
    await expect(Customer.create({ name: 'x', nameKey: 'x' })).rejects.toThrow(/tenant/i);
    await expect(Invoice.aggregate([{ $match: {} }])).rejects.toThrow(/tenant/i);
  });
  it('scopes reads, updates, deletes and aggregates', async () => {
    const mine = await runWithContext({ tenantId: A }, () => Customer.create({ name: 'Ahmed', nameKey: 'ahmed' }));
    await runWithContext({ tenantId: B }, async () => {
      expect(await Customer.find({})).toHaveLength(0);
      expect(await Customer.findById(mine._id)).toBeNull();
      expect((await Customer.updateOne({ _id: mine._id }, { name: 'hacked' })).matchedCount).toBe(0);
      expect((await Customer.deleteMany({})).deletedCount).toBe(0);
      expect(await Customer.aggregate([{ $match: {} }])).toHaveLength(0);
      await expect(Customer.find({ tenantId: A })).rejects.toThrow(/Cross-tenant/);
    });
  });
});

describe('bill fallback for garbled translations', () => {
  const none = [{ intent: 'unsupported' }];
  const summons = 'I sent a summons of fifty thousand rupees. Make a bill.';
  it('keeps a clear "make a bill" with one amount', () => {
    expect(billFallback(none, summons, 'پچاس ہزار روپے کا سمان بھیجا ہے بل بنا دو')).toEqual([{ intent: 'create_invoice', amount: 50000 }]);
  });
  it('stays out of everything else', () => {
    for (const english of ['What will the weather be like tomorrow?', 'Make a bill.', 'Make a bill of 500 or 600', 'Send the electricity bill of 3000']) {
      expect(billFallback(none, english, '')).toBe(none);
    }
    const understood = [{ intent: 'record_payment', amount: 5 }];
    expect(billFallback(understood, summons, '')).toBe(understood);
  });
});

describe('spoken item names', async () => {
  const { spokenItemName, useSpokenItemNames } = await import('../src/pipeline/itemNames.js');
  it('picks the item out of an Urdu stock sentence', () => {
    expect(spokenItemName('چائے کے پچاس پیکٹ آئے ہیں، چار سو روپے والے')).toBe('چائے');
    expect(spokenItemName('سٹاک میں بیس کلو چینی ڈال دو، ایک سو ساٹھ روپے کلو')).toBe('چینی');
    expect(spokenItemName('پانچ پیکٹ چائے خراب ہو گئی، سٹاک سے نکال دو')).toBe('چائے');
    expect(spokenItemName('چینی کی قیمت 180 روپے کر دو')).toBe('چینی');
    expect(spokenItemName('دھاگے کی سو ریلیں آئی ہیں، 25 روپے والی')).toBe('دھاگے');
    expect(spokenItemName('چائے کتنی بچی ہے؟')).toBe('چائے');
  });
  it('gives up when unsure or not Urdu', () => {
    expect(spokenItemName('Add 50 packets of tea')).toBe(null);
    expect(spokenItemName('چائے کے دس پیکٹ اور چینی کے پانچ کلو آئے')).toBe(null); // two items
    expect(spokenItemName('سٹاک میں کیا ہے')).toBe(null);
  });
  it('keeps the English name as the alias of one stock action only', () => {
    const one = [{ intent: 'add_stock', params: { itemName: 'sugar', quantity: 20 } }];
    expect(useSpokenItemNames(one, 'سٹاک میں بیس کلو چینی ڈال دو')[0].params).toEqual({ itemName: 'چینی', alias: 'sugar', quantity: 20 });
    const two = [...one, { intent: 'record_expense', params: { amount: 5 } }];
    expect(useSpokenItemNames(two, 'سٹاک میں بیس کلو چینی ڈال دو')).toBe(two);
    expect(validateAction('add_stock', { itemName: 'چینی', alias: 'sugar', quantity: 20 }).ok).toBe(true);
  });
});
