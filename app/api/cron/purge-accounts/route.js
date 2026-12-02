import { NextResponse } from 'next/server';
import { isValidCronSecret } from '@/lib/auth';
import { purgeDeactivatedAccounts } from '@/lib/hallie-accounts';

export const maxDuration = 30;

// GET /api/cron/purge-accounts — runs daily. Permanently deletes TJB accounts
// whose 30-day deletion window (set when the owner chose "delete account") has
// passed, along with their saved chats.
export async function GET(request) {
  if (!isValidCronSecret(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await purgeDeactivatedAccounts()) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 200 });
  }
}
