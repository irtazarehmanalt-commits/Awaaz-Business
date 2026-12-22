// Generates editable Draw.io files and matching PNGs from one description, so they never drift apart.
//   node docs/diagrams/build.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../e2e/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const out = (f) => fileURLToPath(new URL(f, import.meta.url));

const C = { web: ['#e6fcf5', '#0ca678'], api: ['#e7f5ff', '#1c7ed6'], bus: ['#fff4e6', '#e8590c'], data: ['#f3f0ff', '#7048e8'], ai: ['#fff9db', '#f08c00'], plain: ['#ffffff', '#495057'], sec: ['#fff0f6', '#c2255c'], label: ['none', 'none'], badge: ['#212529', '#212529'] };
const box = (id, label, x, y, w, h, kind = 'plain', extra = {}) => ({ id, label, x, y, w, h, kind, ...extra });
const link = (from, to, label = '', extra = {}) => ({ from, to, label, ...extra });

function sequence(actors, messages, gap = 165) {
  const top = 20, step = 38;
  const nodes = actors.map(([id, label, kind], i) => box(id, label, 20 + i * gap, top, gap - 30, 48, kind));
  const height = top + 80 + messages.length * step;
  const x = (id) => 20 + actors.findIndex((a) => a[0] === id) * gap + (gap - 30) / 2;
  const edges = actors.map(([id]) => ({ points: [[x(id), top + 48], [x(id), height]], dashed: true, noArrow: true, label: '' }));
  messages.forEach(([from, to, label, dashed], i) => {
    const y = top + 88 + i * step;
    edges.push({ points: from === to ? [[x(from), y - 8], [x(from) + 45, y - 8], [x(from) + 45, y + 8], [x(from), y + 8]] : [[x(from), y], [x(to), y]], label, dashed, self: from === to });
  });
  return { nodes, edges };
}

const L = (id, label, x, y, w, h = 30, align) => box(id, label, x, y, w, h, 'label', align ? { align } : {});
const path = (points, extra = {}) => ({ points, label: '', ...extra });

