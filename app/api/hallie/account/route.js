import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import {
  SESSION_COOKIE, connectProvider, applySessionCookie, clearSessionCookie, readLogin, connectionSubject,
} from '@/lib/hallie-identity';
import {
  signUp, verifyEmail, checkLogin, accountForLogin, linkDevice, banEvadingDevice, publicAccount,
} from '@/lib/hallie-accounts';
import {
  listPasskeys, publicPasskey, beginRegistration, finishRegistration, removePasskey,
  beginAuthentication, finishAuthentication,
} from '@/lib/webauthn';

// Hallie accounts. Every action is POST. Nothing here returns a password,
// hash, or email in full. Attempts are rate limited by IP and by the name
// being tried.

function clientIp(request) {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

async function tooMany(key, max, seconds) {
  const redis = getRedis();
  if (!redis) return false;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, seconds);
  return n > max;
}

async function startSession(request, response, accountId, username, marker) {
  const cookieStore = await cookies();
  const current = cookieStore.get(SESSION_COOKIE)?.value ?? null;
  if (marker) await linkDevice(accountId, marker).catch(() => {});
  const sessionId = await connectProvider({ currentId: current, provider: 'account', subject: accountId, label: username });
  applySessionCookie(response, sessionId);
}

async function signedInAccountId() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) return null;
  return connectionSubject(sessionId, 'account');
}

const bad = (error, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request) {
  const ip = clientIp(request);
  const body = await request.json().catch(() => ({}));
  const action = body.action;
  const marker = typeof body.marker === 'string' ? body.marker : null;

  try {
    if (action === 'signup') {
      if (await tooMany(`hallie:acct:rl:signup:${ip}`, 5, 3600)) return bad('Too many sign-ups from here. Try again later.', 429);
      const out = await signUp(body);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true, pendingId: out.pendingId });
    }

    if (action === 'verify') {
      if (await tooMany(`hallie:acct:rl:verify:${ip}`, 20, 3600)) return bad('Too many tries. Try again later.', 429);
      const out = await verifyEmail(String(body.pendingId ?? ''), body.code);
      if (out.error) return bad(out.error);
      const res = NextResponse.json({ ok: true, username: out.username });
      await startSession(request, res, out.accountId, out.username, marker);
      return res;
    }

    if (action === 'login') {
      const ident = String(body.identifier ?? '').trim().toLowerCase().slice(0, 254);
      if (await tooMany(`hallie:acct:rl:login:${ip}`, 30, 900) || await tooMany(`hallie:acct:rl:loginname:${ident}`, 10, 900)) {
        return bad('Too many tries. Try again in a few minutes.', 429);
      }
      const out = await checkLogin(body.identifier, body.password);
      if (out.banned) {
        if (marker) await banEvadingDevice(out.accountId, marker, { ip, country: request.headers.get('x-vercel-ip-country'), userAgent: request.headers.get('user-agent') }).catch(() => {});
        return bad(out.error, 403);
      }
      if (out.error) return bad(out.error, 401);
      const res = NextResponse.json({ ok: true, username: out.username });
      await startSession(request, res, out.accountId, out.username, marker);
      return res;
    }

    if (action === 'logout') {
      const res = NextResponse.json({ ok: true });
      clearSessionCookie(res);
      return res;
    }

    if (action === 'me') {
      const cookieStore = await cookies();
      const login = await readLogin(cookieStore.get(SESSION_COOKIE)?.value);
      const id = login ? await signedInAccountId() : null;
      const account = id ? await publicAccount(id) : null;
      const passkeys = id ? (await listPasskeys('hallie', id)).map(publicPasskey) : [];
      return NextResponse.json({ account, passkeys });
    }

    // ── Passkeys ──────────────────────────────────────────────────────────
    if (action === 'passkey-login-options') {
      if (await tooMany(`hallie:acct:rl:pk:${ip}`, 30, 900)) return bad('Too many tries. Try again later.', 429);
      return NextResponse.json(await beginAuthentication(request, 'hallie', null));
    }

    if (action === 'passkey-login') {
      if (await tooMany(`hallie:acct:rl:pk:${ip}`, 30, 900)) return bad('Too many tries. Try again later.', 429);
      const record = await finishAuthentication(request, 'hallie', { token: body.token, response: body.response });
      if (!record) return bad('Passkey check failed.', 401);
      const acct = await accountForLogin(record.owner);
      if (!acct) return bad('Passkey check failed.', 401);
      if (acct.banned) {
        if (marker) await banEvadingDevice(acct.accountId, marker, { ip, country: request.headers.get('x-vercel-ip-country'), userAgent: request.headers.get('user-agent') }).catch(() => {});
        return bad('This account is banned.', 403);
      }
      const res = NextResponse.json({ ok: true, username: acct.username });
      await startSession(request, res, acct.accountId, acct.username, marker);
      return res;
    }

    // The rest need a signed-in account.
    const accountId = await signedInAccountId();
    if (!accountId) return bad('Sign in first.', 401);
    const acct = await accountForLogin(accountId);
    if (!acct || acct.banned) return bad('Sign in first.', 401);

    if (action === 'passkey-options') {
      return NextResponse.json(await beginRegistration(request, 'hallie', {
        owner: accountId, userName: acct.username, userDisplayName: acct.username,
      }));
    }
    if (action === 'passkey-verify') {
      const passkey = await finishRegistration(request, 'hallie', {
        owner: accountId, token: body.token, response: body.response, name: body.name,
      });
      return NextResponse.json({ ok: true, passkey });
    }
    if (action === 'passkey-remove') {
      const ok = await removePasskey('hallie', String(body.id ?? ''), accountId);
      return NextResponse.json({ ok });
    }
  } catch (err) {
    return bad(err?.message || 'Something went wrong.', 400);
  }
  return bad('Unknown action');
}
