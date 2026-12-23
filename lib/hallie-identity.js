import { createHash, randomBytes } from 'crypto';
import { getRedis } from '@/lib/tokens';
import { relocateHallieChats } from '@/lib/hallie-chats';

// One Hallie login can hold several connections (Google, Apple, X, TikTok).
// The chat is stored on the login, not on a single TikTok id, so signing in
// with any connected account on another device opens the same chat.

export const SESSION_COOKIE = 'hallie_session';
export const PROVIDERS = ['google', 'apple', 'x', 'tiktok', 'account'];

const TTL_SECONDS = 90 * 24 * 60 * 60;

function whoKey(id) {
  return `hallie:who:${id}`;
}

function linkKey(provider, subject) {
  const hash = createHash('sha256').update(`${provider}:${subject}`).digest('hex');
  return `hallie:link:${provider}:${hash}`;
}

export function newSessionId() {
  return randomBytes(32).toString('hex');
}

export function sessionCookieOptions(maxAge = TTL_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge,
    path: '/',
  };
}

export function applySessionCookie(response, id) {
  response.cookies.set(SESSION_COOKIE, id, sessionCookieOptions());
}

export function clearSessionCookie(response) {
  response.cookies.set(SESSION_COOKIE, '', sessionCookieOptions(0));
}

function cleanId(id) {
  return typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) ? id : null;
}

export function publicConnections(identity) {
  return (identity?.connections ?? []).map((c) => ({
    provider: c.provider,
    label: c.label || c.provider,
  }));
}

async function readIdentity(id) {
  const redis = getRedis();
  if (!redis || !cleanId(id)) return null;
  const raw = await redis.get(whoKey(id));
  if (!raw) return null;
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || !Array.isArray(data.connections)) return null;
  // Connections never expire on their own; manual Disconnect, Hallie logout,
  // or deleting/banning the account removes them. Records saved before this
  // rule carried a 90-day expiry, so clear it whenever one is read.
  try {
    await redis.persist(whoKey(id));
    for (const c of data.connections) await redis.persist(linkKey(c.provider, c.subject));
  } catch { /* best-effort */ }
  return data;
}

async function writeIdentity(id, identity) {
  const redis = getRedis();
  if (!redis) throw new Error('Saving is unavailable right now.');
  await redis.set(whoKey(id), JSON.stringify(identity)); // no expiry: see readIdentity
}

async function findOwner(provider, subject) {
  const redis = getRedis();
  if (!redis) return null;
  const id = await redis.get(linkKey(provider, subject));
  return cleanId(typeof id === 'string' ? id : id ? String(id) : '');
}

async function pointLink(provider, subject, id) {
  const redis = getRedis();
  await redis.set(linkKey(provider, subject), id); // no expiry: see readIdentity
}

async function adoptChat(fromSessionId, toSessionId) {
  if (!fromSessionId || fromSessionId === toSessionId) return;
  await relocateHallieChats(`h:${fromSessionId}`, `h:${toSessionId}`);
}

// Attach this provider account to the browser's login. If that account
// already belongs to a login, this browser becomes that login.
export async function connectProvider({ currentId, provider, subject, label }) {
  if (!PROVIDERS.includes(provider)) throw new Error('Unknown connection');
  const who = String(subject ?? '').trim();
  if (who.length < 2 || who.length > 200) throw new Error('That account could not be read.');
  const redis = getRedis();
  if (!redis) throw new Error('Saving is unavailable right now.');

  const current = cleanId(currentId);
  // Every other sign-in (Google, Apple, X, TikTok) can only be connected to a
  // login that already has a TJB account.
  if (provider !== 'account') {
    const base = current ? await readIdentity(current) : null;
    if (!base?.connections?.some((c) => c.provider === 'account')) {
      throw new Error('Sign in with a TJB account first.');
    }
  }
  const owner = await findOwner(provider, who);
  let id = owner || current || newSessionId();
  let identity = (await readIdentity(id)) ?? { connections: [] };

  if (owner && current && owner !== current) {
    const prior = await readIdentity(current);
    for (const c of prior?.connections ?? []) {
      if (identity.connections.some((d) => d.provider === c.provider)) continue;
      identity.connections.push(c);
      await pointLink(c.provider, c.subject, owner);
    }
    await adoptChat(current, owner);
    await redis.del(whoKey(current));
    id = owner;
  }

  identity.connections = [
    ...identity.connections.filter((c) => c.provider !== provider),
    { provider, subject: who, label: String(label || provider).slice(0, 80), at: Date.now() },
  ];
  await writeIdentity(id, identity);
  await pointLink(provider, who, id);

  if (provider === 'tiktok') {
    await relocateHallieChats(who, `h:${id}`);
  }
  return id;
}

