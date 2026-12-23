import { NextResponse } from 'next/server';
import { clearSessionCookie, SESSION_COOKIE, unlinkProvider } from '@/lib/hallie-identity';
import { cookies } from 'next/headers';
import { clearTikTokUserToken } from '@/lib/tiktok/user-tokens';

export async function POST() {
  const cookieStore = await cookies();
  let subject = null;
  try {
    const token = JSON.parse(cookieStore.get('acct_token')?.value ?? 'null');
    subject = String(token?.business_id || token?.open_id || '') || null;
  } catch { /* malformed cookie: still clear it */ }
  if (subject) await clearTikTokUserToken(subject).catch((error) => {
    console.error('[tiktok-disconnect] Could not clear stored TikTok credentials:', error?.message ?? error);
  });
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (sessionId) await unlinkProvider(sessionId, 'tiktok').catch((error) => {
    console.error('[tiktok-disconnect] Could not unlink TikTok identity:', error?.message ?? error);
  });
  const response = NextResponse.json({ ok: true });
  response.cookies.set('acct_token', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  });
  clearSessionCookie(response);
  return response;
}
