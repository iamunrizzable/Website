import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import {
  SESSION_COOKIE, sessionCookieOptions, connectProvider, applySessionCookie, clearSessionCookie, readLogin, connectionSubject, unlinkProvider,
} from '@/lib/hallie-identity';
import {
  signUp, verifyEmail, checkLogin, accountForLogin, linkDevice, banEvadingDevice, publicAccount,
  security, nextStage, sendLoginEmailCode, checkLoginEmailCode, beginTotpSetup, confirmTotpSetup, beginEmailChange, confirmEmailChange,
  checkAccountTotp, setRequirement, sendForgottenUsername, requestAccountDeletion, restoreAccount, createDeviceSession, deviceAllowed, DEVICE_COOKIE, createAppleAccount, hasPassword, setFirstPassword, findAccountId, passwordMatches, applyReset, isLockedOut, recordFail, clearFails,
} from '@/lib/hallie-accounts';
import {
  listPasskeys, publicPasskey, beginRegistration, finishRegistration, removePasskey,
  beginAuthentication, finishAuthentication,
} from '@/lib/webauthn';
import { signStage, openStage } from '@/lib/stage';
import { sendReplyReport } from '@/lib/email/account';
import { readAppleAppToken } from '@/lib/apple-app-token';
import { APPLE_TICKET_COOKIE, readAppleTicket, accountForApple, appleSignupToken, readAppleSignup, attachStep, appleToAttach } from '@/lib/apple-signin';
import { getTikTokUserTokenForSubject } from '@/lib/tiktok/user-tokens';
import { sealAcct } from '@/lib/tiktok/acct-cookie';

// Hallie accounts. Every action is POST. The sign-in chain is
//   password → email code → authenticator code → passkey
// and a session cookie is issued only when the whole chain is done. An
// account with no passkey or authenticator yet (new, or after a reset)
// enrolls them after password + email code. Nothing here returns a password,
// hash, secret or full email. Everything is rate limited.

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

const bad = (error, status = 400) => NextResponse.json({ error }, { status });
const FAIL = 'That did not check out.';

// The emailed code counts for recovery when it is switched on, and also when no
// authenticator or passkey is active: otherwise a password reset would need no
// proof at all, only the username.
function emailRecovery(sec) {
  return !!sec?.need?.email
    || !((sec?.need?.totp && sec?.hasTotp) || (sec?.need?.passkey && sec?.hasPasskey));
}

async function disconnectTikTokForSession(cookieStore) {
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) return;
  await unlinkProvider(sessionId, 'tiktok').catch((error) => {
    console.error('[hallie-account] TikTok unlink failed during logout:', error?.message ?? error);
  });
}
async function signedInAccountId() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) return null;
  const accountId = await connectionSubject(sessionId, 'account');
  if (!accountId) return null;
  return (await deviceAllowed(accountId, cookieStore.get(DEVICE_COOKIE)?.value)) ? accountId : null;
}

// Tells the browser what to do next, sending the email code when it is due.
async function stageResponse(request, accountId, done, extra = {}) {
  const sec = await security(accountId);
  const next = nextStage(sec, done);
  const out = { ok: true, next, stageToken: signStage('hallie', accountId, done), ...extra };
  if (next === 'passkey') {
    const { options, token } = await beginAuthentication(request, 'hallie', accountId);
    out.options = options; out.token = token;
  }
  if (next === 'email' && !done.includes('email-sent')) {
    const sent = await sendLoginEmailCode(accountId).catch((error) => {
      console.error('[hallie-account] sign-in code email failed:', error?.message ?? error);
      return null;
    });
    if (sent === null) out.emailError = 'We could not send the code email. Start again in a few minutes.';
    else if (!sent) out.emailError = 'Too many codes sent. Try again in an hour.';
  }
  return out;
}

