// Costa City cloud saves for TJB account holders. Only game progress is
// stored (cash, owned houses/businesses/vehicles, home save point) — nothing
// about the player — under the account's id, and deleted with the account.
import { cookies } from 'next/headers';
import { isAdminSessionValid } from '@/lib/auth';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { accountForLogin, deviceAllowed, DEVICE_COOKIE } from '@/lib/hallie-accounts';
import { getRedis } from '@/lib/tokens';

export const saveKey = (id) => `costa:save:${id}`;

// Who is playing: a signed-in TJB account (same checks as hasTjbAccess), or the
// admin. Fails closed (null) if anything cannot be checked.
export async function playerId() {
  try {
    const store = await cookies();
    const sessionId = store.get(SESSION_COOKIE)?.value;
    if (sessionId) {
      const accountId = await connectionSubject(sessionId, 'account');
      if (accountId) {
        const acct = await accountForLogin(accountId);
        if (acct && !acct.banned && !acct.deactivated && await deviceAllowed(accountId, store.get(DEVICE_COOKIE)?.value)) return String(accountId);
      }
    }
    if (await isAdminSessionValid(store)) return 'admin';
    return null;
  } catch {
    return null;
  }
}

const ID = /^[A-Za-z0-9 ._-]{1,40}$/;
const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ID.test(x)))].slice(0, 50) : []);

// Only these fields, only these shapes. Anything else is dropped.
export function cleanSave(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const cash = Number(s.cash);
  return {
    cash: Number.isFinite(cash) ? Math.min(Math.max(cash, 0), 1e12) : 50000,
    houses: list(s.houses),
    biz: list(s.biz),
    cars: list(s.cars),
    home: typeof s.home === 'string' && ID.test(s.home) ? s.home : null,
  };
}

export async function readSave(id) {
  const redis = getRedis();
  if (!redis) return null;
  const v = await redis.get(saveKey(id));
  if (!v) return null;
  try { return cleanSave(typeof v === 'string' ? JSON.parse(v) : v); } catch { return null; }
}

export async function writeSave(id, data) {
  const redis = getRedis();
  if (!redis) throw new Error('Saving is unavailable right now.');
  const clean = cleanSave(data);
  await redis.set(saveKey(id), JSON.stringify({ ...clean, at: Date.now() }));
  return clean;
}
