import { NextResponse } from 'next/server';
import { exchangeBusinessPortalAccountCode, exchangeTikTokAccountCode } from '@/lib/tiktok/business-oauth';
import { storeTikTokAccountToken, putAppLoginCode } from '@/lib/tokens';
import { storeTikTokUserToken } from '@/lib/tiktok/user-tokens';
import crypto from 'crypto';
import { verifyState, getStateType } from '@/lib/oauth-state';
import { knownPageUrl, sameOriginUrl } from '@/lib/site-url';
import { safeReturnPath } from '@/lib/return-path';
import { SESSION_COOKIE, connectProvider, applySessionCookie } from '@/lib/hallie-identity';
import { sealAcct } from '@/lib/tiktok/acct-cookie';

const ALLOWED_PATHS = ['/admin/internal/hallie/tiktok/moderation/system', '/hallie/tiktok/moderation/system'];

function safeRedirect(path) {
  return NextResponse.redirect(knownPageUrl(path, ALLOWED_PATHS));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const authCode = searchParams.get('auth_code'); // Business Portal flow → numeric business_id
  const code = searchParams.get('code');           // Login Kit fallback → open_id only
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  const isSystem = getStateType(state) === 'system';
  const errorDest = isSystem ? '/hallie/tiktok/moderation/system' : '/admin/internal/hallie/tiktok/moderation/system';

  if (error) {
    return safeRedirect(`${errorDest}?error=${encodeURIComponent(error)}`);
  }

  if (!verifyState(state)) {
    return NextResponse.json({ error: 'State mismatch — possible CSRF' }, { status: 400 });
  }

  if (!authCode && !code) {
    return NextResponse.json({ error: 'Missing code' }, { status: 400 });
  }

  try {
    let tokenData;
    if (authCode) {
      // Business Portal OAuth — exchange at tt_user/oauth2/token, returns numeric business_id
      const raw = await exchangeBusinessPortalAccountCode(authCode);
      if (raw.code !== 0) {
        throw new Error(raw.message ?? 'Business Portal token exchange failed');
      }
      tokenData = raw.data ?? raw;
    } else {
      // Login Kit fallback — returns open_id, not numeric business_id
      tokenData = await exchangeTikTokAccountCode(code);
      if (tokenData.error) {
        throw new Error(tokenData.error_description ?? tokenData.error);
      }
    }

    // For system flow: store credentials encrypted in Redis by TikTok identity;
    // the browser receives only a non-secret reference cookie.
    let stored;
    let appToken;
    if (isSystem) {
      const inner = tokenData.data ?? tokenData;
      appToken = {
        access_token: inner.access_token,
        refresh_token: inner.refresh_token ?? null,
        open_id: inner.open_id ?? null,
        business_id: tokenData.business_id ?? inner.business_id ?? inner.open_id ?? null,
        scope: inner.scope ?? null,
        expires_at: Date.now() + Number(inner.expires_in ?? 86400) * 1000,
        refresh_expires_at: (inner.refresh_expires_in ?? inner.refresh_token_expires_in) != null
          ? Date.now() + Number(inner.refresh_expires_in ?? inner.refresh_token_expires_in) * 1000
          : null,
        stored_at: Date.now(),
      };
      stored = appToken;
    } else {
      stored = await storeTikTokAccountToken(tokenData);
      appToken = stored;
    }

    // For Login Kit flow only: try /business/get/ to get numeric business_id
    if (!authCode) {
      try {
        const bizRes = await fetch(
          `https://business-api.tiktok.com/open_api/v1.3/business/get/?business_id=${encodeURIComponent(stored.business_id)}&fields=business_id`,
          { headers: { 'Access-Token': stored.access_token, 'Content-Type': 'application/json' } }
        );
        const bizJson = await bizRes.json();
        if (bizJson.code === 0 && bizJson.data?.business_id) {
          stored.business_id = bizJson.data.business_id;
          if (isSystem) appToken.business_id = bizJson.data.business_id;
          else stored = await storeTikTokAccountToken({ ...tokenData, business_id: bizJson.data.business_id });
        }
      } catch (e) {
        console.error('[account-callback] business/get failed:', e.message);
      }
    }

    if (isSystem) stored = await storeTikTokUserToken(appToken, authCode ? 'business_portal' : 'login_kit');

    // A login started in the Hallie iPhone app: park the login under a one-time
    // code and send the browser back to the app (fixed scheme + host, only the
    // hex code varies). The login is NOT put in this browser's cookies.
    const appChallenge = isSystem ? request.cookies.get('hallie_app_login')?.value : null;
    if (appChallenge && /^[a-f0-9]{64}$/.test(appChallenge)) {
      const appCode = crypto.randomBytes(16).toString('hex');
      await putAppLoginCode(appCode, { challenge: appChallenge, token: appToken });
      const back = NextResponse.redirect(`hallie://tiktok?code=${appCode}`);
      back.cookies.set('hallie_app_login', '', { maxAge: 0, path: '/' });
      return back;
    }

    // A login goes back to the page it started on.
    const returnTo = isSystem ? safeReturnPath(request.cookies.get('hallie_return')?.value) : null;
    const dest = isSystem ? '/hallie/tiktok/moderation/system' : '/admin/internal/hallie/tiktok/moderation/system?account_connected=1';
    const response = returnTo ? NextResponse.redirect(sameOriginUrl(returnTo)) : safeRedirect(dest);
    if (isSystem) response.cookies.set('hallie_return', '', { maxAge: 0, path: '/' });
    const browserToken = isSystem
      ? { open_id: stored.open_id, business_id: stored.business_id, scope: stored.scope, token_ref: true }
      : stored;
    response.cookies.set('acct_token', sealAcct(browserToken), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 90,
      path: '/',
    });
    if (isSystem) {
      const subject = String(stored.business_id || stored.open_id || '');
      if (subject) {
        try {
          const sessionId = await connectProvider({
            currentId: request.cookies.get(SESSION_COOKIE)?.value,
            provider: 'tiktok',
            subject,
            label: 'TikTok',
          });
          applySessionCookie(response, sessionId);
        } catch (err) {
          console.error('[account-callback] could not attach TikTok to the Hallie login:', err.message);
        }
      }
    }
    return response;
  } catch (err) {
    console.error('[account-callback] Error:', err.message);
    return safeRedirect(`${errorDest}?error=${encodeURIComponent(err.message)}`);
  }
}
