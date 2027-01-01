import crypto from 'crypto';
import { safeHash, safeValue } from '@/lib/safe-hash';
import { promisify } from 'util';
import { getRedis, getBlockedDevices, addBlockedDevice } from '@/lib/tokens';
import { revokeProvider, signOutEverywhere, ownerIdOf } from '@/lib/hallie-identity';
import { deleteAllHallieChats } from '@/lib/hallie-chats';
import { generateTotpSecret, otpauthUri, matchTotpStep, sealSecret, openSecret } from '@/lib/totp';
import { listPasskeys, removePasskey } from '@/lib/webauthn';
import { issueEmailCode, checkEmailCode } from '@/lib/email-codes';
import { sendCode } from '@/lib/email/account';
import { sendVerificationCode, sendAlreadyHaveAccount, sendUsername } from '@/lib/email/account';

const scrypt = promisify(crypto.scrypt);

// Hallie accounts: username + password + a verified email, optional passkey.
// Stored in Redis only. The password is never stored, only a salted scrypt
// hash. Login itself (the session cookie and shared chats) goes through
// lib/hallie-identity.js as a connection of provider 'account'.

const UNVERIFIED_TTL = 24 * 60 * 60;
const CODE_TTL = 15 * 60;
const MAX_CODE_TRIES = 5;

const acctKey = (id) => `hallie:acct:${id}`;
const nameKey = (lower) => `hallie:acct:name:${lower}`;
const emailKey = (email) => `hallie:acct:email:${crypto.createHash('sha256').update(email).digest('hex')}`;
const codeKey = (id) => `hallie:acct:code:${id}`;
const markersKey = (id) => `hallie:acct:markers:${id}`;
const markerAcctKey = (marker) => `hallie:acct:bymarker:${marker}`;
const markMetaKey = (id) => `hallie:acct:markmeta:${id}`;
const ALL_KEY = 'hallie:acct:all';

// Wrong answers only. 15 within 24 hours locks that key for 24 hours; a
// successful sign-in clears it.
const FAIL_MAX = 15;
const FAIL_WINDOW = 24 * 60 * 60;
export async function isLockedOut(key) {
  const redis = getRedis();
  if (!redis) return false;
  return Number((await redis.get(`hallie:acct:fail:${key}`)) ?? 0) >= FAIL_MAX;
}
export async function recordFail(...keys) {
  const redis = getRedis();
  if (!redis) return;
  for (const key of keys) {
    const k = `hallie:acct:fail:${key}`;
    const n = await redis.incr(k);
    if (n === 1 || n === FAIL_MAX) await redis.expire(k, FAIL_WINDOW);
  }
}
export async function clearFails(...keys) {
  const redis = getRedis();
  if (!redis) return;
  for (const key of keys) await redis.del(`hallie:acct:fail:${key}`);
}

const RESERVED = new Set(['admin', 'administrator', 'hallie', 'tjb', 'tyler', 'support', 'moderator', 'staff', 'root', 'system']);

function redisOrThrow() {
  const redis = getRedis();
  if (!redis) throw new Error('Accounts are unavailable right now.');
  return redis;
}

export function normalizeEmail(raw) {
  const e = String(raw ?? '').trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>"'`,;:\\]+@[^\s@<>"'`,;:\\]+\.[a-z]{2,}$/.test(e) ? e : null;
}

export function checkUsername(raw) {
  const u = String(raw ?? '').trim();
  if (!/^[A-Za-z0-9._]{3,20}$/.test(u)) return { error: 'Usernames are 3 to 20 letters, numbers, periods or underscores.' };
  if (RESERVED.has(u.toLowerCase())) return { error: 'That username is not available.' };
  return { username: u };
}

