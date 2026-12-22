/**
 * Deterministic interpreter for English text. It needs no GPU or internet, so it is used
 * in mock mode, in tests, and as the fallback when the language model is unreachable.
 */
import { normalizeNumbers, extractPhone, PHONE_RE } from './numbers.js';

const STOP = new Set(('a an the i me my mr mrs ms miss sir sahib send make create add new record remind reminder give gave tell show ' +
  'how much many who what which did do does is are was were has have had of to for from at in on and or but no not yes please ' +
  'today yesterday week month year rs rupees rupee bill invoice payment pay paid customer customers phone number stock ' +
  'cancel delete remove change set price update message inform everyone everybody all also then sorry actually it that this ' +
  'he she they his her their him them product goods items item money pending last best top total sales sale sold sell spent ' +
  'expense expenses profit owes owe due received take save register called named name can could you we our each off discount ' +
  'electricity rent salary transport tea sugar rice flour oil left remaining account history bills with').split(' '));

export function findName(clause) {
  const honorific = clause.match(/\b(?:Mr|Mrs|Ms|Miss|mr|mrs)\.?\s+([A-Za-z][a-z']+(?:\s+(?!Rs\b)[A-Z][a-z']+)?)/);
  if (honorific && !STOP.has(honorific[1].toLowerCase())) return honorific[1];
  for (const m of clause.matchAll(/\b[A-Z][a-z']+(?:\s+[A-Z][a-z']+)*/g)) {
    const words = m[0].split(/\s+/).filter((w) => !STOP.has(w.toLowerCase()));
    if (words.length) return words.join(' ');
  }
  const after = clause.match(/\b(?:remind|to|from|of|customer|does)\s+([a-z][a-z']+)/i);
  return after && !STOP.has(after[1].toLowerCase()) ? after[1].replace(/^./, (c) => c.toUpperCase()) : undefined;
}

const periodOf = (c) => (/\btoday|\bdaily/i.test(c) ? 'today' : /week/i.test(c) ? 'week' : /month/i.test(c) ? 'month' : /year/i.test(c) ? 'year' : undefined);
const firstAmount = (c) => {
  const t = c.replace(PHONE_RE, ' ');
  const m = t.match(/(?:rs\.?|pkr|rupees)\s*(\d+(?:\.\d+)?)/i) || t.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : undefined;
};
const tidy = (s) => s?.replace(/\b(rs\.?|rupees)\s*\d+|\b(he|she|they)\b.*$|\bbought\b.*$|\beach\b|[.?!,]+$/gi, ' ').replace(/^\s*(the|a|an|some)\s+/i, '').replace(/\s+/g, ' ').trim() || undefined;
const EXPENSE = /\b(electricity|rent|salary|salaries|wages|transport|petrol|gas|water|internet|repair|labour|labor|food|fare)\b/i;
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

function parseClause(c) {
  const a = (intent, fields = {}) => clean({ intent, ...fields });
  const has = (re) => re.test(c);
  const name = findName(c);
  const amount = firstAmount(c);
  let m;

  if (has(/\bremind\b.*\b(everyone|everybody|all)\b/i)) return a('remind_all');
  if ((m = c.match(/\b(?:tell|message|inform)\s+(?!me\b)(.+?)\s+that\s+(.+)/i))) return a('send_message', { customerName: findName(m[1]) || tidy(m[1]), message: tidy(m[2]) });
  if (has(/\bremind/i)) return a('send_reminder', { customerName: name });
  if (has(/\b(add|save|register|create)\b.*\bcustomer\b|\bnew customer\b/i) && !has(/\b(invoice|bill)\b/i)) {
    return a('create_customer', { customerName: name, phone: extractPhone(c) });
  }
  if (has(/\b(best|top|biggest)\b.*\bcustomer|who\b.*\b(buys|bought)\b.*\bmost/i)) return a('query_best_customer', { period: periodOf(c) });
  if (has(/who\b.*\b(owes?|pending|not paid|money)|how much\b.*\b(owes?|pending|due|udhaar)|pending (payments?|dues)\b/i)) {
    return a('query_dues', { customerName: has(/who\b/i) ? undefined : name });
  }
  if (has(/\bprofit\b|how much\b.*\b(earn|made)\b/i)) return a('query_profit', { period: periodOf(c) });
  if (has(/how much\b.*\b(spent|spend|expense)|\b(show|total)\b.*\bexpense/i)) return a('query_expenses', { period: periodOf(c) });
  if (has(/how much\b.*\b(sell|sold|sales?)\b|\b(today'?s|my) sales\b/i)) return a('query_sales', { period: periodOf(c) });
  if ((m = c.match(/how (?:many|much)\s+(.*?)\s*(?:do i have|are (?:left|remaining|in stock)|is (?:left|remaining|in stock)|left|in stock)/i))) {
    return a('query_stock', { itemName: tidy(m[1].replace(/\b(packets?|boxes|bags|pieces|bottles) of\b/i, '')) });
  }
  if (has(/\b(show|check)\b.*\bstock\b/i)) return a('query_stock');
  if (has(/\b(show|tell|check)\b.*\b(bills|history|account|record)\b/i)) return a('query_customer', { customerName: name });
  if (has(/\b(cancel|delete)\b.*\b(bill|invoice)\b/i)) return a('cancel_invoice', { customerName: name });
  if (has(/\bdiscount\b|\boff\b|\breduce\b.*\bbill/i)) return a('apply_discount', { customerName: name, amount });
  if ((m = c.match(/price of\s+(.+?)\s+(?:is now|is|to|now)\s+(?:rs\.?\s*)?(\d+)/i))) return a('set_price', { itemName: tidy(m[1]), unitPrice: Number(m[2]) });
  if (has(/\b(invoice|bill)\b/i) && !has(/\b(electricity|gas|water|internet) bill/i)) {
    const item = c.match(/\bfor\s+(?!rs\b|\d)(?!(?:mr|mrs)\b)(.+)$/i)?.[1];
    let itemName = tidy(item);
    if (itemName && name && itemName.toLowerCase().includes(name.toLowerCase())) itemName = undefined;
    const each = c.match(/(\d+)\s+([a-z ]+?)\s+(?:at|@)\s+(?:rs\.?\s*)?(\d+)/i);
    if (each) return a('create_invoice', { customerName: name, itemName: tidy(each[2]), quantity: Number(each[1]), unitPrice: Number(each[3]) });
    return a('create_invoice', { customerName: name, amount, itemName });
  }
  if (has(/\b(spent|expense)\b/i) || (has(/\bpaid\b/i) && EXPENSE.test(c))) return a('record_expense', { amount, category: c.match(EXPENSE)?.[1].toLowerCase() });
  if (has(/\b(remove|damaged|broken|expired|spoil|spoiled|threw)\b/i)) {
    m = c.match(/(\d+)\s+(?:(?:packets?|boxes|bags|pieces|bottles|kilos?|kg)\s+of\s+)?([a-z][a-z ]*?)(?=\s+(?:from|are|is|was|were|got|damaged|broken|expired)\b|[.?!]|$)/i);
    return a('remove_stock', { quantity: m && Number(m[1]), itemName: tidy(m?.[2]) });
  }
  if ((m = c.match(/\b(?:add|received|arrived|got|bought|stock)\b[^\d]*?(\d+)\s+(?:(?:new )?(?:packets?|boxes|bags|pieces|bottles|cartons?|kilos?|kg|dozen|metres?|meters?)\s+(?:of\s+)?)?([a-z][a-z ]*?)(?=\s+(?:at|for|@|to|in)\b|[.?!,]|$)(?:.*?\b(?:at|for|@)\s+(?:rs\.?\s*)?(\d+))?/i))
      && !has(/\b(rupees|rs)\b.*\bfrom\b|\bpaid\b/i) && !/^(rupees|rs)\b/i.test(m[2])) {
    return a('add_stock', { quantity: Number(m[1]), itemName: tidy(m[2]), unitPrice: m[3] && Number(m[3]) });
  }
  if (has(/\b(paid|pays|gave|given|received|deposited|returned|payment)\b/i)) return a('record_payment', { customerName: name, amount });
  if (has(/\b(sold|bought|on credit|udhaar)\b/i) && amount) return a('create_invoice', { customerName: name, amount });
  return null;
}

const CORRECTION = /\b(?:no|sorry|actually|i mean|wait)\b[\s,]+(?:no[\s,]+)?(?:make (?:it|that)\s+|it is\s+|it's\s+)?(?:rs\.?\s*)?(\d+)/i;

const INLINE_CORRECTION = /(\d+(?:\.\d+)?)([^\d!?]*?)[,.]?\s*\b(?:no|sorry|actually|i mean|wait)\b[\s,]+(?:no[\s,]+)?(?:make (?:it|that)\s+|it is\s+|it's\s+)?(?:rs\.?\s*)?(\d+(?:\.\d+)?)/gi;

const applyNumber = (action, n) => {
  if (!action) return;
  const key = ['amount', 'unitPrice', 'quantity'].find((k) => action[k] !== undefined);
  action[key || (action.intent.includes('stock') ? 'quantity' : 'amount')] = n;
};

export function interpretRules(english, previous = []) {
  // "5000 for a fan, no, make it 6000" -> "6000 for a fan"
  const text = normalizeNumbers(english).replace(INLINE_CORRECTION, '$3$2');
  const clauses = text
    .split(/(?<!\b(?:mr|mrs|ms|rs))[.;!?]+\s*|,?\s+\b(?:and then|and also|also|then)\b\s+|,?\s+and\s+(?=(?:tell|send|remind|add|record|show|how|who|give|make|create|cancel|remove)\b)/i)
    .map((s) => s.trim()).filter(Boolean);
  const actions = previous.map((p) => ({ ...p }));
  const fresh = [];
  let leftover = '';
  for (const clause of clauses) {
    const fix = clause.match(CORRECTION) || clause.match(/^make (?:it|that)\s+(?:rs\.?\s*)?(\d+)/i);
    const parsed = fix && !/\b(invoice|bill to|paid|add|remind)\b/i.test(clause) ? null : parseClause(clause);
    if (parsed) fresh.push(parsed);
    else if (fix) applyNumber(fresh.at(-1) || actions.at(-1), Number(fix[1]));
    else leftover += ` ${clause}`;
  }
  if (previous.length && !fresh.length) {
    // A follow-up that only supplies the missing detail.
    const target = actions.find((x) => x.intent !== 'unsupported');
    const n = firstAmount(leftover);
    const name = findName(leftover.replace(/^\s*(it'?s|the name is|name is|to|for)\s+/i, ''));
    if (target && n !== undefined && !CORRECTION.test(text)) applyNumber(target, n);
    if (target && name && !target.customerName) target.customerName = name;
    return actions;
  }
  const result = [...actions.filter((a) => !fresh.some((f) => f.intent === a.intent)), ...fresh];
  return result.length ? result : [{ intent: 'unsupported' }];
}
