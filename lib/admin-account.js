import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getRedis } from '@/lib/tokens';
import { timingSafeEqual } from '@/lib/auth';
import { generateTotpSecret, otpauthUri, sealSecret, openSecret, verifyTotp } from '@/lib/totp';

const scrypt = promisify(crypto.scrypt);
const PASSWORD_KEY = 'admin:account:password';
const TOTP_KEY = 'admin:account:totp';
const TOTP_DISABLED_KEY = 'admin:account:totp-disabled';
const TOTP_PENDING_KEY = 'admin:account:totp-pending';

function redisOrThrow() {
  const redis = getRedis();
  if (!redis) throw new Error('Admin recovery is unavailable right now.');
  return redis;
}

async function passwordHash(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

async function matchesHash(password, stored) {
  const [, salt, expected] = String(stored || '').split('$');
  if (!salt || !expected) return false;
  const want = Buffer.from(expected, 'base64');
  const got = await scrypt(String(password ?? ''), Buffer.from(salt, 'base64'), want.length);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export async function verifyAdminPassword(password) {
  const redis = getRedis();
  const stored = redis ? await redis.get(PASSWORD_KEY) : null;
  if (stored) return matchesHash(password, stored);
  return typeof password === 'string' && !!process.env.ADMIN_SECRET && timingSafeEqual(password, process.env.ADMIN_SECRET);
}

export async function setAdminPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return { error: 'Passwords need 10 to 128 characters.' };
  }
  await redisOrThrow().set(PASSWORD_KEY, await passwordHash(password));
  return { ok: true };
}

export async function getAdminTotpSecret() {
  const redis = getRedis();
  if (redis) {
    if (await redis.get(TOTP_DISABLED_KEY)) return null;
    const stored = await redis.get(TOTP_KEY);
    if (stored) return openSecret(String(stored));
  }
  return process.env.ADMIN_TOTP_SECRET || null;
}

export async function verifyAdminTotp(code) {
  const secret = await getAdminTotpSecret();
  return !!secret && verifyTotp(code, secret);
}

export async function clearAdminTotp() {
  const redis = redisOrThrow();
  await redis.del(TOTP_KEY, TOTP_PENDING_KEY);
  await redis.set(TOTP_DISABLED_KEY, '1');
}

export async function beginAdminTotpSetup() {
  const redis = redisOrThrow();
  const secret = generateTotpSecret();
  await redis.set(TOTP_PENDING_KEY, sealSecret(secret), { ex: 600 });
  return { secret, uri: otpauthUri(secret, 'admin') };
}

export async function finishAdminTotpSetup(code) {
  const redis = redisOrThrow();
  const pending = await redis.get(TOTP_PENDING_KEY);
  if (!pending) return false;
  const secret = openSecret(String(pending));
  if (!verifyTotp(code, secret)) return false;
  await redis.set(TOTP_KEY, sealSecret(secret));
  await redis.del(TOTP_PENDING_KEY, TOTP_DISABLED_KEY);
  return true;
}

// The admin address can be changed from recovery. Until then it comes from the
// environment.
const EMAIL_KEY = 'admin:account:email';
const EMAIL_PENDING_KEY = 'admin:account:email-pending';

export async function getAdminEmail() {
  const redis = getRedis();
  const stored = redis ? await redis.get(EMAIL_KEY) : null;
  return stored ? String(stored) : process.env.ADMIN_EMAIL || 'tyler@tjbmanagementinc.com';
}

// Holds a new address until the code sent to it is entered.
export async function setPendingAdminEmail(email) {
  await redisOrThrow().set(EMAIL_PENDING_KEY, email, { ex: 600 });
}

export async function confirmPendingAdminEmail() {
  const redis = redisOrThrow();
  const pending = await redis.get(EMAIL_PENDING_KEY);
  if (!pending) return false;
  await redis.set(EMAIL_KEY, String(pending));
  await redis.del(EMAIL_PENDING_KEY);
  return true;
}