export function checkPassword(raw, username = '') {
  const p = String(raw ?? '');
  if (p.length < 10) return 'Passwords need at least 10 characters.';
  if (p.length > 128) return 'Passwords can be at most 128 characters.';
  if (username && p.toLowerCase().includes(username.toLowerCase())) return 'Your password cannot contain your username.';
  return null;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

// Always does the same work, even for an unknown account, so response time
// does not reveal which usernames exist.
const DUMMY = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;
async function checkPasswordHash(password, stored) {
  const [, saltB64, hashB64] = String(stored || DUMMY).split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(String(password), Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected) && stored !== undefined && stored !== null;
}

async function readAccount(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
  const raw = await redisOrThrow().get(acctKey(id));
  if (!raw) return null;
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function writeAccount(acct, { ttl } = {}) {
  const redis = redisOrThrow();
  if (ttl) await redis.set(acctKey(acct.id), JSON.stringify(acct), { ex: ttl });
  else await redis.set(acctKey(acct.id), JSON.stringify(acct));
}

export async function publicAccount(id) {
  const a = await readAccount(id);
  if (!a) return null;
  return {
    id: a.id, username: a.username, email: maskEmail(a.email), createdAt: a.createdAt, requirements: requirementsOf(a),
    hasPassword: Boolean(a.pw),
    deactivated: a.deactivatedAt ? { at: a.deactivatedAt, deleteAfter: a.deleteAfter } : null,
  };
}

// Which sign-in steps beyond the password this account asks for. All on by
// default; the owner can switch each off in the account settings. The email
// check at sign-up itself is never optional.
export const REQUIREMENT_KEYS = ['email', 'totp', 'passkey'];
export function requirementsOf(acct) {
  const r = acct?.requirements ?? {};
  return { email: r.email !== false, totp: r.totp !== false, passkey: r.passkey !== false };
}
export async function setRequirement(accountId, key, on) {
  if (!REQUIREMENT_KEYS.includes(key)) return null;
  const acct = await readAccount(accountId);
  if (!acct) return null;
  acct.requirements = { ...requirementsOf(acct), [key]: Boolean(on) };
  await writeAccount(acct);
  return acct.requirements;
}

function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

async function issueCode(id, email, kind = 'verify') {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const hash = crypto.createHash('sha256').update(`${id}:${code}`).digest('hex');
  await redisOrThrow().set(codeKey(id), JSON.stringify({ hash, tries: 0, kind }), { ex: CODE_TTL });
  await sendVerificationCode(email, code);
}

// Step 1. Never reveals whether the email already has an account.
export async function signUp({ username, email, password }) {
  const redis = redisOrThrow();
  const u = checkUsername(username);
  if (u.error) return { error: u.error };
  const mail = normalizeEmail(email);
  if (!mail) return { error: 'Enter a valid email address.' };
  const pwProblem = checkPassword(password, u.username);
  if (pwProblem) return { error: pwProblem };

  const lower = u.username.toLowerCase();

  // Picking up a sign-up that was never finished: the same email, and the
  // account is still waiting for its first code. A new code goes to that
  // email (so only its owner can continue) and the password is replaced.
  const waitingId = await redis.get(emailKey(mail));
  const waiting = waitingId ? await readAccount(String(waitingId)) : null;
  if (waiting && !waiting.verified) {
    const holder = await redis.get(nameKey(lower));
    if (!holder || String(holder) === waiting.id) {
      if (waiting.username.toLowerCase() !== lower) {
        await redis.del(nameKey(waiting.username.toLowerCase()));
        await redis.set(nameKey(lower), waiting.id, { ex: UNVERIFIED_TTL });
        waiting.username = u.username;
      }
      waiting.pw = await hashPassword(password);
      await writeAccount(waiting, { ttl: UNVERIFIED_TTL });
      await redis.expire(emailKey(mail), UNVERIFIED_TTL);
      try {
        await issueCode(waiting.id, mail);
      } catch (err) {
        return { error: err.message || 'We could not send the email. Try again.' };
      }
      return { ok: true, pendingId: waiting.id };
    }
  }

  if (await redis.get(nameKey(lower))) return { error: 'That username is taken.' };

  const existing = waitingId;
  if (existing) {
    await sendAlreadyHaveAccount(mail).catch(() => {});
    // Same-looking answer; the id is fake and can never verify.
    return { ok: true, pendingId: crypto.randomBytes(12).toString('hex') };
  }

  const id = crypto.randomBytes(12).toString('hex');
  const acct = {
    id, username: u.username, email: mail, pw: await hashPassword(password),
    verified: false, createdAt: new Date().toISOString(),
  };
  // Claim the names atomically so two signups cannot take the same one.
  const gotName = await redis.set(nameKey(lower), id, { nx: true, ex: UNVERIFIED_TTL });
  if (!gotName) return { error: 'That username is taken.' };
  const gotEmail = await redis.set(emailKey(mail), id, { nx: true, ex: UNVERIFIED_TTL });
  if (!gotEmail) {
    await redis.del(nameKey(lower));
    await sendAlreadyHaveAccount(mail).catch(() => {});
    return { ok: true, pendingId: crypto.randomBytes(12).toString('hex') };
  }
  await writeAccount(acct, { ttl: UNVERIFIED_TTL });
  try {
    await issueCode(id, mail);
  } catch (err) {
    await redis.del(acctKey(id), nameKey(lower), emailKey(mail));
    return { error: err.message || 'We could not send the email. Try again.' };
  }
  return { ok: true, pendingId: id };
}

// Step 2. Returns the account id when the code is right.
export async function verifyEmail(pendingId, code) {
  const redis = redisOrThrow();
  const acct = await readAccount(pendingId);
  const raw = acct ? await redis.get(codeKey(acct.id)) : null;
  if (!acct || !raw) return { error: 'That code expired. Sign up again.' };
  const rec = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (rec.tries >= MAX_CODE_TRIES) {
    await redis.del(codeKey(acct.id));
    return { error: 'Too many wrong codes. Sign up again.' };
  }
  const given = crypto.createHash('sha256').update(`${acct.id}:${String(code).trim()}`).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(rec.hash))) {
    rec.tries += 1;
    await redis.set(codeKey(acct.id), JSON.stringify(rec), { ex: CODE_TTL });
    return { error: 'That code is not right.' };
  }
  await redis.del(codeKey(acct.id));
  acct.verified = true;
  await writeAccount(acct);
  await redis.persist(nameKey(acct.username.toLowerCase()));
  await redis.persist(emailKey(acct.email));
  await redis.sadd(ALL_KEY, acct.id);
  return { ok: true, accountId: acct.id, username: acct.username };
}

