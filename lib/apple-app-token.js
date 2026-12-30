import { createPublicKey, verify } from 'crypto';

// Checks the token the iPhone app gets from Sign in with Apple: Apple's own
// keys, issuer, audience (the app's bundle ID) and expiry.
const APP_BUNDLE_ID = 'TJBAPP';
const APPLE_ISSUER = 'https://appleid.apple.com';
const KEYS_URL = 'https://appleid.apple.com/auth/keys';

let cachedKeys = { at: 0, keys: [] };
async function appleKeys(force = false) {
  if (!force && Date.now() - cachedKeys.at < 60 * 60 * 1000 && cachedKeys.keys.length) return cachedKeys.keys;
  const res = await fetch(KEYS_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not reach Apple. Try again.');
  const { keys } = await res.json();
  cachedKeys = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return cachedKeys.keys;
}

const part = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());

// Returns { subject, email } for a valid token, or null.
export async function readAppleAppToken(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const pieces = token.split('.');
  if (pieces.length !== 3) return null;
  let header, claims;
  try { header = part(pieces[0]); claims = part(pieces[1]); } catch { return null; }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const byKid = (k) => k.kid === header.kid;
  const jwk = (await appleKeys()).find(byKid) || (await appleKeys(true)).find(byKid);
  if (!jwk) return null;
  const ok = verify('RSA-SHA256', Buffer.from(`${pieces[0]}.${pieces[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(pieces[2], 'base64url'));
  if (!ok || claims.iss !== APPLE_ISSUER || claims.aud !== APP_BUNDLE_ID) return null;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return null;
  if (typeof claims.sub !== 'string' || claims.sub.length < 2 || claims.sub.length > 200) return null;
  return { subject: claims.sub, email: typeof claims.email === 'string' ? claims.email : null };
}
