import { createPublicKey, verify } from 'crypto';
import { NextResponse } from 'next/server';
import { ownerIdOf, readLogin, connectionSubject } from '@/lib/hallie-identity';
import { accountForLogin, createDeviceSession, deviceAllowed } from '@/lib/hallie-accounts';

// Sign in with Apple for the Hallie iPhone app.
//
//   signin { identityToken } -> Apple's token is checked here (Apple's own keys,
//                               issuer, audience = the app's bundle ID, expiry).
//                               If that Apple ID is connected to a TJB account,
//                               the app gets that login's session id.
//   me     { session, device } -> is that session still a usable TJB account login?
//
// A sign-in is registered as its own device, exactly like a website sign-in, so
// it shows on the account's device list and can be signed out from there. The
// app sends session + device as the hallie_session / hallie_dev cookies.
//
// It never creates an account: as on the website, Apple can only be used by a
// TJB account that has connected it. Nothing else is returned or stored.
const APP_HEADER = 'x-hallie-app';
const APP_BUNDLE_ID = 'TJBAPP';
const APPLE_ISSUER = 'https://appleid.apple.com';
const KEYS_URL = 'https://appleid.apple.com/auth/keys';

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

let cachedKeys = { at: 0, keys: [] };
async function appleKeys(force = false) {
  if (!force && Date.now() - cachedKeys.at < 60 * 60 * 1000 && cachedKeys.keys.length) return cachedKeys.keys;
  const res = await fetch(KEYS_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('Apple keys unavailable');
  const { keys } = await res.json();
  cachedKeys = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return cachedKeys.keys;
}

function part(s) {
  return JSON.parse(Buffer.from(s, 'base64url').toString());
}

// Returns Apple's "sub" for a valid token, or null.
async function appleSubject(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const pieces = token.split('.');
  if (pieces.length !== 3) return null;
  let header, claims;
  try { header = part(pieces[0]); claims = part(pieces[1]); } catch { return null; }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  let jwk = (await appleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await appleKeys(true)).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const ok = verify('RSA-SHA256', Buffer.from(`${pieces[0]}.${pieces[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(pieces[2], 'base64url'));
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== APPLE_ISSUER || claims.aud !== APP_BUNDLE_ID) return null;
  if (typeof claims.exp !== 'number' || claims.exp < now) return null;
  if (typeof claims.sub !== 'string' || claims.sub.length < 2 || claims.sub.length > 200) return null;
  return claims.sub;
}

// The same test the site's account gate uses (lib/tjb-gate.js), for the app's cookies.
async function usable(session, device) {
  try {
    const accountId = await connectionSubject(session, 'account');
    if (!accountId) return false;
    const acct = await accountForLogin(accountId);
    if (!acct || acct.banned || acct.deactivated) return false;
    return await deviceAllowed(accountId, device);
  } catch {
    return false;
  }
}

export async function POST(req) {
  if (req.headers.get(APP_HEADER) !== '1') return json({ error: 'Not allowed' }, 403);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

  if (body?.action === 'me') {
    return json({ signedIn: await usable(String(body.session ?? ''), String(body.device ?? '')) });
  }

  if (body?.action === 'signin') {
    let subject;
    try { subject = await appleSubject(body.identityToken); } catch { return json({ error: 'Could not reach Apple. Try again.' }, 502); }
    if (!subject) return json({ error: 'Apple sign-in could not be verified.' }, 401);
    const owner = await ownerIdOf('apple', subject).catch(() => null);
    const login = owner ? await readLogin(owner).catch(() => null) : null;
    const accountId = login ? await connectionSubject(login.id, 'account').catch(() => null) : null;
    if (!accountId) {
      return json({ error: 'This Apple ID is not connected to a TJB account yet. Create a TJB account on tjbmanagementinc.com and connect Apple there, then try again.', needsAccount: true }, 404);
    }
    const acct = await accountForLogin(accountId).catch(() => null);
    if (!acct || acct.banned || acct.deactivated) return json({ error: 'This TJB account cannot sign in.' }, 403);
    const device = await createDeviceSession(accountId, req.headers.get('user-agent'));
    if (!device) return json({ error: 'Sign-in failed.' }, 500);
    return json({ session: login.id, device });
  }

  return json({ error: 'Unknown action' }, 400);
}
