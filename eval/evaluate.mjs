/**
 * Measures the pipeline. Nothing is simulated: it reports only what the running models produce.
 *   node eval/evaluate.mjs english            understanding stage on the English sentences
 *   node eval/evaluate.mjs urdu-text          translation + understanding on written Urdu
 *   node eval/evaluate.mjs audio              full pipeline on eval/audio/<lang>/<id>.(webm|wav|m4a|ogg|mp3)
 * For word error rate put what was actually said in eval/audio/<lang>/<id>.txt
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.NODE_ENV ||= 'development';
const { interpret, transcribe, translate } = await import('../server/src/pipeline/providers.js');
const { ground, toParams } = await import('../server/src/pipeline/understand.js');
const { soundKey } = await import('../server/src/services/names.js');
const { config } = await import('../server/src/config.js');

const commands = JSON.parse(await fs.readFile(path.join(here, 'commands.json'), 'utf8'));
const mode = process.argv[2] || 'english';

function correct(raw, expect, said) {
  const got = raw.map((a) => ground(a, said));
  if (got.length !== expect.length) return false;
  return expect.every((e, i) => {
    const a = got[i];
    if (a.intent !== e.intent) return false;
    if (e.customerName && soundKey(a.customerName) !== soundKey(e.customerName)) return false;
    const p = toParams(a);
    if (e.missingAmount) return !p.items;
    if (e.intent === 'create_invoice') return p.items?.[0].unitPrice * p.items?.[0].quantity === e.amount;
    return ['amount', 'quantity', 'unitPrice'].every((k) => e[k] === undefined || p[k] === e[k]);
  });
}

export function wer(reference, heard) {
  const words = (s) => s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const r = words(reference), h = words(heard);
  let row = h.map((_, j) => j + 1);
  for (let i = 1; i <= r.length; i++) {
    let diag = i - 1, left = i;
    row = row.map((up, j) => {
      const value = Math.min(up + 1, left + 1, diag + (r[i - 1] === h[j] ? 0 : 1));
      diag = up;
      left = value;
      return value;
    });
  }
  return r.length ? (row.at(-1) ?? r.length) / r.length : 0;
}

async function one(c, language, audioFile) {
  const out = { id: c.id };
  let english = c.english;
  if (audioFile) {
    const heard = await transcribe({ buffer: await fs.readFile(audioFile), filename: path.basename(audioFile), language });
    out.transcript = heard.text;
    const reference = await fs.readFile(audioFile.replace(/\.\w+$/, '.txt'), 'utf8').catch(() => null);
    if (reference) out.wer = wer(reference.trim(), heard.text);
    english = heard.text ? await translate({ text: heard.text, language }) : '';
  } else if (mode === 'urdu-text') english = await translate({ text: c.urdu, language: 'ur' });
  out.english = english;
  const raw = english ? await interpret({ english }) : [];
  out.got = raw;
  out.ok = correct(raw, c.expect, english);
  return out;
}

const groups = [];
if (mode === 'audio') {
  for (const language of await fs.readdir(path.join(here, 'audio')).catch(() => [])) {
    const files = await fs.readdir(path.join(here, 'audio', language));
    const items = commands.map((c) => [c, files.find((f) => new RegExp(`^${c.id}\\.(webm|wav|m4a|ogg|mp3)$`).test(f))]).filter(([, f]) => f);
    if (items.length) groups.push([language, items.map(([c, f]) => [c, path.join(here, 'audio', language, f)])]);
  }
  if (!groups.length) { console.log('No recordings found in eval/audio/<lang>/. See eval/README.md'); process.exit(0); }
} else groups.push([mode, commands.map((c) => [c])]);

const interpreter = config.ai.interpreter || (config.ai.mode === 'mock' ? 'rules' : config.ai.mode === 'groq' ? 'groq' : `ollama ${config.ai.ollamaModel}`);
const report = { mode, interpreter, date: new Date().toISOString(), groups: [] };
for (const [language, items] of groups) {
  const rows = [];
  for (const [c, file] of items) {
    const started = Date.now();
    const row = await one(c, language, file);
    row.seconds = (Date.now() - started) / 1000;
    rows.push(row);
    console.error(`${language} ${row.id} ${row.ok ? 'ok  ' : 'FAIL'} ${row.seconds.toFixed(1)}s ${row.ok ? '' : `${row.english} -> ${JSON.stringify(row.got)}`}`);
  }
  const rated = rows.filter((r) => r.wer !== undefined);
  report.groups.push({
    language, total: rows.length, correct: rows.filter((r) => r.ok).length,
    wer: rated.length ? rated.reduce((s, r) => s + r.wer, 0) / rated.length : null,
    seconds: rows.reduce((s, r) => s + r.seconds, 0) / rows.length, rows,
  });
}
await fs.mkdir(path.join(here, 'results'), { recursive: true });
await fs.writeFile(path.join(here, 'results', `${mode}-${interpreter.split(' ')[0]}.json`), JSON.stringify(report, null, 2));
console.log(`\nInterpreter: ${interpreter}`);
console.log('| Set | Commands | Understood correctly | Accuracy | WER | Avg seconds |');
console.log('|---|---|---|---|---|---|');
for (const g of report.groups) console.log(`| ${g.language} | ${g.total} | ${g.correct} | ${Math.round((g.correct / g.total) * 100)}% | ${g.wer === null ? '-' : `${Math.round(g.wer * 100)}%`} | ${g.seconds.toFixed(1)} |`);