// Username or email + password. Returns { accountId, username } or { error }.
export async function checkLogin(identifier, password) {
  const redis = redisOrThrow();
  const ident = String(identifier ?? '').trim().toLowerCase();
  const id = ident.includes('@')
    ? await redis.get(emailKey(normalizeEmail(ident) || ident))
    : await redis.get(nameKey(ident));
  const acct = id ? await readAccount(String(id)) : null;
  const ok = await checkPasswordHash(password, acct?.pw);
  if (!acct || !ok || !acct.verified) return { error: 'Wrong username or password.' };
  if (acct.bannedAt) return { error: 'This account is banned.', banned: true, accountId: acct.id };
  return { accountId: acct.id, username: acct.username };
}

export async function accountForLogin(accountId) {
  const acct = await readAccount(accountId);
  if (!acct || !acct.verified) return null;
  if (acct.bannedAt) return { banned: true, accountId: acct.id };
  return { accountId: acct.id, username: acct.username, email: acct.email, deactivated: Boolean(acct.deactivatedAt) };
}

// ── Accounts made with Sign in with Apple ───────────────────────────────────
// The verified account using this email, or null. Apple has already shown that
// the email belongs to the person asking.
export async function accountByEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  const id = email ? await redisOrThrow().get(emailKey(email)) : null;
  const acct = id ? await accountForLogin(String(id)) : null;
  return acct ? { ...acct, accountId: String(id) } : null;
}

