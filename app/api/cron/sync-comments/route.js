import { NextResponse } from 'next/server';
import { syncComments } from '@/lib/sync';
import { isValidCronSecret } from '@/lib/auth';

// GET /api/cron/sync-comments
// Called by Vercel Cron once a day. Hides the comments the filters and rules catch.
export async function GET(request) {
  if (!isValidCronSecret(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const results = await syncComments({ autoHide: true });
    if (results.problems.length) console.error('[cron/sync-comments] TikTok refused', results.problems.length, 'requests:', results.problems[0]);
    return NextResponse.json({ synced: results.length, refused: results.problems.length, ts: Date.now() });
  } catch (err) {
    if (err.message === 'ACCOUNT_NOT_AUTHENTICATED') {
      return NextResponse.json({ error: err.message, synced: 0 }, { status: 200 });
    }
    console.error('[cron/sync-comments]', err.message);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
