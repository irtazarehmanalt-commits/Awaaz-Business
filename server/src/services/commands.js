import fs from 'node:fs/promises';
import path from 'node:path';
import { Command, Customer } from '../models/index.js';
import { config } from '../config.js';
import { getContext, requireTenant } from '../context.js';
import { BusUnavailable } from '../bus/consume.js';
import { ACTIONS } from '../catalogue/actions.js';

export class CommandError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

/** Checks the real content of the upload, not only the declared type. */
export function sniffAudio(buf) {
  if (buf.length < 12) return null;
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'audio/mp4';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
  if (buf.toString('ascii', 0, 3) === 'ID3') return 'audio/mpeg';
  return null;
}

export const audioPath = (file) => path.join(config.uploadDir, path.basename(file));
export const deleteAudio = (file) => (file ? fs.rm(audioPath(file), { force: true }) : undefined);

export async function createCommand(bus, { language, audio, mime, sampleId, text, followUpOf, customerId }) {
  const tenantId = requireTenant();
  const { requestId } = getContext();
  if (followUpOf && !(await Command.exists({ _id: followUpOf, status: { $in: ['ready', 'needs_info', 'needs_choice'] } }))) followUpOf = undefined;
  const command = await Command.create({ status: 'processing', language, requestId, followUpOf, customerId, ...(text && { english: text, transcript: text }) });
  let file;
  if (audio) {
    await fs.mkdir(config.uploadDir, { recursive: true });
    file = `${command._id}.${EXT[mime]}`;
    await fs.writeFile(audioPath(file), audio);
  }
  try {
    await bus.publish('voice.command.received', { tenantId, requestId, data: { commandId: String(command._id), file, sampleId } });
  } catch (err) {
    await deleteAudio(file);
    await Command.deleteOne({ _id: command._id });
    throw err;
  }
  return command;
}

export async function getCommand(id) {
  const command = await Command.findOne({ _id: id });
  if (!command) throw new CommandError('not_found', 404);
  if (['ready', 'needs_info', 'needs_choice'].includes(command.status) && command.expiresAt < new Date()) {
    command.status = 'expired';
    await command.save();
  }
  return command;
}

export async function confirmCommand(bus, id) {
  const tenantId = requireTenant();
  // Atomic: only a fresh "ready" command can be confirmed, and only once.
  const command = await Command.findOneAndUpdate(
    { _id: id, status: 'ready', expiresAt: { $gt: new Date() } }, { status: 'confirmed' }, { returnDocument: 'after' });
  if (!command) {
    const current = await getCommand(id);
    throw new CommandError(current.status === 'expired' ? 'expired' : 'not_confirmable', 409);
  }
  try {
    await bus.publish('command.confirmed', { tenantId, requestId: getContext().requestId, eventId: `confirm:${id}`, data: { commandId: id } });
  } catch (err) {
    await Command.updateOne({ _id: id }, { status: 'ready' });
    throw err instanceof BusUnavailable ? err : new BusUnavailable(err.message);
  }
  return command;
}

export async function cancelCommand(id) {
  const command = await Command.findOneAndUpdate(
    { _id: id, status: { $in: ['ready', 'needs_info', 'needs_choice'] } }, { status: 'cancelled' }, { returnDocument: 'after' });
  if (!command) throw new CommandError('not_cancellable', 409);
  return command;
}

/**
 * The owner picks the customer: one of the offered names, any saved contact (to correct a
 * misheard name, even after the app chose one), or "add new" for the spoken name.
 */
export async function chooseCustomer(id, { actionIndex, customerId, create }, statusOf) {
  const command = await getCommand(id);
  const actions = structuredClone(command.toObject().actions);
  const action = actions[actionIndex];
  const open = ['ready', 'needs_choice', 'needs_info'].includes(command.status);
  if (!open || !action || !ACTIONS[action.intent]?.customer) throw new CommandError('not_choosable', 409);
  const spokenOf = (a) => a.spoken ?? a.params.customerName;
  const spoken = spokenOf(action);
  let chosen;
  if (create) chosen = { id: null, name: spoken, new: true };
  else {
    const c = await Customer.findOne({ _id: customerId });
    if (!c) throw new CommandError('customer_not_found', 404);
    chosen = { id: String(c._id), name: c.name };
  }
  for (const a of actions) {
    if (ACTIONS[a.intent]?.customer && spokenOf(a) === spoken) {
      Object.assign(a, { customer: chosen, needs: null, options: [], spoken });
      a.params.customerName = chosen.name;
    }
  }
  // "Add new" puts one create_customer first; picking a saved contact instead takes it out again.
  const addedAt = actions.findIndex((a) => a.intent === 'create_customer' && a.addedFor === spoken);
  if (create && addedAt < 0) {
    actions.unshift({ intent: 'create_customer', kind: 'write', params: { name: spoken }, missing: [], customer: null, options: [], needs: null, addedFor: spoken });
  } else if (!create && addedAt >= 0) actions.splice(addedAt, 1);
  command.actions = actions;
  command.status = statusOf(actions);
  command.expiresAt = new Date(Date.now() + config.pendingTtlMs);
  await command.save();
  return command;
}
