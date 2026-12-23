import { NextResponse } from 'next/server';
import { clearSessionCookie, SESSION_COOKIE, unlinkProvider } from '@/lib/hallie-identity';
import { cookies } from 'next/headers';

export async function POST() {
  const cookieStore = await cookies();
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
