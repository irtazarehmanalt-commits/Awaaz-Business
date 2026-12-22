import fs from 'node:fs/promises';
import { Command, Customer } from '../models/index.js';
import { config } from '../config.js';
import { metrics } from '../metrics.js';
import { logger } from '../logger.js';
import * as providers from '../pipeline/providers.js';
import { billFallback, buildActions, toRaw } from '../pipeline/understand.js';
import { useSpokenItemNames } from '../pipeline/itemNames.js';
import { audioPath, deleteAudio } from '../services/commands.js';

async function timed(stage, fn) {
  const end = metrics.stage.startTimer({ stage });
  try { return await fn(); } finally { end(); }
}

export function pipelineWorker(bus) {
  const status = (event, commandId, value, key) =>
    bus.publish('command.status', { tenantId: event.tenantId, requestId: event.requestId, eventId: `${event.eventId}:${key}`, data: { commandId, status: value } });

  async function finish(event, command, changes) {
    Object.assign(command, changes, { expiresAt: new Date(Date.now() + config.pendingTtlMs) });
    await command.save();
    logger.info({ commandId: String(command._id), status: command.status }, 'command interpreted');
    await bus.publish('command.interpreted', {
      tenantId: event.tenantId, requestId: event.requestId, eventId: `${event.eventId}:done`,
      data: { commandId: String(command._id), status: command.status, intents: command.actions.map((a) => a.intent) },
    });
  }

  return {
    group: 'pipeline',
    topics: ['voice.command.received'],
    async handler(event) {
      const { commandId, file, sampleId } = event.data;
      const command = await Command.findOne({ _id: commandId });
      if (!command || command.status !== 'processing') return deleteAudio(file);
      await status(event, commandId, 'understanding', 'u');

      if (!command.english) {
        const buffer = file ? await fs.readFile(audioPath(file)) : null;
        const heard = await timed('stt', () => providers.transcribe({ buffer, filename: file, language: command.language, sampleId }));
        command.transcript = heard.text;
        if (heard.unclear) {
          await deleteAudio(file);
          return finish(event, command, { status: 'unclear', reason: 'unclear_audio' });
        }
        command.english = await timed('translate', () => providers.translate({ text: heard.text, language: command.language, sampleId }));
      }

      const previousCommand = command.followUpOf && (await Command.findOne({ _id: command.followUpOf }));
      const previous = previousCommand ? toRaw(previousCommand.actions) : [];
      const raw = await timed('understand', () => providers.interpret({ english: command.english, previous }));
      const said = previousCommand ? `${previousCommand.english} . ${command.english} . ${previous.map((p) => JSON.stringify(p)).join(' ')}` : command.english;
      const customers = await Customer.find({});
      const chat = command.customerId && customers.find((c) => String(c._id) === String(command.customerId));
      const built = buildActions(chat && !previousCommand ? billFallback(raw, command.english, command.transcript) : raw, said, customers, chat);
      // Spoken in Urdu: the item keeps the owner's word, with the translation as its alias.
      const actions = previousCommand ? built.actions : useSpokenItemNames(built.actions, command.transcript);
      const next = built.status;
      if (previousCommand && next !== 'unsupported') {
        await Command.updateOne({ _id: previousCommand._id, status: { $in: ['ready', 'needs_info', 'needs_choice'] } }, { status: 'cancelled' });
        command.english = `${previousCommand.english} → ${command.english}`;
        command.transcript = `${previousCommand.transcript} → ${command.transcript}`;
      }
      await finish(event, command, { actions, status: next, reason: next === 'unsupported' ? 'unsupported' : '' });
      // Retention policy: raw audio is deleted as soon as it has been processed.
      await deleteAudio(file);
    },
    async onDead(event) {
      await deleteAudio(event.data.file);
      await Command.updateOne({ _id: event.data.commandId }, { status: 'failed', reason: 'processing_failed' });
      await status(event, event.data.commandId, 'failed', 'dead').catch(() => {});
    },
  };
}

/** Safety net: removes any audio left behind by a crash. */
export async function sweepAudio(maxAgeMs = 10 * 60_000) {
  const files = await fs.readdir(config.uploadDir).catch(() => []);
  for (const file of files) {
    const stat = await fs.stat(audioPath(file)).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > maxAgeMs) await deleteAudio(file);
  }
}
