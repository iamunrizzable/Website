import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import { getRedis } from '@/lib/tokens';

export const maxDuration = 30;

// Admin only: how full the database is and which key families use the most.
export async function GET(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const redis = getRedis();
  if (!redis?.usage) return NextResponse.json({ error: 'The usage report needs the Redis Cloud connection.' }, { status: 501 });
  try {
    return NextResponse.json(await redis.usage());
  } catch (err) {
    return NextResponse.json({ error: err?.message || 'Could not read usage.' }, { status: 500 });
  }
}