async function finish(request, accountId, marker, done = []) {
  const acct = await accountForLogin(accountId);
  if (!acct || acct.banned) return bad('Sign in failed.', 403);
  const cookieStore = await cookies();
  const current = cookieStore.get(SESSION_COOKIE)?.value ?? null;
  if (marker) await linkDevice(accountId, marker, request.headers.get('user-agent')).catch(() => {});
  let sessionId = await connectProvider({ currentId: current, provider: 'account', subject: accountId, label: acct.username });
  const apple = appleToAttach(done);
  if (apple) sessionId = await connectProvider({ currentId: sessionId, provider: 'apple', subject: apple, label: 'Apple' });
  const res = NextResponse.json({ ok: true, complete: true, username: acct.username });
  applySessionCookie(res, sessionId);
  const tiktokSubject = await connectionSubject(sessionId, 'tiktok');
  if (tiktokSubject) {
    const token = await getTikTokUserTokenForSubject(tiktokSubject);
    if (token) {
      res.cookies.set('acct_token', sealAcct({
        open_id: token.open_id,
        business_id: token.business_id,
        scope: token.scope,
        token_ref: true,
      }), {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 90,
        path: '/',
      });
    }
  }
  const deviceId = await createDeviceSession(accountId, request.headers.get('user-agent'), marker).catch(() => null);
  if (deviceId) res.cookies.set(DEVICE_COOKIE, deviceId, sessionCookieOptions());
  await clearFails(`acct:${accountId}`, `ip:${clientIp(request)}`);
  return res;
}

// The answer once the first step passed: the next step, or, for an account that
// has every extra step switched off, a finished sign-in.
async function afterFirstStep(request, accountId, marker, done = ['password']) {
  if (nextStage(await security(accountId), done) === 'complete') return finish(request, accountId, marker, done);
  return NextResponse.json(await stageResponse(request, accountId, done));
}

async function banEvader(request, accountId, marker) {
  if (!marker) return;
  await banEvadingDevice(accountId, marker, {
    ip: clientIp(request), country: request.headers.get('x-vercel-ip-country'), userAgent: request.headers.get('user-agent'),
  }).catch(() => {});
}