export async function unlinkProvider(sessionId, provider) {
  const id = cleanId(sessionId);
  if (!id || !PROVIDERS.includes(provider)) return null;
  const identity = await readIdentity(id);
  if (!identity) return null;
  const removed = identity.connections.find((c) => c.provider === provider);
  if (removed?.provider === 'tiktok') {
    try {
      const { clearTikTokUserToken } = await import('@/lib/tiktok/user-tokens');
      await clearTikTokUserToken(removed.subject);
    } catch (error) {
      console.error('[hallie-identity] Could not revoke disconnected TikTok credentials:', error?.message ?? error);
    }
  }
  identity.connections = identity.connections.filter((c) => c.provider !== provider);
  const redis = getRedis();
  if (removed) await redis.del(linkKey(provider, removed.subject));
  if (identity.connections.length === 0) {
    await redis.del(whoKey(id));
    return { connections: [], empty: true };
  }
  await writeIdentity(id, identity);
  return { connections: publicConnections(identity), empty: false };
}

export async function readLogin(sessionId) {
  const id = cleanId(sessionId);
  if (!id) return null;
  const identity = await readIdentity(id);
  if (!identity?.connections?.length) return null;
  return { id, connections: publicConnections(identity) };
}

// Removes a login and every connection on it (account deleted or banned):
// the record and all of its links are deleted, so its cookies stop working.
export async function revokeProvider(provider, subject) {
  const redis = getRedis();
  if (!redis) return;
  const id = await findOwner(provider, String(subject));
  const identity = id ? await readIdentity(id) : null;
  for (const c of identity?.connections ?? []) await redis.del(linkKey(c.provider, c.subject));
  if (id) await redis.del(whoKey(id));
  await redis.del(linkKey(provider, String(subject)));
  const tiktokSubject = provider === 'tiktok'
    ? String(subject)
    : identity?.connections?.find((c) => c.provider === 'tiktok')?.subject;
  if (tiktokSubject) {
    try {
      const { clearTikTokUserToken } = await import('@/lib/tiktok/user-tokens');
      await clearTikTokUserToken(String(tiktokSubject));
    } catch (error) {
      console.error('[hallie-identity] Could not clear deleted TikTok credentials:', error?.message ?? error);
    }
  }
}

// Signs a login out on every device WITHOUT disconnecting anything: the
// connections move to a fresh login id (old cookies point at nothing), and
// the next sign-in finds them all again. Used after resets, email changes
// and admin log-outs. Connections only go away by a manual Disconnect.
export async function signOutEverywhere(provider, subject) {
  const redis = getRedis();
  if (!redis) return;
  const oldId = await findOwner(provider, String(subject));
  const identity = oldId ? await readIdentity(oldId) : null;
  if (!oldId || !identity) return;
  const newId = newSessionId();
  await writeIdentity(newId, identity);
  for (const c of identity.connections) await pointLink(c.provider, c.subject, newId);
  await adoptChat(oldId, newId);
  await redis.del(whoKey(oldId));
}

// The login id that owns a connected account (server-side only). Used to
// delete that login's saved chats when an account is deleted for good.
export async function ownerIdOf(provider, subject) {
  return findOwner(provider, String(subject));
}

// The subject (for example the Hallie account id) behind one connection of
// the signed-in browser, or null. Server-side only; never sent to the client.
export async function connectionSubject(sessionId, provider) {
  const identity = await readIdentity(sessionId);
  return identity?.connections?.find((c) => c.provider === provider)?.subject ?? null;
}
