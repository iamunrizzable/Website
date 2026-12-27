import { NextResponse } from 'next/server';
import { createAdminSession, adminSessionCookieOptions } from '@/lib/auth';
import { getAdminEmail, setPendingAdminEmail, confirmPendingAdminEmail, verifyAdminPassword, verifyAdminTotp, setAdminPassword, getAdminTotpSecret, clearAdminTotp, beginAdminTotpSetup, finishAdminTotpSetup } from '@/lib/admin-account';
import { listPasskeys, beginAuthentication, finishAuthentication, beginRegistration, finishRegistration, removePasskey } from '@/lib/webauthn';
import { signStage, openStage } from '@/lib/stage';
import { issueEmailCode, checkEmailCode } from '@/lib/email-codes';
import { sendCode } from '@/lib/email/account';
import { isLoginRateLimited, recordFailedLogin, clearLoginAttempts, getRedis } from '@/lib/tokens';

// Admin sign-in is a chain, in this order:
//   username + password → emailed 6-digit code → authenticator code → passkey
// A session cookie is issued only after the last step. Each step returns a
// signed, short-lived token listing the steps already passed.
//   ADMIN_PASSKEY_REQUIRED=false      skips the passkey step (lost devices)
//   ADMIN_EMAIL_CODE_REQUIRED=false   skips the email step (email down)
// The authenticator code (ADMIN_TOTP_SECRET) is never skippable. The passkey
// is the last step.

function clientIp(request) {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
}

const FAIL = { error: 'Invalid credentials' };

async function tooMany(key, max = 10) {
  const redis = getRedis();
  if (!redis) throw new Error('Recovery is unavailable right now.');
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 3600);
  return n > max;
}

// The emailed code counts for recovery when it is switched on, and also when no
// authenticator or passkey is active, so a reset always needs some proof.
async function emailRecovery() {
  if (process.env.ADMIN_EMAIL_CODE_REQUIRED !== 'false') return true;
  if (await getAdminTotpSecret()) return false;
  return !(process.env.ADMIN_PASSKEY_REQUIRED !== 'false' && (await listPasskeys('admin')).length > 0);
}

async function plan(done) {
  const passkeyOn = process.env.ADMIN_PASSKEY_REQUIRED !== 'false';
  const haveKeys = passkeyOn && (await listPasskeys('admin')).length > 0;
  const wantPasskey = haveKeys;
  const wantEmail = process.env.ADMIN_EMAIL_CODE_REQUIRED !== 'false';
  if (wantEmail && !done.includes('email')) return 'email';
  const totpSecret = await getAdminTotpSecret();
  if (totpSecret && !done.includes('totp') && !done.includes('enroll-totp')) return 'totp';
  if (!totpSecret && !done.includes('enroll-totp')) return 'enroll-totp';
  // The passkey is the LAST step. With none yet, create one now, after the
  // password and both codes, so a password alone can never attach a passkey.
  if (wantPasskey && !done.includes('passkey')) return 'passkey';
  if (passkeyOn && !haveKeys && !done.includes('enroll-passkey')) return 'enroll-passkey';
  return 'complete';
}

async function respond(request, done) {
  const next = await plan(done);
  if (next === 'complete') {
    const res = NextResponse.json({ ok: true, complete: true });
    res.cookies.set('admin_session', await createAdminSession(), adminSessionCookieOptions());
    return res;
  }
  const out = { ok: true, next, stageToken: signStage('admin', 'admin', done) };
  if (next === 'passkey') {
    const { options, token } = await beginAuthentication(request, 'admin');
    out.options = options; out.token = token;
  }
  if (next === 'email') {
    const code = await issueEmailCode('admin:login');
    if (!code) return NextResponse.json({ error: 'Too many codes sent. Try again later.' }, { status: 429 });
    await sendCode(await getAdminEmail(), 'TJB admin sign-in', code);
  }
  if (next === 'enroll-totp') {
    const setup = await beginAdminTotpSetup();
    out.secret = setup.secret;
    out.uri = setup.uri;
  }
  return NextResponse.json(out);
}