// A new account with no password. The email came verified from Apple, so there
// is no code to send. The owner can add a password later (setFirstPassword).
export async function createAppleAccount({ username, email }) {
  const redis = redisOrThrow();
  const u = checkUsername(username);
  if (u.error) return { error: u.error };
  const mail = normalizeEmail(email);
  if (!mail) return { error: 'Apple did not share an email address.' };
  const lower = u.username.toLowerCase();

  // A sign-up with this email that never entered its code gives way: whoever
  // started it has not shown the email is theirs.
  const heldId = await redis.get(emailKey(mail));
  const held = heldId ? await readAccount(String(heldId)) : null;
  if (held?.verified) return { error: 'That email already has a TJB account. Sign in with Apple again.' };
  const nameHolder = await redis.get(nameKey(lower));
  if (nameHolder && String(nameHolder) !== held?.id) return { error: 'That username is taken.' };
  if (held) await redis.del(acctKey(held.id), codeKey(held.id), nameKey(held.username.toLowerCase()), emailKey(mail));

  const id = crypto.randomBytes(12).toString('hex');
  if (!(await redis.set(nameKey(lower), id, { nx: true }))) return { error: 'That username is taken.' };
  if (!(await redis.set(emailKey(mail), id, { nx: true }))) {
    await redis.del(nameKey(lower));
    return { error: 'That email already has a TJB account. Sign in with Apple again.' };
  }
  await writeAccount({ id, username: u.username, email: mail, verified: true, createdAt: new Date().toISOString() });
  await redis.sadd(ALL_KEY, id);
  return { ok: true, accountId: id, username: u.username };
}

export async function hasPassword(accountId) {
  return Boolean((await readAccount(accountId))?.pw);
}

// Only for an account that has none. Changing one goes through the reset.
export async function setFirstPassword(accountId, password) {
  const acct = await readAccount(accountId);
  if (!acct || acct.pw) return { error: 'This account already has a password.' };
  const problem = checkPassword(password, acct.username);
  if (problem) return { error: problem };
  acct.pw = await hashPassword(password);
  await writeAccount(acct);
  return { ok: true };
}

// ── Devices linked to an account (ban tracking) ────────────────────────────
// Only ever linked at sign-in. Banning the account bans these devices, and a
// banned device bans its accounts, so a ban survives clearing storage or
// switching devices as soon as the person signs in again.
export async function linkDevice(accountId, marker, userAgent = '') {
  if (typeof marker !== 'string' || !/^[\w-]{4,64}$/.test(marker)) return;
  const redis = redisOrThrow();
  await redis.sadd(markersKey(accountId), marker);
  await redis.sadd(markerAcctKey(marker), accountId);
  // What the admin sees for this device: what it is, first and last sign-in.
  const prev = await redis.hget(markMetaKey(accountId), marker);
  const was = prev ? (typeof prev === 'string' ? JSON.parse(prev) : prev) : null;
  const now = new Date().toISOString();
  await redis.hset(markMetaKey(accountId), {
    [marker]: JSON.stringify({ label: describeDevice(String(userAgent || '')), first: was?.first ?? now, last: now }),
  });
}

export async function devicesOf(accountId) {
  return (await redisOrThrow().smembers(markersKey(accountId))) ?? [];
}

export async function accountsOnDevice(marker) {
  if (typeof marker !== 'string') return [];
  return (await redisOrThrow().smembers(markerAcctKey(marker))) ?? [];
}

export async function setAccountBan(accountId, banned, reason = '') {
  const acct = await readAccount(accountId);
  if (!acct) return false;
  if (banned) {
    acct.bannedAt = new Date().toISOString();
    acct.banReason = String(reason).slice(0, 200);
  } else {
    delete acct.bannedAt;
    delete acct.banReason;
  }
  await writeAccount(acct);
  return true;
}

export async function listAccounts() {
  const redis = redisOrThrow();
  const ids = (await redis.smembers(ALL_KEY)) ?? [];
  const out = [];
  for (const id of ids) {
    const a = await readAccount(String(id));
    if (!a) continue;
    out.push({
      id: a.id, username: a.username, email: a.email, createdAt: a.createdAt,
      bannedAt: a.bannedAt ?? null, banReason: a.banReason ?? null,
      deactivatedAt: a.deactivatedAt ?? null, deleteAfter: a.deleteAfter ?? null,
      devices: (await devicesOf(a.id)).length,
    });
  }
  return out.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
}

