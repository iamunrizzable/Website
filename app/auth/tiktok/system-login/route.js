import { NextResponse } from 'next/server';
import { getTikTokAccountAuthUrl } from '@/lib/tiktok/business-oauth';
import { generateState } from '@/lib/oauth-state';
import { absoluteUrl } from '@/lib/site-url';
import { safeReturnPath } from '@/lib/return-path';

// ?from=<path> is the page the login started on (the Hallie chat can be
// open on any page). The callback sends them back there.
export async function GET(request) {
  try {
    const state = generateState('system');
    const url = getTikTokAccountAuthUrl(state);
    const response = NextResponse.redirect(url);
    const params = new URL(request.url).searchParams;
    const from = safeReturnPath(params.get('from'));
    // The Hallie iPhone app signs in here too: it sends the SHA-256 of a secret
    // it keeps (a 64-char hex challenge). The callback then hands the login to
    // the app, not the browser. See lib/tokens.js putAppLoginCode.
    const challenge = params.get('app_challenge');
    if (challenge && /^[a-f0-9]{64}$/.test(challenge)) {
      response.cookies.set('hallie_app_login', challenge, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 600,
        path: '/',
      });
    }
    response.cookies.set('hallie_return', from ?? '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: from ? 600 : 0,
      path: '/',
    });
    return response;
  } catch (err) {
    console.error('[system-login] Failed to build TikTok auth URL:', err.message);
    return NextResponse.redirect(
      absoluteUrl(`/hallie/tiktok/moderation/system?error=${encodeURIComponent('Connect is temporarily unavailable. Please try again shortly.')}`)
    );
  }
}
