import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { getTikTokUserTokenForSubject } from '@/lib/tiktok/user-tokens';

// The iPhone app talks to TikTok itself. This hands it the short-lived access
// token of the TikTok account connected to the signed-in TJB account, which the
// app keeps in memory only. The refresh token and TikTok's app secret never
// leave the server. The account comes from the login record, never from the
// acct_token cookie, which is only a reference the caller could have changed.
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
  // Browsers always send these and page scripts cannot remove them, so no web
  // page can read a token here.
  if (req.headers.get('x-hallie-app') !== '1' || req.headers.has('sec-fetch-site') || req.headers.has('origin')) {
    return json({ error: 'Not allowed' }, 403);
  }
  if (!(await hasTjbAccess())) return needAccountResponse();
  const subject = await connectionSubject((await cookies()).get(SESSION_COOKIE)?.value, 'tiktok');
  const token = subject ? await getTikTokUserTokenForSubject(subject) : null;
  if (!token) return json({ error: 'TikTok is not connected to your TJB account. Connect it in Account.' }, 401);
  return json({
    access_token: token.access_token,
    business_id: String(token.business_id ?? token.open_id),
    expires_at: token.expires_at,
  });
}
