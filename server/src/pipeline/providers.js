import { config } from '../config.js';
import { ACTIONS } from '../catalogue/actions.js';
import { interpretRules } from './rules.js';
import { findSample } from './samples.js';
import { logger } from '../logger.js';

export class AiError extends Error {}

async function call(url, init, timeout = 120_000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new AiError(`${new URL(url).pathname} returned ${res.status}`);
  return res.json();
}
const json = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

/* ---------- (a) speech to text ---------- */
export async function transcribe({ buffer, filename, language, sampleId }) {
  if (config.ai.mode === 'mock' || sampleId) {
    const sample = findSample(sampleId);
    if (!sample) return { text: '', unclear: true };
    return { text: sample.transcript, unclear: false, confidence: 1 };
  }
  const form = new FormData();
  form.append('file', new Blob([buffer]), filename);
  if (config.ai.mode === 'groq') {
    form.append('model', config.ai.groqSttModel);
    form.append('response_format', 'verbose_json');
    // Saraiki and Punjabi are written in Perso-Arabic script; Urdu decoding gives the closest spelling.
    form.append('language', { skr: 'ur', pa: 'ur' }[language] || language);
    const out = await call('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${config.ai.groqKey}` }, body: form });
    const segments = out.segments || [];
    const avg = segments.reduce((s, x) => s + (x.avg_logprob || 0), 0) / (segments.length || 1);
    return { text: (out.text || '').trim(), confidence: Math.exp(avg), unclear: !out.text?.trim() || avg < -1.2 };
  }
  form.append('language', language);
  const out = await call(`${config.ai.serviceUrl}/transcribe`, { method: 'POST', body: form });
  return { text: out.text, confidence: Math.exp(out.avg_logprob), unclear: !out.text || out.avg_logprob < -1.2 || out.no_speech_prob > 0.8 };
}

/* ---------- (b) translation to English ---------- */
const LANGUAGE_NAMES = { ur: 'Urdu', pa: 'Punjabi', ps: 'Pashto', sd: 'Sindhi', skr: 'Saraiki' };

export async function translate({ text, language, sampleId }) {
  const sample = findSample(sampleId);
  if (sample) return sample.english;
  if (config.ai.mode === 'mock') return text;
  const prompt = `Translate this ${LANGUAGE_NAMES[language]} shopkeeper's speech to English. Keep every number and person name exactly. Reply with the translation only.\n\n${text}`;
  if (config.ai.mode === 'groq') return chat([{ role: 'user', content: prompt }]);
  if (config.ai.translator === 'llm') return chat([{ role: 'user', content: prompt }]);
  const out = await call(`${config.ai.serviceUrl}/translate`, json({ text, language }));
  return out.text;
}

async function chat(messages, schema) {
  if (config.ai.mode === 'groq' || config.ai.interpreter === 'groq') {
    const out = await call('https://api.groq.com/openai/v1/chat/completions', json(
      { model: config.ai.groqLlmModel, temperature: 0, messages, ...(schema && { response_format: { type: 'json_object' } }) },
      { authorization: `Bearer ${config.ai.groqKey}` },
    ));
    return out.choices[0].message.content.trim();
  }
  const out = await call(`${config.ai.ollamaUrl}/api/chat`, json({
    model: config.ai.ollamaModel, messages, stream: false, format: schema, think: false, options: { temperature: 0, num_ctx: 4096 }, keep_alive: '30m',
  }));
  return out.message.content.trim();
}

/* ---------- (c) understanding ---------- */
export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    actions: {
      type: 'array', maxItems: 8,
      items: {
        type: 'object',
        properties: {
          intent: { type: 'string', enum: [...Object.keys(ACTIONS), 'unsupported'] },
          customerName: { type: 'string' }, amount: { type: 'number' }, itemName: { type: 'string' },
          quantity: { type: 'number' }, unitPrice: { type: 'number' }, phone: { type: 'string' },
          message: { type: 'string' }, category: { type: 'string' },
          period: { type: 'string', enum: ['today', 'week', 'month', 'year', 'all'] },
        },
        required: ['intent'],
      },
    },
  },
  required: ['actions'],
};

const SYSTEM = `You convert what a Pakistani shopkeeper said (translated to English) into JSON actions.
Allowed intents:
${Object.entries(ACTIONS).map(([k, a]) => `- ${k}: ${a.description}`).join('\n')}
- unsupported: anything unrelated, impossible, or not in this list
Rules:
1. One object per thing asked, in order. A sentence can hold several.
2. NEVER invent a name, amount, quantity or item. If it was not said, leave the field out.
3. If the speaker corrects themselves ("no, make it 6000"), use only the corrected value.
4. amount is the total money; unitPrice is the price of one unit. Drop titles like Mr.
5. Reply with JSON only: {"actions":[...]}`;

const EXAMPLES = [
  ['Send Ahmed a bill of 5000, no make it 6000, for a fan', [{ intent: 'create_invoice', customerName: 'Ahmed', amount: 6000, itemName: 'fan' }]],
  ['Give Mr. Ahmed 500 rupees off his last bill and tell me who my best customer is this month', [{ intent: 'apply_discount', customerName: 'Ahmed', amount: 500 }, { intent: 'query_best_customer', period: 'month' }]],
  ['Send a bill to Bilal for the chair', [{ intent: 'create_invoice', customerName: 'Bilal', itemName: 'chair' }]],
  ['Book me a train ticket to Lahore', [{ intent: 'unsupported' }]],
];

export async function interpret({ english, previous = [] }) {
  const kind = config.ai.interpreter || (config.ai.mode === 'mock' ? 'rules' : config.ai.mode === 'groq' ? 'groq' : 'ollama');
  if (kind === 'rules') return interpretRules(english, previous);
  const messages = [{ role: 'system', content: SYSTEM }];
  for (const [said, actions] of EXAMPLES) messages.push({ role: 'user', content: said }, { role: 'assistant', content: JSON.stringify({ actions }) });
  messages.push({
    role: 'user',
    content: previous.length
      ? `The request waiting for confirmation is ${JSON.stringify({ actions: previous })}. The shopkeeper now says: "${english}". Return the complete updated list.`
      : english,
  });
  try {
    const parsed = JSON.parse(await chat(messages, OUTPUT_SCHEMA));
    if (!Array.isArray(parsed.actions)) throw new AiError('no actions array');
    return parsed.actions.slice(0, 8);
  } catch (err) {
    logger.warn({ err: err.message }, 'language model failed, using rule interpreter');
    return interpretRules(english, previous);
  }
}