async function banDeviceOnce(marker, note, extra = {}) {
  if (typeof marker !== 'string' || !/^[A-Za-z0-9]{10,64}$/.test(marker)) return false;
  const existing = await getBlockedDevices();
  if (existing.some((d) => d.persistentMarker === marker)) return false;
  await addBlockedDevice({ persistentMarker: marker, reasonCode: 'manual', note, ...extra });
  return true;
}

// Bans the account, every device it has signed in from, and ends its
// sessions. Returns how many new device bans were added.
export async function banAccountEverywhere(accountId, reason = 'Banned by admin') {
  const acct = await readAccount(accountId);
  if (!acct) return null;
  await setAccountBan(accountId, true, reason);
  let devices = 0;
  for (const marker of await devicesOf(accountId)) {
    if (await banDeviceOnce(String(marker), `TJB account ban: ${acct.username}`)) devices += 1;
  }
  await revokeProvider('account', accountId);
  return { devices };
}

// A banned device also bans every account that signed in from it.
export async function banAccountsOnDevice(marker) {
  let banned = 0;
  for (const id of await accountsOnDevice(marker)) {
    const acct = await readAccount(String(id));
    if (acct && !acct.bannedAt) {
      await banAccountEverywhere(String(id), 'Signed in from a banned device');
      banned += 1;
    }
  }
  return banned;
}

// Someone signed in (right password) to a banned account from a new device:
// that device is banned too, so clearing storage or switching phones does not
// get around the account ban.
export async function banEvadingDevice(accountId, marker, { ip, country, userAgent } = {}) {
  const acct = await readAccount(accountId);
  return banDeviceOnce(marker, `Signed in to banned TJB account: ${acct?.username ?? accountId}`, { ip, country, userAgent });
}

export async function unbanAccount(accountId) {
  return setAccountBan(accountId, false);
}

// ── The sign-in chain: password, passkey, email code, authenticator ─────────
// Order for an account that is fully set up:
//   password → email code → authenticator code → passkey (last)
// An account missing an authenticator or a passkey (new, or after a reset)
// enrolls them in the same slots: the authenticator after the email code, the
// passkey last, so someone holding just a password can never attach their own
// authenticator or passkey.
export async function security(accountId) {
  const acct = await readAccount(accountId);
  if (!acct) return null;
  const keys = await listPasskeys('hallie', accountId);
  return { acct, hasPasskey: keys.length > 0, hasTotp: !!acct.totp, need: requirementsOf(acct) };
}

export function nextStage(sec, done) {
  const has = (s) => done.includes(s);
  if (!has('password')) return 'password';
  const need = sec.need ?? { email: true, totp: true, passkey: true };
  if (need.email && !has('email')) return 'email';
  if (need.totp) {
    if (sec.hasTotp && !has('totp')) return 'totp';
    if (!sec.hasTotp && !has('enroll-totp')) return 'enroll-totp';
  }
  if (need.passkey) {
    if (sec.hasPasskey && !has('passkey')) return 'passkey';
    if (!sec.hasPasskey && !has('enroll-passkey')) return 'enroll-passkey';
  }
  return 'complete';
}

export async function sendLoginEmailCode(accountId, purpose = 'TJB sign-in') {
  const acct = await readAccount(accountId);
  if (!acct) return false;
  const code = await issueEmailCode(`hallie:${accountId}:${purpose}`);
  if (!code) return false;
  await sendCode(acct.email, purpose, code);
  return true;
}

export function checkLoginEmailCode(accountId, code, purpose = 'TJB sign-in') {
  return checkEmailCode(`hallie:${accountId}:${purpose}`, code);
}

export async function sendForgottenUsername(rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return;
  const id = await redisOrThrow().get(emailKey(email));
  const acct = id ? await readAccount(String(id)) : null;
  if (acct?.verified) await sendUsername(acct.email, acct.username);
}

