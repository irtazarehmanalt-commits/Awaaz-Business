import { Command, Customer } from '../models/index.js';
import { ACTIONS } from '../catalogue/actions.js';
import { validateAction } from '../catalogue/validate.js';
import { ActionError } from '../services/business.js';
import { nameKey } from '../services/names.js';
import { invalidateSummary } from '../services/summary.js';
import { logger } from '../logger.js';

export function executorWorker(bus) {
  return {
    group: 'executor',
    topics: ['command.confirmed'],
    async handler(event) {
      const { commandId } = event.data;
      const command = await Command.findOne({ _id: commandId });
      if (!command || !['confirmed', 'done', 'failed'].includes(command.status)) return; // never run unconfirmed work
      const results = [...command.results];
      for (const [i, action] of command.actions.entries()) {
        if (results[i]) continue;
        const def = ACTIONS[action.intent];
        // Validated again at the last moment: only catalogue actions with a valid schema can run.
        if (!def || !validateAction(action.intent, action.params).ok) {
          results[i] = { intent: action.intent, ok: false, error: 'not_supported' };
        } else {
          try {
            let customerId = action.customer?.id;
            if (action.customer?.new) customerId = (await Customer.findOne({ nameKey: nameKey(action.customer.name) }).sort({ createdAt: -1 }))?._id;
            if (def.customer === 'required' && !customerId) throw new ActionError('customer_not_found');
            const out = await def.run(action.params, { customerId, sourceKey: `${commandId}:${i}` });
            results[i] = { intent: action.intent, ok: true, data: out.result, events: out.events };
          } catch (err) {
            if (!(err instanceof ActionError)) throw err; // infrastructure problem: retry, then dead-letter
            results[i] = { intent: action.intent, ok: false, error: err.code, data: err.data };
          }
        }
        await Command.updateOne({ _id: commandId }, { results });
      }
      await invalidateSummary();
      // Deterministic event ids: publishing again after a retry is harmless.
      for (const [i, r] of results.entries()) {
        for (const [n, e] of (r.events || []).entries()) {
          await bus.publish(e.type, { tenantId: event.tenantId, requestId: event.requestId, eventId: `${commandId}:${i}:${n}`, data: e.data });
        }
      }
      const real = results.filter((r) => r.intent !== 'unsupported' && r.error !== 'not_supported');
      const status = real.some((r) => r.ok) ? 'done' : 'failed';
      await Command.updateOne({ _id: commandId }, { status });
      logger.info({ commandId, status }, 'command executed');
      await bus.publish('command.executed', { tenantId: event.tenantId, requestId: event.requestId, eventId: `${commandId}:executed`, data: { commandId, status } });
    },
    async onDead(event) {
      await Command.updateOne({ _id: event.data.commandId }, { status: 'failed', reason: 'execution_failed' });
      await bus.publish('command.executed', { tenantId: event.tenantId, eventId: `${event.data.commandId}:dead`, data: { commandId: event.data.commandId, status: 'failed' } }).catch(() => {});
    },
  };
}
