import { NextResponse } from 'next/server';
import { timingSafeEqual, createAdminSession, adminSessionCookieOptions } from '@/lib/auth';
import { verifyTotp } from '@/lib/totp';
import { listPasskeys, beginAuthentication, finishAuthentication, beginRegistration, finishRegistration } from '@/lib/webauthn';
import { signStage, openStage } from '@/lib/stage';
import { issueEmailCode, checkEmailCode } from '@/lib/email-codes';
import { sendCode } from '@/lib/email/account';
import { isLoginRateLimited, recordFailedLogin, clearLoginAttempts } from '@/lib/tokens';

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

const ADMIN_EMAIL = () => process.env.ADMIN_EMAIL || 'tyler@tjbmanagementinc.com';
const FAIL = { error: 'Invalid credentials' };

async function plan(done) {
  const passkeyOn = process.env.ADMIN_PASSKEY_REQUIRED !== 'false';
  const haveKeys = passkeyOn && (await listPasskeys('admin')).length > 0;
  const wantPasskey = haveKeys;
  const wantEmail = process.env.ADMIN_EMAIL_CODE_REQUIRED !== 'false';
  if (wantEmail && !done.includes('email')) return 'email';
  if (!done.includes('totp')) return 'totp';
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
    await sendCode(ADMIN_EMAIL(), 'TJB admin sign-in', code);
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
    // Step 1: username + password.
    if (!body.stageToken) {
      const { username, password } = body;
      // Username: letters and numbers only (no spaces or special characters),
      // and capitals don't matter. The password stays exact.
      const validUsername = !process.env.ADMIN_USERNAME
        || (typeof username === 'string' && /^[A-Za-z0-9]+$/.test(username)
          && username.toLowerCase() === process.env.ADMIN_USERNAME.toLowerCase());
      const validPassword = typeof password === 'string' && !!process.env.ADMIN_SECRET && timingSafeEqual(password, process.env.ADMIN_SECRET);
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
    else if (next === 'totp') ok = verifyTotp(typeof body.code === 'string' ? body.code : '');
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