export async function beginTotpSetup(accountId) {
  const acct = await readAccount(accountId);
  if (!acct) throw new Error('No such account.');
  const secret = generateTotpSecret();
  acct.totpPending = sealSecret(secret);
  await writeAccount(acct);
  return { secret, uri: otpauthUri(secret, acct.username) };
}

export async function confirmTotpSetup(accountId, code) {
  const acct = await readAccount(accountId);
  if (!acct?.totpPending) return false;
  const secret = openSecret(acct.totpPending);
  const step = matchTotpStep(code, secret);
  if (step === null) return false;
  acct.totp = acct.totpPending;
  acct.totpLastStep = step;
  delete acct.totpPending;
  await writeAccount(acct);
  return true;
}

// A code that was already used (or an older one) is refused, so a code seen
// over someone's shoulder cannot be replayed.
export async function checkAccountTotp(accountId, code) {
  const acct = await readAccount(accountId);
  if (!acct?.totp) return false;
  const step = matchTotpStep(code, openSecret(acct.totp));
  if (step === null || step <= (acct.totpLastStep ?? 0)) return false;
  acct.totpLastStep = step;
  await writeAccount(acct);
  return true;
}

export async function findAccountId(identifier) {
  const redis = redisOrThrow();
  const ident = String(identifier ?? '').trim().toLowerCase();
  if (!ident) return null;
  const id = ident.includes('@')
    ? await redis.get(emailKey(normalizeEmail(ident) || ident))
    : await redis.get(nameKey(ident));
  const acct = id ? await readAccount(String(id)) : null;
  return acct?.verified && !acct.bannedAt ? acct.id : null;
}

export async function passwordMatches(accountId, password) {
  const acct = await readAccount(accountId);
  return checkPasswordHash(password, acct?.pw);
}

// ── Reset: any two of the four ways prove it is you ─────────────────────────
// The thing being reset cannot count as a proof (it is the thing that is
// lost). Proofs come from the other three. Ends every session.
export async function applyReset(accountId, target, newPassword) {
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'Reset failed.' };
  if (target === 'password') {
    const problem = checkPassword(newPassword, acct.username);
    if (problem) return { error: problem };
    acct.pw = await hashPassword(newPassword);
  } else if (target === 'authenticator') {
    delete acct.totp; delete acct.totpPending; delete acct.totpLastStep;
  } else if (target === 'passkey') {
    for (const k of await listPasskeys('hallie', accountId)) await removePasskey('hallie', k.id, accountId);
  } else {
    return { error: 'Reset failed.' };
  }
  await writeAccount(acct);
  await signOutEverywhere('account', accountId);
  return { ok: true };
}

// ── Admin edits ─────────────────────────────────────────────────────────────
export async function adminChangeUsername(accountId, raw) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  const u = checkUsername(raw);
  if (u.error) return { error: u.error };
  const lower = u.username.toLowerCase();
  const old = acct.username.toLowerCase();
  if (lower !== old) {
    if (!(await redis.set(nameKey(lower), acct.id, { nx: true }))) return { error: 'That username is taken.' };
    await redis.del(nameKey(old));
  }
  acct.username = u.username;
  await writeAccount(acct);
  return { ok: true };
}

export async function adminChangeEmail(accountId, raw) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  const mail = normalizeEmail(raw);
  if (!mail) return { error: 'Enter a valid email address.' };
  if (mail !== acct.email) {
    if (!(await redis.set(emailKey(mail), acct.id, { nx: true }))) return { error: 'That email is already used.' };
    await redis.del(emailKey(acct.email));
  }
  acct.email = mail;
  await writeAccount(acct);
  await signOutEverywhere('account', acct.id);
  return { ok: true };
}