export async function POST(request) {
  const ip = clientIp(request);
  if (await isLoginRateLimited(ip)) {
    return NextResponse.json({ error: 'Too many wrong attempts. Try again in 24 hours.' }, { status: 429 });
  }
  const body = await request.json().catch(() => ({}));

  try {
    if (body.action === 'reset-options') {
      const keys = await listPasskeys('admin');
      const methods = {
        password: true,
        email: await emailRecovery(),
        authenticator: !!(await getAdminTotpSecret()),
        passkey: process.env.ADMIN_PASSKEY_REQUIRED !== 'false' && keys.length > 0,
      };
      return NextResponse.json({ ok: true, methods });
    }
    if (body.action === 'reset-start') {
      if (await tooMany(`admin:reset:start:${ip}`)) return NextResponse.json({ error: 'Too many tries. Try again later.' }, { status: 429 });
      if (await emailRecovery()) {
        const code = await issueEmailCode('admin:reset');
        if (!code) return NextResponse.json({ error: 'Too many codes sent. Try again later.' }, { status: 429 });
        await sendCode(await getAdminEmail(), 'TJB admin recovery', code);
      }
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'reset-passkey-options') {
      if (await tooMany(`admin:reset:passkey:${ip}`)) return NextResponse.json({ error: 'Too many tries. Try again later.' }, { status: 429 });
      const keys = await listPasskeys('admin');
      if (!keys.length) return NextResponse.json({ ok: true, options: null });
      const { options, token } = await beginAuthentication(request, 'admin');
      return NextResponse.json({ ok: true, options, token });
    }
    if (body.action === 'reset-finish') {
      if (await tooMany(`admin:reset:finish:${ip}`)) return NextResponse.json({ error: 'Too many tries. Try again later.' }, { status: 429 });
      const target = body.target;
      if (!['password', 'authenticator', 'passkey', 'email'].includes(target)) return NextResponse.json(FAIL, { status: 400 });
      const keys = await listPasskeys('admin');
      const enabled = {
        password: true,
        email: await emailRecovery(),
        authenticator: !!(await getAdminTotpSecret()),
        passkey: process.env.ADMIN_PASSKEY_REQUIRED !== 'false' && keys.length > 0,
      };
      if (target !== 'email' && !enabled[target]) return NextResponse.json({ error: 'That recovery method is not enabled.' }, { status: 400 });
      // Changing the address does not ask for a code at the old one, so a lost
      // inbox can still be replaced.
      const newEmail = String(body.newEmail ?? '').trim().toLowerCase();
      if (target === 'email' && (newEmail.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(newEmail))) {
        return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
      }
      const proofs = body.proofs || {};
      const required = Object.keys(enabled).filter((method) => enabled[method] && method !== target);
      const checks = {
        password: () => verifyAdminPassword(proofs.password),
        email: () => checkEmailCode('admin:reset', proofs.email),
        authenticator: () => verifyAdminTotp(proofs.totp),
        passkey: () => proofs.passkey?.response
          ? finishAuthentication(request, 'admin', { token: proofs.passkey.token, response: proofs.passkey.response })
          : false,
      };
      // The emailed code is used up once it passes, so check it last: a failure
      // elsewhere then leaves the same code usable for another try.
      required.sort((a, b) => Number(a === 'email') - Number(b === 'email'));
      for (const method of required) {
        if (!await checks[method]()) {
          console.error('[admin-reset] proof failed:', method);
          return NextResponse.json({ error: 'Every other enabled recovery method must be verified.' }, { status: 401 });
        }
      }
      if (target === 'email') {
        const code = await issueEmailCode('admin:new-email');
        if (!code) return NextResponse.json({ error: 'Too many codes sent. Try again later.' }, { status: 429 });
        await sendCode(newEmail, 'TJB admin email change', code);
        await setPendingAdminEmail(newEmail);
        return NextResponse.json({ ok: true, emailChangePending: true });
      }
      if (target === 'password') {
        const out = await setAdminPassword(body.newPassword);
        if (out.error) return NextResponse.json(out, { status: 400 });
      } else if (target === 'authenticator') {
        await clearAdminTotp();
      } else {
        for (const key of await listPasskeys('admin')) await removePasskey('admin', key.id, 'admin');
      }
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'reset-email-finish') {
      if (await tooMany(`admin:reset:newemail:${ip}`)) return NextResponse.json({ error: 'Too many tries. Try again later.' }, { status: 429 });
      if (!await checkEmailCode('admin:new-email', body.code) || !await confirmPendingAdminEmail()) {
        return NextResponse.json({ error: 'That code did not check out.' }, { status: 401 });
      }
      return NextResponse.json({ ok: true });
    }
    // Step 1: username + password.
    if (!body.stageToken) {
      const { username, password } = body;
      // Username: letters and numbers only (no spaces or special characters),
      // and capitals don't matter. The password stays exact.
      const validUsername = !process.env.ADMIN_USERNAME
        || (typeof username === 'string' && /^[A-Za-z0-9]+$/.test(username)
          && username.toLowerCase() === process.env.ADMIN_USERNAME.toLowerCase());
      const validPassword = await verifyAdminPassword(password);
      if (!validUsername || !validPassword) {
        await recordFailedLogin(ip);
        return NextResponse.json(FAIL, { status: 401 });
      }
      return await respond(request, ['password']);
    }

    // Later steps.
    const opened = openStage(body.stageToken, 'admin');
    if (!opened || !opened.done.includes('password')) return NextResponse.json({ error: 'That took too long. Start again.' }, { status: 401 });
    const next = await plan(opened.done);
    if (body.stage !== next) return NextResponse.json({ error: 'Start again.' }, { status: 400 });

    if (next === 'enroll-totp') {
      if (!(await finishAdminTotpSetup(typeof body.code === 'string' ? body.code : ''))) return NextResponse.json(FAIL, { status: 401 });
      return await respond(request, [...opened.done, 'enroll-totp']);
    }

    if (next === 'enroll-passkey') {
      if (body.phase === 'options') {
        return NextResponse.json({ ok: true, ...(await beginRegistration(request, 'admin', { owner: 'admin', userName: 'admin', userDisplayName: 'TJB Admin' })) });
      }
      try {
        await finishRegistration(request, 'admin', { owner: 'admin', token: body.token, response: body.response, name: body.name });
      } catch (err) {
        return NextResponse.json({ error: err.message || 'Passkey was not added.' }, { status: 400 });
      }
      return await respond(request, [...opened.done, 'enroll-passkey']);
    }

    let ok = false;
    if (next === 'passkey') ok = !!(await finishAuthentication(request, 'admin', { token: body.token, response: body.response }));
    else if (next === 'email') ok = await checkEmailCode('admin:login', body.code);
    else if (next === 'totp') ok = await verifyAdminTotp(typeof body.code === 'string' ? body.code : '');
    if (!ok) {
      await recordFailedLogin(ip);
      return NextResponse.json(FAIL, { status: 401 });
    }
    const res = await respond(request, [...opened.done, next]);
    if (res.status === 200 && (await res.clone().json()).complete) await clearLoginAttempts(ip);
    return res;
  } catch (err) {
    console.error('[admin login]', err.message, `mail via=${process.env.ICLOUD_EMAIL_ADDRESS && process.env.ICLOUD_APP_PASSWORD ? 'iCloud' : process.env.SMTP_HOST ?? 'none'}`);
    return NextResponse.json({ error: 'Sign-in is unavailable right now.' }, { status: 503 });
  }
}
