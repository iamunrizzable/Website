import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { takeAppLoginCode } from '@/lib/tokens';
import { SESSION_COOKIE, applySessionCookie, connectProvider } from '@/lib/hallie-identity';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { sealAcct } from '@/lib/tiktok/acct-cookie';

// The Hallie iPhone app trades the one-time code from its TikTok sign-in for
// the login. The code is single use, lives 2 minutes, and only works with the
// secret the app generated (its SHA-256 was sent when the sign-in started).
// Returns the login in the same form the website keeps it in its cookie.
const APP_HEADER = 'x-hallie-app';
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
  if (req.headers.get(APP_HEADER) !== '1') return json({ error: 'Not allowed' }, 403);
  // As on the site, TikTok connects to a TJB account (or the admin login).
  if (!(await hasTjbAccess())) return needAccountResponse();
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const { code, verifier } = body ?? {};
  if (typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code)) return json({ error: 'Invalid code' }, 400);
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(verifier)) return json({ error: 'Invalid verifier' }, 400);

  const parked = await takeAppLoginCode(code);
  if (!parked?.token || parked.token.kind === 'link') return json({ error: 'That sign-in expired. Try again.' }, 400);
  const challenge = crypto.createHash('sha256').update(verifier).digest('hex');
  const a = Buffer.from(challenge);
  const b = Buffer.from(String(parked.challenge ?? ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: 'That sign-in could not be verified.' }, 400);
  // The TikTok credentials are already stored encrypted on the server. The app
  // keeps only this reference, the same one the site puts in its cookie.
  const { open_id, business_id, scope } = parked.token;
  const res = json({ ok: true });
  res.cookies.set('acct_token', sealAcct({ open_id, business_id, scope, token_ref: true }), {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 60 * 60 * 24 * 90, path: '/',
  });
  const subject = String(business_id || open_id || '');
  if (subject) {
    try {
      applySessionCookie(res, await connectProvider({ currentId: (await cookies()).get(SESSION_COOKIE)?.value, provider: 'tiktok', subject, label: 'TikTok' }));
    } catch (err) {
      console.error('[app/tiktok-token] could not attach TikTok to the login:', err.message);
    }
  }
  return res;
}
