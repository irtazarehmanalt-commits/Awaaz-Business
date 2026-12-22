import Ajv from 'ajv';
import { ACTIONS } from './actions.js';

const ajv = new Ajv({ allErrors: true, strict: true });
const validators = Object.fromEntries(Object.entries(ACTIONS).map(([name, a]) => [name, ajv.compile(a.schema)]));

/** Returns { ok, missing } - "missing" lists the parameters the owner still has to say. */
export function validateAction(intent, params) {
  const validate = Object.hasOwn(validators, intent) ? validators[intent] : null;
  if (!validate) return { ok: false, unknown: true, missing: [] };
  if (validate(params)) return { ok: true, missing: [] };
  const missing = new Set();
  for (const e of validate.errors) {
    const path = e.instancePath.split('/').filter(Boolean);
    const field = e.keyword === 'required' ? e.params.missingProperty : path.at(-1) || e.params.additionalProperty;
    // Line-item problems are reported as the money or quantity the owner needs to say.
    missing.add(field === 'items' || field === 'unitPrice' ? (path[0] === 'items' || field === 'items' ? 'amount' : 'unitPrice') : field);
  }
  return { ok: false, missing: [...missing] };
}