// Removes the account entirely and frees its username and email. Devices
// that were banned stay banned.
export async function adminDeleteAccount(accountId) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  await revokeProvider('account', acct.id);
  for (const k of await listPasskeys('hallie', acct.id)) await removePasskey('hallie', k.id, acct.id);
  for (const marker of await devicesOf(acct.id)) await redis.srem(markerAcctKey(String(marker)), acct.id);
  await redis.del(
    acctKey(acct.id), nameKey(acct.username.toLowerCase()), emailKey(acct.email),
    codeKey(acct.id), markersKey(acct.id), devSessKey(acct.id), markMetaKey(acct.id),
    `costa:save:${acct.id}`, // Costa City progress goes with the account
  );
  await redis.srem(ALL_KEY, acct.id);
  return { ok: true };
}

// ── Deleting your own account ──────────────────────────────────────────────
// The owner asks to delete. The account is deactivated and signed out
// everywhere, and kept for 30 days. Signing in again (the full chain) lets
// the owner restore it. After 30 days the daily cron deletes it for good,
// with its saved chats. The username and email stay reserved meanwhile.
export const DELETE_GRACE_DAYS = 30;

export async function requestAccountDeletion(accountId) {
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  if (!acct.deactivatedAt) {
    const now = Date.now();
    acct.deactivatedAt = new Date(now).toISOString();
    acct.deleteAfter = new Date(now + DELETE_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await writeAccount(acct);
  }
  await adminLogOut(acct.id);
  return { ok: true, deleteAfter: acct.deleteAfter };
}

export async function restoreAccount(accountId) {
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  delete acct.deactivatedAt;
  delete acct.deleteAfter;
  await writeAccount(acct);
  return { ok: true };
}

// Called by the daily cron. Deletes every account whose 30 days are up.
export async function purgeDeactivatedAccounts() {
  const redis = redisOrThrow();
  const ids = (await redis.smembers(ALL_KEY)) ?? [];
  let purged = 0;
  for (const id of ids) {
    const a = await readAccount(String(id));
    if (!a?.deactivatedAt || !a.deleteAfter || Date.parse(a.deleteAfter) > Date.now()) continue;
    const owner = await ownerIdOf('account', a.id);
    if (owner) await deleteAllHallieChats(`h:${owner}`).catch(() => {});
    const out = await adminDeleteAccount(a.id);
    if (out.ok) purged += 1;
  }
  return { purged };
}

// Signs the account out on every device. It can sign in again.
export async function adminLogOut(accountId) {
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account' };
  await signOutEverywhere('account', acct.id);
  await redisOrThrow().del(devSessKey(acct.id));
  return { ok: true };
}

// ── Signed-in devices ───────────────────────────────────────────────────────
// Every sign-in gets its own device id (kept in the hallie_dev cookie), so one
// device can be signed out without touching the others. Accounts that have
// never signed in since this existed keep working until their next sign-in.
const devSessKey = (id) => `hallie:acct:devsess:${id}`;
export const DEVICE_COOKIE = 'hallie_dev';
const MAX_DEVICE_SESSIONS = 20;

function describeDevice(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const app = /Edg\//.test(ua) ? 'Edge' : /(Chrome|CriOS)\//.test(ua) ? 'Chrome' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${os} · ${app}`;
}

export async function createDeviceSession(accountId, userAgent, marker = null) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  if (!acct) return null;
  if (!acct.devSessions) { acct.devSessions = true; await writeAccount(acct); }
  const id = crypto.randomBytes(16).toString('hex');
  await redis.hset(devSessKey(accountId), { [id]: JSON.stringify({ label: describeDevice(String(userAgent || '')), at: new Date().toISOString(), marker: typeof marker === 'string' ? marker : null }) });
  const all = safeHash(await redis.hgetall(devSessKey(accountId)));
  const ids = Object.keys(all);
  if (ids.length > MAX_DEVICE_SESSIONS) {
    const oldest = ids
      .map((k) => ({ k, at: (typeof all[k] === 'string' ? JSON.parse(all[k]) : all[k]).at }))
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))
      .slice(0, ids.length - MAX_DEVICE_SESSIONS);
    for (const o of oldest) await redis.hdel(devSessKey(accountId), o.k);
  }
  return id;
}