const diagrams = {
  // ---------------------------------------------------------------- the whole system, with every protocol and port
  architecture: {
    nodes: [
      // clients
      box('owner', 'Owner browser\n(desktop or phone)\nReact 19 SPA, Urdu RTL\nMediaRecorder: Opus/WebM\nsocket.io-client', 20, 90, 200, 150, 'web'),
      box('peer', 'Contact / other shop\nsame SPA, same\nphone-number login', 20, 300, 200, 80, 'web'),
      box('admin', 'Platform admin\n/?as=admin\n(ADMIN_PHONES only)', 20, 430, 200, 70, 'web'),
      box('prom', 'Monitoring (optional)\nPrometheus scrape\nGET /metrics', 20, 560, 200, 70, 'plain'),
      // the Node.js process
      box('node', 'Node.js 24 process  ·  port 4000  ·  API + Kafka consumers in one process', 330, 30, 570, 860, 'plain', { container: true }),
      box('http', 'HTTP layer (Express 5)\nhelmet: CSP, HSTS, no-sniff\nCORS: app origin only\nrate limits · request id\nJSON ≤ 20 kB · multer audio\n≤ 2 MB, ≤ 30 s, magic bytes', 350, 70, 255, 120, 'api'),
      box('sock', 'Socket.IO 4 server\nJWT verified at handshake\nrooms chosen by server:\nowner:<tenantId>\ncustomer:<tenant>:<customer>\nphone:<number>', 630, 70, 250, 120, 'api'),
      box('auth', 'Auth\nOTP: 6 digits, HMAC hash,\n5 min, 5 tries, console provider\nJWT HS256 access 15 min (Bearer)\nrefresh: httpOnly cookie, rotated', 350, 210, 255, 95, 'sec'),
      box('routes', 'Routers\n/api/auth · /api (owner)\n/api/inbox (shop to shop)\n/api/my · /api/admin\n/api/health · /metrics', 630, 210, 250, 95, 'api'),
      box('tenant', 'Tenant context: AsyncLocalStorage, filled only from the verified JWT\nor the event envelope → Mongoose tenant plugin (fails closed)', 350, 325, 530, 50, 'sec'),
      box('svc', 'Services: commands (confirm, choose, expiry) · business (invoices, stock)\nchat (messages, peer threads, bill accept) · catalogue: 19 actions + Ajv', 350, 395, 530, 50, 'api'),
      box('bus', 'Event bus · kafkajs producer · envelope { eventId, type, tenantId, requestId }\nBUS=memory: same interface in-process (development without Docker)', 350, 465, 530, 50, 'bus'),
      box('cpipe', 'group: pipeline\nSTT → translate\n→ understand\n→ validate', 350, 540, 125, 80, 'bus'),
      box('cexec', 'group:\nexecutor\nruns the\naction', 485, 540, 95, 80, 'bus'),
      box('cnote', 'group:\nnotification\nin-app\ndelivery', 590, 540, 95, 80, 'bus'),
      box('caud', 'group:\naudit\nevery\nevent', 695, 540, 80, 80, 'bus'),
      box('crt', 'group:\nrealtime\n→ Socket.IO\nemit', 785, 540, 95, 80, 'bus'),
      box('deliver', 'deliver(): idempotent by eventId (ProcessedEvent) · 3 tries with back-off\n→ dead-letter topic awaaz.dlq · heartbeats while slow AI stages run', 350, 640, 530, 50, 'bus'),
      box('static', 'Static files: built React\napp (Vite) served by Express', 350, 710, 255, 50, 'plain'),
      box('audio', 'Temp audio folder\ndeleted after processing\n+ 10-minute sweeper', 630, 710, 250, 50, 'plain'),
      box('odm', 'Mongoose 9 ODM\ntenant plugin on every model\nindexes start with tenantId', 350, 780, 255, 65, 'data'),
      box('cache', 'ioredis cache client\nsummary: hit / miss / bypass\nfalls back to MongoDB', 630, 780, 250, 65, 'data'),
      // infrastructure
      box('docker', 'Docker Desktop · docker compose', 960, 400, 290, 470, 'plain', { container: true }),
      box('kafka', 'Apache Kafka 3.9 (KRaft)\nTCP :9092\n18 topics × 3 partitions\nmessage key = tenantId\nDLQ: awaaz.dlq\n5 consumer groups', 980, 440, 250, 120, 'bus'),
      box('redis', 'Redis 7.2 · TCP :6379\nkey t:<tenantId>:summary\nTTL 60 s · DEL on events', 980, 780, 250, 70, 'data'),
      box('mongo', 'MongoDB 8 · TCP :27017\nlocal service (or Docker :27018)\nshared database, tenantId key\nunique indexes per tenant', 960, 900, 290, 80, 'data'),
      // AI
      box('ai', 'AI service · Python FastAPI\nuvicorn · HTTP :8000\nPOST /transcribe (multipart)\nPOST /translate (JSON)\nGET /health', 1310, 60, 270, 110, 'ai'),
      box('whisper', 'Whisper large-v3-turbo\nfaster-whisper · CTranslate2\nCUDA int8_float16 (CPU fallback)', 1310, 185, 270, 65, 'ai'),
      box('nllb', 'NLLB-200 distilled 600M\nCTranslate2 · CPU int8', 1310, 265, 270, 50, 'ai'),
      box('ollama', 'Ollama · HTTP :11434\nPOST /api/chat\nqwen3:4b (Q4) · JSON-schema format\ntemperature 0 · keep-alive 30 min', 1310, 345, 270, 85, 'ai'),
      box('groq', 'Groq cloud (optional, off by default)\nHTTPS :443 · api.groq.com\nwhisper-large-v3 · llama-3.3-70b', 1310, 450, 270, 65, 'plain'),
      box('gpu', 'NVIDIA RTX 3050 · 4 GB · CUDA\n(shared by Whisper and Qwen)', 1310, 535, 270, 50, 'ai'),
      // numbered protocol badges (see the legend)
      ...[[1, 275, 129], [2, 230, 52], [3, 250, 329], [4, 250, 454], [5, 250, 584], [6, 918, 479], [7, 918, 519], [8, 918, 801],
        [9, 700, 929], [10, 1090, 7], [11, 1249, 300], [12, 1272, 469], [13, 882, 360], [14, 1589, 380]]
        .map(([n, x, y]) => box('b' + n, String(n), x, y, 22, 22, 'badge')),
      box('legend', 'Protocols and ports', 20, 1000, 1560, 205, 'plain', { container: true }),
      ...[
        '1  Owner browser → API: HTTPS (TLS in production) · HTTP/1.1 · REST + JSON · multipart/form-data audio upload · JWT Bearer · refresh cookie',
        '2  Browser ↔ Socket.IO: WebSocket (WSS in production) via Engine.IO, HTTP long-polling fallback · JWT checked at handshake',
        '3  Contact / other shop: the same HTTPS REST + WSS connections (one phone number = one account)',
        '4  Admin: HTTPS REST GET /api/admin/overview (counts and numbers only, never message text)',
        '5  Monitoring: HTTP GET /metrics (Prometheus text format), internal network only',
        '6  Producer → Kafka: Kafka binary protocol over TCP 9092 · Produce, message key = tenantId',
        '7  Kafka → consumers: Fetch + offset commit · 5 consumer groups · retry ×3 then awaaz.dlq',
      ].map((t, i) => L('lg' + i, t, 40, 1030 + i * 24, 760, 22, 'left')),
      ...[
        '8  Cache → Redis: RESP over TCP 6379 · GET, SET EX 60, DEL · falls back to MongoDB',
        '9  Mongoose → MongoDB: MongoDB wire protocol (OP_MSG, BSON) over TCP 27017',
        '10  Pipeline → AI service: HTTP/1.1 · POST /transcribe (multipart) · POST /translate (JSON) · 120 s timeout',
        '11  Pipeline → Ollama: HTTP/1.1 JSON · POST /api/chat with a JSON-schema "format", temperature 0',
        '12  Optional Groq cloud: HTTPS (TLS) to api.groq.com, only when AI_MODE=groq',
        '13  Realtime consumer → Socket.IO: in-process emit to rooms owner:<tenant>, customer:<t>:<c>, phone:<n>',
        '14  Whisper and Qwen3 share the GPU through CUDA; NLLB runs on the CPU',
      ].map((t, i) => L('lr' + i, t, 810, 1030 + i * 24, 760, 22, 'left')),
    ],
    edges: [
      path([[220, 140], [350, 140]]),
      path([[120, 90], [120, 63], [755, 63], [755, 70]]),
      path([[220, 340], [300, 340], [300, 165], [350, 165]]),
      path([[220, 465], [315, 465], [315, 180], [350, 180]]),
      path([[220, 595], [340, 595], [340, 152], [350, 152]], { dashed: true }),
      path([[880, 490], [980, 490]]),
      path([[980, 530], [910, 530], [910, 580], [880, 580]]),
      path([[880, 812], [980, 812]]),
      path([[477, 845], [477, 940], [960, 940]]),
      path([[412, 620], [412, 630], [945, 630], [945, 18], [1445, 18], [1445, 60]]),
      path([[1260, 18], [1260, 390], [1310, 390]]),
      path([[1260, 480], [1310, 480]], { dashed: true }),
      path([[880, 600], [893, 600], [893, 130], [880, 130]]),
      path([[1445, 170], [1445, 185]]), path([[1300, 140], [1290, 140], [1290, 290], [1310, 290]]),
      path([[1580, 217], [1600, 217], [1600, 560], [1580, 560]], { noArrow: true, dashed: true }), path([[1580, 390], [1600, 390]], { noArrow: true, dashed: true }),
    ],
  },

  component: {
    nodes: [
      box('owner', 'Owner (voice + chat)\nReact web app', 40, 20, 180, 60, 'web'), box('cust', 'Contact / other shop\nReact web app', 360, 20, 180, 60, 'web'), box('adm', 'Admin\nReact web app', 680, 20, 160, 60, 'web'),
      box('api', 'Express API\nauth, tenant guard, routes\nchat, inbox, admin\nSocket.IO rooms', 310, 130, 260, 90, 'api'),
      box('kafka', 'Apache Kafka\ntopics keyed by tenant + DLQ', 310, 270, 260, 60, 'bus'),
      box('pipe', 'Pipeline consumer\nSTT → translate → understand → validate', 20, 400, 260, 70, 'api'),
      box('exec', 'Executor consumer\naction catalogue', 300, 400, 170, 70, 'api'),
      box('notif', 'Notification\nconsumer', 490, 400, 130, 70, 'api'), box('audit', 'Audit\nconsumer', 640, 400, 100, 70, 'api'), box('rt', 'Realtime\nconsumer', 760, 400, 100, 70, 'api'),
      box('ai', 'AI service (FastAPI)\nWhisper + NLLB-200', 20, 540, 200, 60, 'ai'), box('llm', 'Ollama\nqwen3:4b', 240, 540, 120, 60, 'ai'),
      box('mongo', 'MongoDB\nshared database, tenantId', 420, 540, 200, 60, 'data'), box('redis', 'Redis\nsummary cache', 690, 540, 140, 60, 'data'),
    ],
    edges: [
      link('owner', 'api', 'HTTPS + WSS'), link('cust', 'api'), link('adm', 'api'), link('api', 'kafka', 'publish'),
      link('kafka', 'pipe'), link('kafka', 'exec'), link('kafka', 'notif'), link('kafka', 'audit'), link('kafka', 'rt'),
      link('pipe', 'ai', 'HTTP'), link('pipe', 'llm', 'HTTP'), link('exec', 'mongo'), link('notif', 'mongo'), link('audit', 'mongo'), link('exec', 'redis', 'invalidate'),
    ],
  },
  sequence: sequence(
    [['o', 'Owner browser', 'web'], ['a', 'API', 'api'], ['k', 'Kafka', 'bus'], ['p', 'Pipeline', 'api'], ['m', 'AI models', 'ai'], ['e', 'Executor', 'api'], ['d', 'MongoDB', 'data']],
    [
      ['o', 'a', 'POST audio'], ['a', 'd', 'command: processing'], ['a', 'k', 'voice.command.received'], ['a', 'o', '202 accepted', true],
      ['k', 'p', 'consume'], ['p', 'm', '(a) speech-to-text'], ['p', 'm', '(b) translate'], ['p', 'm', '(c) understand'], ['p', 'p', '(d) validate'],
      ['p', 'd', 'ready, expires 5 min'], ['p', 'k', 'command.interpreted'], ['a', 'o', 'socket: ready', true],
      ['o', 'a', 'Confirm'], ['a', 'k', 'command.confirmed'], ['k', 'e', 'consume'], ['e', 'd', 'run action'], ['e', 'k', 'invoice.created'], ['a', 'o', 'socket: done', true],
    ],
  ),
  // ---------------------------------------------------------------- one request through the AI, message by message
  aiflow: sequence(
    [['b', 'Owner browser', 'web'], ['a', 'API (Express)', 'api'], ['d', 'MongoDB', 'data'], ['k', 'Kafka', 'bus'], ['p', 'Pipeline consumer', 'api'],
      ['s', 'AI service :8000\nWhisper + NLLB', 'ai'], ['o', 'Ollama :11434\nqwen3:4b', 'ai'], ['r', 'Realtime +\nSocket.IO', 'api']],
    [
      ['b', 'a', 'POST /api/commands · multipart (audio ≤ 2 MB, language) · Bearer JWT'],
      ['a', 'a', 'rate limit per tenant · size, duration, magic bytes'],
      ['a', 'd', 'insert Command {status: processing}'],
      ['a', 'k', 'Produce voice.command.received (key tenantId)'],
      ['a', 'b', '202 Accepted {id}', true],
      ['k', 'p', 'Fetch (group pipeline)'],
      ['p', 'r', 'command.status "understanding" → WSS', true],
      ['p', 's', 'POST /transcribe (file, language)'],
      ['s', 'p', '{text, confidence} · Whisper on CUDA', true],
      ['p', 's', 'POST /translate {text, urd_Arab | pbt_Arab | snd_Arab}'],
      ['s', 'p', '{english} · NLLB-200', true],
      ['p', 'o', 'POST /api/chat {catalogue prompt, format: JSON schema, temp 0}'],
      ['o', 'p', '{actions: [{intent, customerName, amount, …}]}', true],
      ['p', 'p', 'ground → Ajv schema → customer match → bill fallback → Urdu item name'],
      ['p', 'd', 'update Command {actions, status, expiresAt +5 min}; delete audio'],
      ['p', 'k', 'Produce command.interpreted'],
      ['k', 'r', 'Fetch (group realtime)'],
      ['r', 'b', 'emit "command" to room owner:<tenantId> (WSS)', true],
      ['b', 'a', 'POST /api/commands/:id/confirm (owner taps Confirm)'],
      ['a', 'k', 'Produce command.confirmed → executor → invoice.created → realtime → "done"'],
    ], 190),
  // ---------------------------------------------------------------- a chat message between two shops
  chatflow: sequence(
    [['a', 'Shop A browser', 'web'], ['api', 'API (Express)', 'api'], ['d', 'MongoDB', 'data'], ['k', 'Kafka', 'bus'], ['r', 'Realtime consumer', 'api'], ['s', 'Socket.IO rooms', 'api'], ['b', 'Shop B browser', 'web']],
    [
      ['a', 'api', 'POST /api/customers/:id/messages {text}'],
      ['api', 'd', 'insert Message (tenant A, from owner)'],
      ['api', 'k', 'message.sent for A and for B (keys = tenant ids)'],
      ['api', 'a', '201 Created', true],
      ['k', 'r', 'Fetch (group realtime)'],
      ['r', 's', 'emit "changed" → owner:A, owner:B'],
      ['s', 'b', 'WSS event "changed"', true],
      ['b', 'api', 'GET /api/customers/:id/chat'],
      ['api', 'd', 'read both halves (peerOf: A ↔ B)'],
      ['api', 'b', 'merged thread', true],
      ['b', 'api', 'POST /api/customers/:id/read'],
      ['api', 'k', 'message.read → realtime → owner:A'],
      ['s', 'a', 'WSS "changed" → blue ✓✓ on A’s message', true],
    ], 180),
  events: {
    nodes: [
      box('api', 'API (producer)', 20, 220, 130, 50, 'api'),
      box('t1', 'voice.command.received', 220, 30, 220, 36, 'bus'), box('t2', 'command.status\ncommand.interpreted', 220, 90, 220, 44, 'bus'),
      box('t3', 'command.confirmed', 220, 160, 220, 36, 'bus'), box('t4', 'invoice.* payment.recorded\nstock / expense / customer\nreminder / message.requested', 220, 220, 220, 66, 'bus'),
      box('t6', 'message.sent · message.read\ninvoice.responded', 220, 310, 220, 44, 'bus'),
      box('t5', 'notification.created', 220, 380, 220, 36, 'bus'), box('dlq', 'awaaz.dlq\n(after 3 attempts)', 220, 450, 220, 46, 'bus'),
      box('pipe', 'group: pipeline', 540, 30, 150, 44, 'api'), box('exec', 'group: executor', 540, 160, 150, 44, 'api'),
      box('notif', 'group: notification', 540, 240, 150, 44, 'api'), box('rt', 'group: realtime\n→ Socket.IO rooms', 540, 350, 150, 50, 'api'), box('audit', 'group: audit\n(every topic)', 540, 450, 150, 46, 'api'),
    ],
    edges: [
      link('api', 't1'), link('api', 't3'), link('api', 't6'), link('t1', 'pipe'), link('pipe', 't2'), link('t3', 'exec'), link('exec', 't4'), link('t4', 'notif'),
      link('notif', 't5'), link('t5', 'rt'), link('t2', 'rt'), link('t6', 'rt'), link('t4', 'audit'),
    ],
  },
  datamodel: {
    nodes: [
      box('biz', 'Business (= tenant)\nownerPhone (unique)\nname, type, colour, language', 330, 20, 240, 80, 'data'),
      box('cust', 'Customer (= contact)\ntenantId, name, nameKey\nphone (unique per tenant), email', 20, 160, 240, 80, 'data'),
      box('inv', 'Invoice\ntenantId, number (unique per tenant)\ncustomerId, items[], total, discount\npaid, status, date\nacceptance: pending | accepted | rejected', 300, 150, 280, 110, 'data'),
      box('pay', 'Payment\ntenantId, customerId\namount, sourceKey', 620, 160, 190, 80, 'data'),
      box('msg', 'Message\ntenantId, customerId\nfrom: owner | customer\ntext ≤ 1000, readAt', 840, 160, 190, 80, 'data'),
      box('item', 'Item\ntenantId, name, nameKey\naliases[] (e.g. English)\nstock, unitPrice', 20, 310, 200, 80, 'data'),
      box('cmd', 'Command\ntenantId, customerId (chat)\nstatus, transcript, english\nactions[], results[], expiresAt', 240, 310, 230, 80, 'data'),
      box('note', 'Notification\ntenantId, customerId, kind, data', 490, 310, 220, 70, 'data'),
      box('other', 'Expense, Counter, AuditLog\n(all with tenantId)', 730, 310, 200, 70, 'data'),
      box('link', 'CustomerLink (global)\nphone → tenantId, customerId\njoinedAt', 20, 440, 240, 70, 'plain'),
      box('glob', 'Global: Otp (hashed), RefreshToken,\nProcessedEvent', 320, 440, 280, 60, 'plain'),
    ],
    edges: [
      link('biz', 'cust', '1 : N'), link('biz', 'inv', '1 : N'), link('cust', 'inv', '1 : N'), link('biz', 'pay', '1 : N'), link('biz', 'msg', '1 : N'),
      link('link', 'cust', 'finds'),
    ],
  },
  deployment: {
    nodes: [
      box('phone', 'Phone / desktop browser', 20, 150, 180, 60, 'web'),
      box('host', 'Windows laptop (development and demo)', 250, 20, 640, 450, 'plain', { container: true }),
      box('app', 'Node.js server :4000\nAPI, Kafka consumers,\nSocket.IO, static web', 280, 70, 200, 80, 'api'),
      box('py', 'Python venv\nuvicorn :8000 (AI service)', 280, 190, 200, 60, 'ai'),
      box('ollama', 'Ollama :11434\nqwen3:4b on the GPU', 280, 290, 200, 60, 'ai'),
      box('mongo', 'MongoDB 8 service :27017', 280, 390, 200, 46, 'data'),
      box('dock', 'Docker Desktop (compose)', 540, 60, 320, 280, 'plain', { container: true }),
      box('kafka', 'apache/kafka:3.9 (KRaft) :9092', 560, 110, 280, 46, 'bus'), box('redis', 'redis:7.2-alpine :6379', 560, 180, 280, 46, 'data'),
      box('mongo2', 'mongo:8.0 :27018 (unused when\nMONGO_URL points to the local service)', 560, 250, 280, 60, 'plain'),
      box('ci', 'GitHub Actions CI\ntests, build, docker image', 540, 380, 320, 60, 'plain'),
    ],
    edges: [link('phone', 'app', 'HTTP(S) + WSS'), link('app', 'py', 'HTTP'), link('app', 'mongo', ''), link('app', 'kafka', 'TCP'), link('app', 'redis', 'TCP')],
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function drawio({ nodes, edges }) {
  const cells = nodes.map((n) => {
    const [fill, stroke] = C[n.kind];
    const style = n.kind === 'badge' ? 'ellipse;html=1;fillColor=#212529;strokeColor=none;fontColor=#ffffff;fontStyle=1;fontSize=11;' : n.kind === 'label' ? `text;html=1;align=${n.align || 'center'};verticalAlign=middle;fontSize=11;fontColor=#343a40;` : `rounded=1;whiteSpace=wrap;html=1;fillColor=${fill};strokeColor=${stroke};fontSize=12;${n.container ? 'verticalAlign=top;dashed=1;' : ''}`;
    return `<mxCell id="${n.id}" value="${esc(n.label).replace(/\n/g, '&#10;')}" style="${style}" vertex="1" parent="1"><mxGeometry x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" as="geometry"/></mxCell>`;
  });
  edges.forEach((e, i) => {
    const style = `html=1;fontSize=11;rounded=0;${e.dashed ? 'dashed=1;' : ''}${e.noArrow ? 'endArrow=none;' : 'endArrow=block;'}`;
    const ends = e.from ? `source="${e.from}" target="${e.to}"` : '';
    const geometry = e.points
      ? `<mxGeometry relative="1" as="geometry"><mxPoint x="${e.points[0][0]}" y="${e.points[0][1]}" as="sourcePoint"/><mxPoint x="${e.points.at(-1)[0]}" y="${e.points.at(-1)[1]}" as="targetPoint"/>${e.points.length > 2 ? `<Array as="points">${e.points.slice(1, -1).map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>` : ''}</mxGeometry>`
      : '<mxGeometry relative="1" as="geometry"/>';
    cells.push(`<mxCell id="e${i}" value="${esc(e.label)}" style="${style}" edge="1" parent="1" ${ends}>${geometry}</mxCell>`);
  });
  return `<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`;
}

function svg({ nodes, edges }) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const width = Math.max(...nodes.map((n) => n.x + n.w)) + 30;
  const height = Math.max(...nodes.map((n) => n.y + n.h), ...edges.flatMap((e) => (e.points || []).map((p) => p[1]))) + 20;
  const clip = (n, tx, ty) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
    const s = Math.min(n.w / 2 / Math.abs(dx || 1e-9), n.h / 2 / Math.abs(dy || 1e-9));
    return [cx + dx * s, cy + dy * s];
  };
  const text = (label, x, y, size, anchor = 'middle', weight = 400, halo = false) => label.split('\n').map((l, i, all) =>
    `<text x="${x}" y="${y + (i - (all.length - 1) / 2) * size * 1.3}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="middle" font-weight="${i === 0 ? weight : 400}" ${halo ? 'stroke="#fff" stroke-width="4" paint-order="stroke"' : ''}>${esc(l)}</text>`).join('');
  const shapes = nodes.map((n) => {
    const [fill, stroke] = C[n.kind];
    if (n.kind === 'badge') return `<circle cx="${n.x + 11}" cy="${n.y + 11}" r="11" fill="#212529"/><text x="${n.x + 11}" y="${n.y + 11.5}" font-size="11.5" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle">${esc(n.label)}</text>`;
    if (n.kind === 'label') return text(n.label, n.align === 'left' ? n.x : n.x + n.w / 2, n.y + n.h / 2, 11, n.align === 'left' ? 'start' : 'middle', 400, true);
    return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="${n.container ? 'none' : fill}" stroke="${stroke}" stroke-width="1.5" ${n.container ? 'stroke-dasharray="6 4"' : ''}/>${n.container ? text(n.label, n.x + 14, n.y + 18, 13, 'start', 700) : text(n.label, n.x + n.w / 2, n.y + n.h / 2, 12, 'middle', 700)}`;
  });
  const lines = [], labels = [];
  for (const e of edges) {
    let points = e.points;
    if (!points) {
      const a = byId[e.from], b = byId[e.to];
      points = [clip(a, b.x + b.w / 2, b.y + b.h / 2), clip(b, a.x + a.w / 2, a.y + a.h / 2)];
    }
    lines.push(`<polyline points="${points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#495057" stroke-width="1.2" ${e.dashed ? 'stroke-dasharray="5 4"' : ''} ${e.noArrow ? '' : 'marker-end="url(#a)"'}/>`);
    if (e.label) {
      const [p, q] = [points[0], points.at(-1)];
      labels.push(e.self ? text(e.label, p[0] + 52, p[1] + 8, 11, 'start', 400, true) : text(e.label, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 8, 11, 'middle', 400, true));
    }
  }
  const containers = shapes.filter((_, i) => nodes[i].container), others = shapes.filter((_, i) => !nodes[i].container);
  return { width, height, markup: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Segoe UI, Arial" fill="#212529"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#495057"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>${containers.join('')}${lines.join('')}${others.join('')}${labels.join('')}</svg>` };
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const [name, d] of Object.entries(diagrams)) {
  fs.writeFileSync(out(`./${name}.drawio`), drawio(d));
  const { width, height, markup } = svg(d);
  await page.setViewportSize({ width: Math.ceil(width), height: Math.ceil(height) });
  await page.setContent(`<style>body{margin:0}</style>${markup}`);
  await page.screenshot({ path: out(`./${name}.png`) });
  console.log(name, width, height);
}
await browser.close();
