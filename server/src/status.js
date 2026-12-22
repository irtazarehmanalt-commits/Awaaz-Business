// Plain, readable start-up report for the terminal: which parts are running and which are not.
// The structured JSON logs stay as they are; this is only for the person watching the console.
import mongoose from 'mongoose';
import { config } from './config.js';
import { cacheUp } from './services/summary.js';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = (s) => paint(32, s), red = (s) => paint(31, s), yellow = (s) => paint(33, s), dim = (s) => paint(2, s), bold = (s) => paint(1, s);

const ok = (name, text) => console.log(`  ${green('✔')} ${name.padEnd(14)} ${green('running')}  ${dim(text)}`);
const off = (name, text) => console.log(`  ${dim('–')} ${name.padEnd(14)} ${dim('off')}      ${dim(text)}`);
const bad = (name, text) => console.log(`  ${red('✘')} ${name.padEnd(14)} ${red('not running')}  ${dim(text)}`);
const wait = (name, text) => console.log(`  ${yellow('…')} ${name.padEnd(14)} ${yellow('waiting')}  ${dim(text)}`);

const stamp = () => dim(new Date().toLocaleTimeString());
const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };

async function reachable(url) {
  try { return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; }
}

export async function printStatus({ port, bus }) {
  // Give Redis and Kafka a few seconds to connect, so the first report is not all "waiting".
  for (let i = 0; i < 20; i++) {
    if ((config.bus === 'memory' || bus.healthy()) && (!config.redisUrl || cacheUp())) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const line = dim('─'.repeat(58));
  console.log(`\n${line}\n  ${bold('Awaaz Business')}  ${dim('server started')}\n${line}`);
  ok('Web + API', `http://localhost:${port}`);
  mongoose.connection.readyState === 1 ? ok('MongoDB', mongoose.connection.host + '/' + mongoose.connection.name) : bad('MongoDB', '');

  const kafka = config.bus !== 'memory';
  let kafkaWas = kafka ? bus.healthy() : null, redisWas = config.redisUrl ? cacheUp() : null;
  if (!kafka) off('Kafka', 'BUS=memory: events stay inside this server');
  else if (kafkaWas) ok('Kafka', config.kafkaBrokers.join(','));
  else wait('Kafka', `connecting to ${config.kafkaBrokers.join(',')}`);

  if (!config.redisUrl) off('Redis', 'REDIS_URL is empty: no cache');
  else if (redisWas) ok('Redis', hostOf(config.redisUrl));
  else wait('Redis', `connecting to ${hostOf(config.redisUrl)}`);

  const ai = config.ai;
  if (ai.mode === 'mock') off('AI', 'AI_MODE=mock: sample sentences only');
  else if (ai.mode === 'groq') (ai.groqKey ? ok('AI (Groq)', 'cloud speech + understanding') : bad('AI (Groq)', 'GROQ_API_KEY is missing'));
  else {
    const [speech, ollama] = await Promise.all([reachable(`${ai.serviceUrl}/health`), reachable(`${ai.ollamaUrl}/api/tags`)]);
    speech ? ok('Speech (AI)', ai.serviceUrl) : bad('Speech (AI)', `${ai.serviceUrl}  start: ai\\.venv\\Scripts\\uvicorn main:app --port 8000`);
    ollama ? ok('Ollama', `${ai.ollamaUrl}  model ${ai.ollamaModel}`) : bad('Ollama', `${ai.ollamaUrl}  start the Ollama app`);
  }
  console.log(`${line}\n  Open ${bold(`http://localhost:${port}`)}   ${dim('login codes print here as >>> OTP')}\n${line}\n`);

  // Kafka and Redis connect in the background; report every change, so a drop is seen at once.
  const timer = setInterval(() => {
    if (kafka && bus.healthy() !== kafkaWas) {
      kafkaWas = bus.healthy();
      console.log(`  ${stamp()} ${kafkaWas ? `${green('✔')} Kafka ${green('running')}  ${dim('all consumers joined')}` : `${red('✘')} Kafka ${red('stopped')}  ${dim('voice commands paused, retrying')}`}`);
    }
    if (config.redisUrl && cacheUp() !== redisWas) {
      redisWas = cacheUp();
      console.log(`  ${stamp()} ${redisWas ? `${green('✔')} Redis ${green('running')}` : `${red('✘')} Redis ${red('stopped')}  ${dim('reading from MongoDB instead')}`}`);
    }
  }, 2000);
  timer.unref();

  // Still not connected after a while: say so plainly, with what to do.
  setTimeout(() => {
    const hint = dim('start Docker Desktop, then run "npm start" from the project folder');
    if (kafka && !bus.healthy()) {
      const p = bus.progress?.() || {};
      if (p.connected) console.log(`  ${stamp()} ${yellow('…')} Kafka ${yellow('connected')}  ${dim(`consumers joined ${p.joined}/${p.expected}; the rest can take up to 2 minutes after a restart`)}`);
      else console.log(`  ${stamp()} ${red('✘')} Kafka ${red('not running')}  ${dim('voice commands will fail until it is up;')} ${hint}`);
    }
    if (config.redisUrl && !cacheUp()) console.log(`  ${stamp()} ${red('✘')} Redis ${red('not running')}  ${dim('app works without it (no cache);')} ${hint}`);
  }, 15_000).unref();
}
