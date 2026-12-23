import { NextResponse } from 'next/server';
import { isValidCronSecret } from '@/lib/auth';
import { refreshAllTikTokUserTokens } from '@/lib/tiktok/user-tokens';

export const maxDuration = 60;
export const runtime = 'nodejs';

// Runs daily in production. Refresh tokens rotate before TikTok's
// provider-defined refresh-token lifetime; access tokens refresh on demand.
export async function GET(request) {
  if (!isValidCronSecret(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const result = await refreshAllTikTokUserTokens();
    return NextResponse.json({ ok: true, ...result, ts: Date.now() });
  } catch (error) {
    console.error('[cron/refresh-tiktok-tokens]', error?.message ?? error);
    return NextResponse.json({ ok: false, error: 'TikTok token refresh job failed.' }, { status: 500 });
  }
}
