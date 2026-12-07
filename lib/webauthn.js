import crypto from 'crypto';
import { safeHash, safeValue } from '@/lib/safe-hash';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { getRedis } from '@/lib/tokens';

// Passkeys (WebAuthn) for two separate groups, kept in separate Redis hashes:
//   'admin'  — Tyler's admin login (an extra step on top of password + code)
//   'hallie' — optional passkeys on Hallie accounts
// Only the PUBLIC key is ever stored. Challenges are short-lived HMAC-signed
// tokens (no server state), and each is single-use via a Redis marker.

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = 'TJB Management';

function rpConfig(request) {
  const configured = process.env.WEBAUTHN_RP_ID;
  const host = (request.headers.get('host') || '').split(':')[0].toLowerCase();
  const rpID = configured || (host === 'localhost' ? 'localhost' : 'tjbmanagementinc.com');
  const origins = rpID === 'localhost'
    ? ['http://localhost:3000']
    : [`https://${rpID}`, `https://www.${rpID}`];
  return { rpID, origins };
}

function hmac(payload) {
  return crypto.createHmac('sha256', `webauthn:${process.env.ADMIN_SECRET}`).update(payload).digest('base64url');
}

function signChallenge(purpose, challenge, subject = '') {
  const payload = `${purpose}~${Date.now() + CHALLENGE_TTL_MS}~${challenge}~${subject}`;
  return `${payload}~${hmac(payload)}`;
}

async function openChallenge(token, purpose) {
  if (typeof token !== 'string' || !process.env.ADMIN_SECRET) return null;
  const parts = token.split('~');
  if (parts.length !== 5) return null;
  const [p, exp, challenge, subject, sig] = parts;
  const payload = `${p}~${exp}~${challenge}~${subject}`;
  const want = hmac(payload);
  if (p !== purpose || Number(exp) < Date.now()) return null;
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  // Single use: a challenge that was already redeemed is refused.
  const redis = getRedis();
  if (redis) {
    const first = await redis.set(`webauthn:used:${hmac(challenge)}`, '1', { nx: true, ex: 600 });
    if (!first) return null;
  }
  return { challenge, subject };
}

function hashKey(group) {
  return `${group}:passkeys`;
}

export async function listPasskeys(group, owner = null) {
  const redis = getRedis();
  if (!redis) return [];
  const all = safeHash(await redis.hgetall(hashKey(group)));
  return Object.values(all)
    .map((v) => safeValue(v))
    .filter((k) => k && (owner === null || k.owner === owner));
}

async function getPasskey(group, id) {
  const redis = getRedis();
  if (!redis) return null;
  const raw = await redis.hget(hashKey(group), id);
  if (!raw) return null;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function putPasskey(group, record) {
  const redis = getRedis();
  if (!redis) throw new Error('Passkeys need storage, which is unavailable right now.');
  await redis.hset(hashKey(group), { [record.id]: JSON.stringify(record) });
}

export async function removePasskey(group, id, owner = null) {
  const redis = getRedis();
  if (!redis) return false;
  const rec = await getPasskey(group, id);
  if (!rec || (owner !== null && rec.owner !== owner)) return false;
  await redis.hdel(hashKey(group), id);
  return true;
}

export function publicPasskey(k) {
  return { id: k.id, name: k.name, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null };
}

// ── Registration ───────────────────────────────────────────────────────────
export async function beginRegistration(request, group, { owner, userName, userDisplayName }) {
  const { rpID } = rpConfig(request);
  const existing = await listPasskeys(group, owner);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName,
    userDisplayName: userDisplayName || userName,
    userID: new TextEncoder().encode(owner),
    attestationType: 'none',
    excludeCredentials: existing.map((k) => ({ id: k.id, transports: k.transports })),
    // 'platform' = the device's own passkey (Face ID, Touch ID or screen
    // lock, kept in iCloud Keychain on Apple devices); USB/NFC security keys
    // are not offered.
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
  });
  return { options, token: signChallenge(`reg-${group}`, options.challenge, owner) };
}

export async function finishRegistration(request, group, { owner, token, response, name }) {
  const opened = await openChallenge(token, `reg-${group}`);
  if (!opened || opened.subject !== owner) throw new Error('That passkey request expired. Try again.');
  const { rpID, origins } = rpConfig(request);
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: opened.challenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) throw new Error('That passkey could not be verified.');
  const { credential } = verification.registrationInfo;
  const record = {
    id: credential.id,
    owner,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports ?? response?.response?.transports ?? [],
    name: String(name || 'Passkey').replace(/[^\w .'-]/g, '').slice(0, 40) || 'Passkey',
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  await putPasskey(group, record);
  return publicPasskey(record);
}

// ── Authentication ─────────────────────────────────────────────────────────
// owner: limit to one owner's passkeys (null = any in the group, used for
// admin where there is one owner).
export async function beginAuthentication(request, group, owner = null) {
  const { rpID } = rpConfig(request);
  // Hallie accounts sign in without typing a username (the passkey itself
  // says who it is), so no credential list is ever sent for that group.
  const keys = group === 'hallie' && owner === null ? [] : await listPasskeys(group, owner);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
    allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports })),
  });
  return { options, token: signChallenge(`auth-${group}`, options.challenge, owner ?? '') };
}

// Returns the passkey record on success, or null.
export async function finishAuthentication(request, group, { token, response, owner = null }) {
  const opened = await openChallenge(token, `auth-${group}`);
  if (!opened) return null;
  if (owner !== null && opened.subject !== owner) return null;
  const record = await getPasskey(group, String(response?.id ?? ''));
  if (!record || (owner !== null && record.owner !== owner)) return null;
  const { rpID, origins } = rpConfig(request);
  try {
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: opened.challenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: record.id,
        publicKey: Buffer.from(record.publicKey, 'base64url'),
        counter: record.counter,
        transports: record.transports,
      },
    });
    if (!verification.verified) return null;
    record.counter = verification.authenticationInfo.newCounter;
    record.lastUsedAt = new Date().toISOString();
    await putPasskey(group, record);
    return record;
  } catch {
    return null;
  }
}
