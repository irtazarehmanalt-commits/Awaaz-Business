import { startServer } from './runtime.js';
import { logger } from './logger.js';
import { printStatus } from './status.js';

const running = await startServer().catch((err) => {
  logger.error({ err: err.message }, 'could not start');
  process.exit(1);
});
await printStatus(running);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => running.stop().finally(() => process.exit(0)));
