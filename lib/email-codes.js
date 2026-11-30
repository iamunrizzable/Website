import crypto from 'crypto';
import { getRedis } from '@/lib/tokens';

// One-time 6-digit codes sent by email, for sign-in and resets. Stored only
// as a hash, 10 minutes, 8 wrong tries, and at most 15 sends an hour per scope.
const TTL = 10 * 60;
const MAX_TRIES = 8;

const key = (scope) => `emailcode:${scope}`;
const h = (scope, code) => crypto.createHash('sha256').update(`${scope}:${code}`).digest('hex');

// Returns the code to email, or null when the send limit is hit.
export async function issueEmailCode(scope) {
  const redis = getRedis();
  if (!redis) throw new Error('Codes are unavailable right now.');
  const n = await redis.incr(`emailcode:sends:${scope}`);
  if (n === 1) await redis.expire(`emailcode:sends:${scope}`, 3600);
  if (n > 15) return null;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await redis.set(key(scope), JSON.stringify({ hash: h(scope, code), tries: 0 }), { ex: TTL });
  return code;
}

export async function checkEmailCode(scope, code) {
  const redis = getRedis();
  if (!redis) return false;
  const raw = await redis.get(key(scope));
  if (!raw) return false;
  const rec = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (rec.tries >= MAX_TRIES) { await redis.del(key(scope)); return false; }
  const given = h(scope, String(code ?? '').trim());
  if (given.length === rec.hash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(rec.hash))) {
    await redis.del(key(scope));
    return true;
  }
  rec.tries += 1;
  await redis.set(key(scope), JSON.stringify(rec), { ex: TTL });
  return false;
}
