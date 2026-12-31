import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getTikTokUserToken, getTikTokUserTokenForSubject } from '@/lib/tiktok/user-tokens';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { hasTjbAccess } from '@/lib/tjb-gate';
import { openAcct, sealAcct } from '@/lib/tiktok/acct-cookie';

// The TikTok connection belongs to the TJB account, but each browser (and the
// iPhone app) keeps its own reference to it. One that signed in before TikTok
// was connected somewhere else has none, or an old one: give it the account's.
async function fromAccount(store) {
  try {
    const sessionId = store.get(SESSION_COOKIE)?.value;
    if (!sessionId || !(await hasTjbAccess())) return null;
    const subject = await connectionSubject(sessionId, 'tiktok');
    return subject ? await getTikTokUserTokenForSubject(subject) : null;
  } catch {
    return null;
  }
}

export async function GET() {
  const store = await cookies();
  const own = await getTikTokUserToken();
  const token = own ?? await fromAccount(store);
  if (!token) return NextResponse.json({ connected: false });
  const { open_id, business_id, scope } = token;
  const res = NextResponse.json({ connected: true, open_id, business_id, scope });
  // None yet, or one from before cookies were signed.
  if (!own || !openAcct(store.get('acct_token')?.value)) {
    res.cookies.set('acct_token', sealAcct({ open_id, business_id, scope, token_ref: true }), {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 60 * 60 * 24 * 90, path: '/',
    });
  }
  return res;
}
