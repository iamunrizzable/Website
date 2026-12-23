import { NextResponse } from 'next/server';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';

export async function GET() {
  const raw = (await import('next/headers')).cookies;
  const cookieStore = await raw();
  if (!cookieStore.get('acct_token')?.value) return NextResponse.json({ connected: false });
  const token = await getTikTokUserToken();
  if (!token) return NextResponse.json({ connected: false });
  return NextResponse.json({ connected: true, open_id: token.open_id, business_id: token.business_id, scope: token.scope });
}