export async function POST(request) {
  const ip = clientIp(request);
  const body = await request.json().catch(() => ({}));
  const action = body.action;
  const marker = typeof body.marker === 'string' ? body.marker : null;

  try {
    if (action === 'signup') {
      if (await tooMany(`hallie:acct:rl2:signup:${ip}`, 5, 3600)) return bad('Too many sign-ups from here. Try again later.', 429);
      const out = await signUp(body);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true, pendingId: out.pendingId });
    }

    // Confirms the email from sign-up. Passkey and authenticator come next.
    if (action === 'verify') {
      if (await tooMany(`hallie:acct:rl2:verify:${ip}`, 20, 3600)) return bad('Too many tries. Try again later.', 429);
      const out = await verifyEmail(String(body.pendingId ?? ''), body.code);
      if (out.error) return bad(out.error);
      return NextResponse.json(await stageResponse(request, out.accountId, ['password', 'email', 'email-sent'], { username: out.username }));
    }

    if (action === 'login') {
      const ident = String(body.identifier ?? '').trim().toLowerCase().slice(0, 254);
      if (await isLockedOut(`ident:${ident}`) || await isLockedOut(`ip:${ip}`)) {
        return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      }
      const out = await checkLogin(body.identifier, body.password);
      if (out.banned) { await banEvader(request, out.accountId, marker); return bad(out.error, 403); }
      if (out.error) { await recordFail(`ident:${ident}`, `ip:${ip}`); return bad(out.error, 401); }
      await clearFails(`ident:${ident}`);
      return afterFirstStep(request, out.accountId, marker);
    }

    // Sign in with Apple. The app sends Apple's token; the website comes back from
    // Apple's page with a signed ticket in a cookie. It stands in for the password
    // and the emailed code: an authenticator code or passkey that is on still follows. An Apple ID with no account yet is asked
    // for a username (apple-signup).
    if (action === 'login-apple') {
      if (await tooMany(`hallie:acct:rl2:apple:${ip}`, 30, 3600)) return bad('Too many tries. Try again later.', 429);
      if (await isLockedOut(`ip:${ip}`)) return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      const jar = await cookies();
      const ticket = body.web === true ? jar.get(APPLE_TICKET_COOKIE)?.value : null;
      if (ticket) jar.delete(APPLE_TICKET_COOKIE);
      const apple = body.web === true ? readAppleTicket(ticket) : await readAppleAppToken(body.identityToken);
      if (!apple) return bad('Apple sign-in could not be verified.', 401);
      const acct = await accountForApple(apple);
      if (!acct) {
        if (!apple.email) return bad('Apple did not share an email address, so we cannot make an account with it. Create an account instead, then connect Apple in your account settings.');
        return NextResponse.json({ ok: true, next: 'apple-username', stageToken: appleSignupToken(apple) });
      }
      const { accountId } = acct;
      if (acct.banned) { await banEvader(request, accountId, marker); return bad('This account is banned.', 403); }
      if (await isLockedOut(`acct:${accountId}`)) return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      return afterFirstStep(request, accountId, marker, acct.done);
    }

    // The new account's username. Apple verified the email, so the authenticator
    // app and passkey come next, as after any sign-up.
    if (action === 'apple-signup') {
      if (await tooMany(`hallie:acct:rl2:applesignup:${ip}`, 20, 3600)) return bad('Too many sign-ups from here. Try again later.', 429);
      const apple = readAppleSignup(body.stageToken);
      if (!apple) return bad('That took too long. Start again.', 401);
      if (await accountForApple(apple)) return bad('That Apple ID already has a TJB account. Sign in with Apple again.');
      const out = await createAppleAccount({ username: body.username, email: apple.email });
      if (out.error) return bad(out.error);
      return NextResponse.json(await stageResponse(request, out.accountId, ['password', 'email', 'email-sent', attachStep(apple.subject)], { username: out.username }));
    }

    // One call per later step of the chain.
    if (action === 'step') {
      const opened = openStage(body.stageToken, 'hallie');
      if (!opened) return bad('That took too long. Start again.', 401);
      const accountId = opened.sub;
      if (await isLockedOut(`acct:${accountId}`) || await isLockedOut(`ip:${ip}`)) {
        return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      }
      const acctNow = await accountForLogin(accountId);
      if (!acctNow) return bad('Start again.', 401);
      if (acctNow.banned) { await banEvader(request, accountId, marker); return bad('This account is banned.', 403); }

      const sec = await security(accountId);
      const stage = nextStage(sec, opened.done);
      if (body.stage !== stage) return bad('Start again.', 400);
      const done = [...opened.done];

      if (stage === 'passkey') {
        const rec = await finishAuthentication(request, 'hallie', { token: body.token, response: body.response, owner: accountId });
        if (!rec) { await recordFail(`acct:${accountId}`, `ip:${ip}`); return bad(FAIL, 401); }
        done.push('passkey');
      } else if (stage === 'email') {
        if (!(await checkLoginEmailCode(accountId, body.code))) { await recordFail(`acct:${accountId}`, `ip:${ip}`); return bad(FAIL, 401); }
        done.push('email');
      } else if (stage === 'totp') {
        if (!(await checkAccountTotp(accountId, body.code))) { await recordFail(`acct:${accountId}`, `ip:${ip}`); return bad(FAIL, 401); }
        done.push('totp');
      } else if ((stage === 'enroll-passkey' || stage === 'enroll-totp') && body.skip === true) {
        // Not setting this one up: it is switched off in the account settings
        // (and can be switched back on there). Only reachable after the
        // password and the emailed code.
        await setRequirement(accountId, stage === 'enroll-totp' ? 'totp' : 'passkey', false);
        done.push(stage);
      } else if (stage === 'enroll-passkey') {
        if (body.phase === 'options') {
          return NextResponse.json({ ok: true, ...(await beginRegistration(request, 'hallie', { owner: accountId, userName: acctNow.username, userDisplayName: acctNow.username })) });
        }
        await finishRegistration(request, 'hallie', { owner: accountId, token: body.token, response: body.response, name: body.name });
        done.push('enroll-passkey');
      } else if (stage === 'enroll-totp') {
        if (body.phase === 'options') return NextResponse.json({ ok: true, ...(await beginTotpSetup(accountId)) });
        if (!(await confirmTotpSetup(accountId, body.code))) { await recordFail(`acct:${accountId}`, `ip:${ip}`); return bad(FAIL, 401); }
        done.push('enroll-totp');
      } else {
        return bad('Start again.', 400);
      }

      const sec2 = await security(accountId);
      if (nextStage(sec2, done) === 'complete') return finish(request, accountId, marker, done);
      return NextResponse.json(await stageResponse(request, accountId, done));
    }

    // Same answer whether or not the email has an account.
    if (action === 'forgot-username') {
      if (await tooMany(`hallie:acct:rl2:username:${ip}`, 5, 3600)) return bad('Too many tries. Try again later.', 429);
      await sendForgottenUsername(body.email).catch((error) => {
        console.error('[hallie-account] username email failed:', error?.message ?? error);
      });
      return NextResponse.json({ ok: true });
    }

    // ── Reset: any two of the four ways ───────────────────────────────────
    if (action === 'reset-options') {
      const id = await findAccountId(body.identifier);
      if (!id) return NextResponse.json({ ok: true, methods: null });
      const sec = await security(id);
      return NextResponse.json({ ok: true, methods: {
        password: true,
        email: emailRecovery(sec),
        authenticator: !!sec?.need?.totp && !!sec?.hasTotp,
        passkey: !!sec?.need?.passkey && !!sec?.hasPasskey,
        // Made with Apple and never given a password: nothing to ask for.
        noPassword: !sec?.acct?.pw,
      } });
    }
    if (action === 'reset-start') {
      if (await tooMany(`hallie:acct:rl2:reset:${ip}`, 10, 3600)) return bad('Too many tries. Try again later.', 429);
      const id = await findAccountId(body.identifier);
      if (id) {
        const sec = await security(id);
        if (emailRecovery(sec)) await sendLoginEmailCode(id, 'TJB reset').catch((error) => {
          console.error('[hallie-account] reset code email failed:', error?.message ?? error);
        });
      }
      return NextResponse.json({ ok: true });
    }
    if (action === 'reset-passkey-options') {
      if (await tooMany(`hallie:acct:rl2:reset-passkey:${ip}`, 10, 3600)) return bad('Too many tries. Try again later.', 429);
      const id = await findAccountId(body.identifier);
      const keys = id ? await listPasskeys('hallie', id) : [];
      if (!keys.length) return NextResponse.json({ ok: true, options: null });
      const { options, token } = await beginAuthentication(request, 'hallie', id);
      return NextResponse.json({ ok: true, options, token });
    }
    if (action === 'reset-finish') {
      const ident = String(body.identifier ?? '').trim().toLowerCase().slice(0, 254);
      if (await tooMany(`hallie:acct:rl2:resetfin:${ip}`, 10, 3600) || await tooMany(`hallie:acct:rl2:resetname:${ident}`, 10, 3600)) {
        return bad('Too many tries. Try again later.', 429);
      }
      const target = body.target;
      if (!['password', 'authenticator', 'passkey', 'email'].includes(target)) return bad(FAIL);
      const id = await findAccountId(body.identifier);
      if (!id) return bad('Not enough of the ways checked out.', 401);
      const sec = await security(id);
      const enabled = {
        password: true,
        email: emailRecovery(sec),
        authenticator: !!sec?.need?.totp && !!sec?.hasTotp,
        passkey: !!sec?.need?.passkey && !!sec?.hasPasskey,
      };
      if (!enabled[target]) return bad('That recovery method is not enabled.', 400);
      const p = body.proofs || {};
      const required = Object.keys(enabled).filter((method) => enabled[method] && method !== target && !(target === 'email' && method === 'email')
        && !(method === 'password' && !sec?.acct?.pw));
      if (!required.length) return bad('Not enough of the ways checked out.', 401);
      const checks = {
        password: () => passwordMatches(id, p.password),
        email: () => checkLoginEmailCode(id, p.email, 'TJB reset'),
        authenticator: () => checkAccountTotp(id, p.totp),
        passkey: () => p.passkey?.response
          ? finishAuthentication(request, 'hallie', { token: p.passkey.token, response: p.passkey.response, owner: id })
          : false,
      };
      // The emailed code is used up once it passes, so check it last: a failure
      // elsewhere then leaves the same code usable for another try.
      required.sort((a, b) => Number(a === 'email') - Number(b === 'email'));
      for (const method of required) {
        if (!await checks[method]()) {
          console.error('[hallie-reset] proof failed:', method);
          return bad('Every other enabled recovery method must be verified.', 401);
        }
      }
      if (target === 'email') {
        const out = await beginEmailChange(id, body.newEmail);
        return out.error ? bad(out.error) : NextResponse.json({ ok: true, emailChangePending: true });
      }
      const out = await applyReset(id, target, body.newPassword);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true });
    }

    if (action === 'reset-email-finish') {
      if (await tooMany(`hallie:acct:rl2:reset-email-finish:${ip}`, 8, 3600)) return bad('Too many tries. Try again later.', 429);
      const id = await findAccountId(body.identifier);
      if (!id) return bad('That email change expired. Start again.', 400);
      const out = await confirmEmailChange(id, body.code);
      return out.error ? bad(out.error, 400) : NextResponse.json({ ok: true });
    }

    // Logging out keeps TikTok connected to the TJB account. Only Disconnect
    // (or deleting the account) removes it.
    if (action === 'logout') {
      const res = NextResponse.json({ ok: true });
      res.cookies.set('acct_token', '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 0, path: '/' });
      clearSessionCookie(res);
      return res;
    }

    if (action === 'me') {
      const cookieStore = await cookies();
      const login = await readLogin(cookieStore.get(SESSION_COOKIE)?.value);
      const id = login ? await signedInAccountId() : null;
      const account = id ? await publicAccount(id) : null;
      const passkeys = id ? (await listPasskeys('hallie', id)).map(publicPasskey) : [];
      return NextResponse.json({ account, passkeys, connections: id ? (login?.connections ?? []).filter((c) => c.provider !== 'account') : [] });
    }

    // Managing passkeys needs a signed-in account (so the whole chain passed).
    const accountId = await signedInAccountId();
    if (!accountId) return bad('Sign in first.', 401);
    const acct = await accountForLogin(accountId);
    if (!acct || acct.banned) return bad('Sign in first.', 401);

    if (action === 'report-reply') {
      const reply = typeof body.reply === 'string' ? body.reply.trim().slice(0, 4000) : '';
      if (!reply) return bad('There is nothing to report.');
      if (await tooMany(`hallie:acct:rl2:report:${accountId}`, 20, 86400)) return bad('Too many reports today. Try again tomorrow.', 429);
      try { await sendReplyReport(acct.username, reply); } catch { return bad('The report did not send. Try again.', 502); }
      return NextResponse.json({ ok: true });
    }

    // An account made with Apple has no password until its owner adds one.
    if (action === 'set-password') {
      const out = await setFirstPassword(accountId, body.password);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true });
    }

    if (action === 'email-change-start') {
      if (await tooMany(`hallie:acct:rl2:email-change:${accountId}:${ip}`, 5, 3600)) return bad('Too many tries. Try again later.', 429);
      if (!(await passwordMatches(accountId, String(body.password ?? '')))) {
        await recordFail(`acct:${accountId}`, `ip:${ip}`);
        return bad('That password is not right.', 401);
      }
      await clearFails(`acct:${accountId}`);
      const out = await beginEmailChange(accountId, body.email);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true });
    }
    if (action === 'email-change-finish') {
      if (await tooMany(`hallie:acct:rl2:email-change-finish:${accountId}:${ip}`, 8, 3600)) return bad('Too many tries. Try again later.', 429);
      const out = await confirmEmailChange(accountId, body.code);
      if (out.error) return bad(out.error, 400);
      const res = NextResponse.json({ ok: true });
      res.cookies.set('acct_token', '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 0, path: '/' });
      clearSessionCookie(res);
      return res;
    }

    // Account settings: switch a sign-in step on or off. Turning one off
    // needs the password again.
    if (action === 'settings') {
      const key = String(body.key ?? '');
      if (await isLockedOut(`acct:${accountId}`) || await isLockedOut(`ip:${ip}`)) {
        return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      }
      if (body.on === false) {
        if (!(await passwordMatches(accountId, String(body.password ?? '')))) {
          await recordFail(`acct:${accountId}`, `ip:${ip}`);
          return bad('That password is not right.', 401);
        }
        await clearFails(`acct:${accountId}`);
      }
      const requirements = await setRequirement(accountId, key, body.on !== false);
      return requirements ? NextResponse.json({ ok: true, requirements }) : bad('Unknown setting.');
    }

    // Delete the account: asks for the password (if there is one), deactivates it for 30 days
    // and signs it out everywhere. Signing in again within 30 days restores it.
    if (action === 'delete-account') {
      if (await isLockedOut(`acct:${accountId}`) || await isLockedOut(`ip:${ip}`)) {
        return bad('Too many wrong attempts. Try again in 24 hours.', 429);
      }
      if (await hasPassword(accountId) && !(await passwordMatches(accountId, String(body.password ?? '')))) {
        await recordFail(`acct:${accountId}`, `ip:${ip}`);
        return bad('That password is not right.', 401);
      }
      await clearFails(`acct:${accountId}`);
      const cookieStore = await cookies();
      await disconnectTikTokForSession(cookieStore);
      const out = await requestAccountDeletion(accountId);
      if (out.error) return bad(out.error);
      const res = NextResponse.json({ ok: true, deleteAfter: out.deleteAfter });
      res.cookies.set('acct_token', '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 0, path: '/' });
      clearSessionCookie(res);
      return res;
    }
    if (action === 'restore-account') {
      const out = await restoreAccount(accountId);
      return out.error ? bad(out.error) : NextResponse.json({ ok: true });
    }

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
      // The last passkey stays: the sign-in chain needs one.
      if ((await listPasskeys('hallie', accountId)).length < 2) return bad('Add another passkey before removing this one.');
      const ok = await removePasskey('hallie', String(body.id ?? ''), accountId);
      return NextResponse.json({ ok });
    }
  } catch (err) {
    return bad(err?.message || 'Something went wrong.', 400);
  }
  return bad('Unknown action');
}
