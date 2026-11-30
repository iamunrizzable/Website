import { NextResponse } from 'next/server';
import { createAdminSession, adminSessionCookieOptions } from '@/lib/auth';
import { finishAuthentication } from '@/lib/webauthn';
import { isLoginRateLimited, recordFailedLogin, clearLoginAttempts } from '@/lib/tokens';

function clientIp(request) {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
}

// Second step of admin login. The browser only gets here with a signed,
// single-use, 5-minute challenge that /api/admin/login hands out AFTER the
// password and authenticator code both checked out, so a passkey alone is
// never enough to sign in, and neither is the password.
export async function POST(request) {
  const ip = clientIp(request);
  if (await isLoginRateLimited(ip)) {
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });
  }
  const { token, response } = await request.json().catch(() => ({}));
  const record = await finishAuthentication(request, 'admin', { token, response });
  if (!record) {
    await recordFailedLogin(ip);
    return NextResponse.json({ error: 'Passkey check failed' }, { status: 401 });
  }
  await clearLoginAttempts(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set('admin_session', await createAdminSession(), adminSessionCookieOptions());
  return res;
}