export async function deviceAllowed(accountId, deviceId) {
  const acct = await readAccount(accountId);
  if (!acct) return false;
  if (!acct.devSessions) return true;
  if (typeof deviceId !== 'string' || !/^[a-f0-9]{32}$/.test(deviceId)) return false;
  return Boolean(await redisOrThrow().hget(devSessKey(accountId), deviceId));
}

export async function listDeviceSessions(accountId) {
  const all = safeHash(await redisOrThrow().hgetall(devSessKey(accountId)));
  return Object.entries(all)
    .map(([id, v]) => ({ id, ...safeValue(v) }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// Every device this account has signed in from (kept for ban tracking), each
// marked with whether it is signed in right now. Devices from before this
// was recorded show without a name.
export async function listAllDevices(accountId) {
  const redis = redisOrThrow();
  const sessions = await listDeviceSessions(accountId);
  const meta = safeHash(await redis.hgetall(markMetaKey(accountId)));
  const markers = (await devicesOf(accountId)).map(String);
  const matched = new Set();
  const list = markers.map((m) => {
    const raw = meta[m];
    const info = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
    const mine = sessions.filter((x) => x.marker === m);
    mine.forEach((x) => matched.add(x.id));
    return {
      id: crypto.createHash('sha256').update(m).digest('hex').slice(0, 8),
      label: info?.label ?? null,
      first: info?.first ?? null,
      last: info?.last ?? null,
      signedIn: mine.length > 0,
    };
  });
  // Sessions whose browser did not send a device marker at sign-in can't be
  // matched to a recorded device; list each as its own signed-in device so
  // every active session shows up here.
  for (const x of sessions) {
    if (matched.has(x.id)) continue;
    list.push({ id: String(x.id).slice(0, 8), label: x.label ?? null, first: x.at ?? null, last: x.at ?? null, signedIn: true });
  }
  return list.sort((a, b) => Number(b.signedIn) - Number(a.signedIn) || String(b.last).localeCompare(String(a.last)));
}

export async function adminLogOutDevice(accountId, deviceId) {
  if (typeof deviceId !== 'string' || !/^[a-f0-9]{32}$/.test(deviceId)) return { error: 'No such device' };
  await redisOrThrow().hdel(devSessKey(accountId), deviceId);
  return { ok: true };
}


const emailChangeKey = (id) => `hallie:acct:email-change:${id}`;

// Email changes are verified at the NEW address before the account index is
// changed. The code is single-use and the pending address expires after 15m.
export async function beginEmailChange(accountId, rawEmail) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  if (!acct) return { error: 'No such account.' };
  const email = normalizeEmail(rawEmail);
  if (!email) return { error: 'Enter a valid email address.' };
  if (email === acct.email) return { error: 'That is already your email address.' };
  if (await redis.get(emailKey(email))) return { error: 'That email is already used.' };
  const code = await issueEmailCode(`hallie:${accountId}:email-change`);
  if (!code) return { error: 'Too many codes sent. Try again later.' };
  await redis.set(emailChangeKey(accountId), email, { ex: 15 * 60 });
  await sendCode(email, 'TJB email change', code);
  return { ok: true };
}

export async function confirmEmailChange(accountId, rawCode) {
  const redis = redisOrThrow();
  const acct = await readAccount(accountId);
  const pending = await redis.get(emailChangeKey(accountId));
  const email = typeof pending === 'string' ? pending : null;
  if (!acct || !email) return { error: 'That email change expired. Start again.' };
  if (!(await checkEmailCode(`hallie:${accountId}:email-change`, rawCode))) {
    return { error: 'That code is not right or has expired.' };
  }
  const claimed = await redis.set(emailKey(email), accountId, { nx: true });
  if (!claimed) {
    await redis.del(emailChangeKey(accountId));
    return { error: 'That email is already used.' };
  }
  const oldEmail = acct.email;
  acct.email = email;
  await writeAccount(acct);
  await redis.del(emailKey(oldEmail), emailChangeKey(accountId));
  await signOutEverywhere('account', accountId);
  return { ok: true };
}
