import { ACTIONS } from '../catalogue/actions.js';
import { validateAction } from '../catalogue/validate.js';
import { matchCustomers, similarCustomers, nameKey, soundKey, cleanName } from '../services/names.js';
import { extractNumbers, normalizeNumbers, extractPhone } from './numbers.js';
import { normalizePhone } from '../phone.js';

/**
 * Grounding guard: a value the owner never said is removed, so the system asks instead of guessing.
 */
export function ground(raw, said) {
  const numbers = new Set(extractNumbers(said));
  const words = new Set(soundKey(normalizeNumbers(said)).split(/[\s'-]+/));
  const out = { ...raw };
  for (const key of ['amount', 'unitPrice', 'quantity']) {
    if (out[key] === undefined) continue;
    out[key] = Number(out[key]);
    if (!numbers.has(out[key]) && !(key === 'quantity' && out[key] === 1)) delete out[key];
  }
  if (out.customerName) {
    const name = cleanName(out.customerName);
    if (name && soundKey(name).split(' ').every((w) => words.has(w) || words.has(`${w}s`))) out.customerName = name;
    else delete out.customerName;
  }
  if (out.phone) {
    const phone = normalizePhone(out.phone);
    if (phone && phone === normalizePhone(extractPhone(said))) out.phone = phone;
    else delete out.phone;
  }
  return out;
}

/** Turns the flat model output into the exact parameters of the catalogue schema. */
export function toParams(a) {
  const pick = (...keys) => Object.fromEntries(keys.filter((k) => a[k] !== undefined && a[k] !== '').map((k) => [k, a[k]]));
  switch (a.intent) {
    case 'create_customer': return { ...(a.customerName && { name: a.customerName }), ...pick('phone') };
    case 'create_invoice': {
      const name = String(a.itemName || 'goods').slice(0, 80);
      let line;
      if (a.unitPrice) line = { name, quantity: a.quantity || 1, unitPrice: a.unitPrice };
      else if (a.amount) line = { name: a.quantity > 1 ? `${a.quantity} x ${name}` : name, quantity: 1, unitPrice: a.amount };
      return { ...pick('customerName'), ...(line && { items: [line] }) };
    }
    case 'set_price': return { ...pick('itemName'), ...((a.unitPrice || a.amount) && { unitPrice: a.unitPrice || a.amount }) };
    case 'add_stock': return pick('itemName', 'quantity', 'unitPrice');
    case 'remove_stock': return pick('itemName', 'quantity');
    case 'record_expense': return pick('amount', 'category');
    case 'record_payment':
    case 'apply_discount': return pick('customerName', 'amount');
    case 'send_message': return pick('customerName', 'message');
    case 'query_stock': return pick('itemName');
    case 'query_dues':
    case 'send_reminder':
    case 'cancel_invoice':
    case 'query_customer': return pick('customerName');
    case 'query_sales':
    case 'query_expenses':
    case 'query_profit':
    case 'query_best_customer': return pick('period');
    default: return {};
  }
}

const hint = (c) => ({ id: String(c._id), name: c.name, phoneHint: c.phone ? c.phone.slice(-4) : '' });

export function statusOf(actions) {
  const real = actions.filter((a) => a.intent !== 'unsupported');
  if (!real.length) return 'unsupported';
  if (real.some((a) => a.missing.length)) return 'needs_info';
  if (real.some((a) => a.needs === 'customer')) return 'needs_choice';
  return 'ready';
}

/**
 * Translation can garble a sentence so badly that the model gives up ("saaman", goods, became "summons").
 * In a customer's chat, a plain "make a bill" with one amount is still clear. The owner confirms it anyway.
 */
export function billFallback(raw, english, original = '') {
  if (raw.some((a) => a.intent !== 'unsupported')) return raw;
  const asked = /\b(make|send|create|prepare|write)\b[^.?!]*\b(bill|invoice)\b/i.test(english) || /(^|\s)بل\s+(بنا|بھیج|لکھ|گھل)/.test(original);
  const utility = /electricity|\bgas\b|water|internet|بجلی|گیس|پانی/i.test(`${english} ${original}`);
  const amounts = extractNumbers(english);
  return asked && !utility && amounts.length === 1 ? [{ intent: 'create_invoice', amount: amounts[0] }] : raw;
}

/**
 * (d) validate against the strict schema, then resolve customer names.
 * Inside a customer's chat (`chat`) that customer is meant, whatever name was (mis)heard.
 */
export function buildActions(rawActions, said, customers, chat) {
  const adding = new Set();
  const actions = rawActions.map((raw) => {
    if (!raw || !Object.hasOwn(ACTIONS, raw.intent)) return { intent: 'unsupported', params: {}, missing: [] };
    const heard = ground(raw, said); // kept so a later correction loses nothing
    const def = ACTIONS[raw.intent];
    const inChat = Boolean(chat && def.customer);
    if (inChat) heard.customerName = chat.name;
    const params = toParams(heard);
    const { missing } = validateAction(raw.intent, params);
    const action = { intent: raw.intent, kind: def.kind, params, missing, heard, customer: null, options: [], needs: null };
    if (raw.intent === 'create_customer' && params.name) adding.add(nameKey(params.name));
    if (inChat) action.customer = { id: String(chat._id), name: chat.name };
    else if (def.customer && params.customerName) {
      if (adding.has(nameKey(params.customerName))) action.customer = { id: null, name: params.customerName, new: true };
      else {
        const found = matchCustomers(params.customerName, customers);
        if (found.length === 1) {
          action.customer = { id: String(found[0]._id), name: found[0].name };
          action.params.customerName = found[0].name;
        } else {
          action.needs = 'customer';
          action.options = (found.length ? found : similarCustomers(params.customerName, customers)).map(hint);
        }
      }
    }
    return action;
  });
  return { actions, status: statusOf(actions) };
}

/** The stored request in model-output form, so a spoken correction can be merged into it. */
export const toRaw = (actions) => actions.filter((a) => a.intent !== 'unsupported' && a.heard)
  .map((a) => ({ ...a.heard, ...(a.customer?.name && { customerName: a.customer.name }) }));
