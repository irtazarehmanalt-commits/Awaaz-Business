import crypto from 'node:crypto';
import { config } from '../config.js';
import { Otp } from '../models/index.js';
import { logger, maskPhone } from '../logger.js';

/** Delivery is behind this interface so a real SMS gateway can be plugged in later. */
export class ConsoleOtpProvider {
  async send(phone, code) {
    // Development only: the spec asks for the code to be printed to the server console.
    if (!config.production || process.env.OTP_CONSOLE === 'true') console.log(`\n  >>> OTP for ${maskPhone(phone)}: ${code}\n`);
  }
}
export class MemoryOtpProvider {
  codes = new Map();
  async send(phone, code) { this.codes.set(phone, code); }
}

let provider = process.env.E2E_MODE === 'true' ? new MemoryOtpProvider() : new ConsoleOtpProvider();
export const setOtpProvider = (p) => { provider = p; };
export const getOtpProvider = () => provider;

const hash = (phone, role, code) =>
  crypto.createHmac('sha256', config.otpSecret).update(`${role}:${phone}:${code}`).digest('hex');

const WINDOW = 10 * 60_000;

export async function requestOtp(phone, role) {
  const now = Date.now();
  const existing = await Otp.findOne({ phone, role });
  const recent = (existing?.sentAt || []).filter((d) => now - d.getTime() < WINDOW);
  if (recent.length >= config.otpPerWindow) return { ok: false, error: 'otp_rate_limited' };
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await Otp.updateOne(
    { phone, role },
    { codeHash: hash(phone, role, code), attempts: 0, sentAt: [...recent, new Date(now)],
      expiresAt: new Date(now + config.otpTtlMs), purgeAt: new Date(now + WINDOW) },
    { upsert: true },
  );
  await provider.send(phone, code);
  logger.info({ role }, 'otp issued');
  return { ok: true };
}

export async function verifyOtp(phone, role, code) {
  // Count the attempt atomically before comparing, so parallel guesses cannot beat the limit.
  const record = await Otp.findOneAndUpdate(
    { phone, role, codeHash: { $ne: null }, expiresAt: { $gt: new Date() }, attempts: { $lt: config.otpMaxAttempts } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!record) return false;
  const given = Buffer.from(hash(phone, role, String(code)));
  if (!crypto.timingSafeEqual(given, Buffer.from(record.codeHash))) return false;
  await Otp.updateOne({ _id: record._id }, { codeHash: null }); // single use
  return true;
}
