import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import { getBlockedIps, removeBlockedIp } from '@/lib/tokens';

// Banned IP addresses ("household bans", lib/tokens.js addBlockedIp). Created
// with a device ban from /admin/visitor/list; listed and lifted here. Admin only.
export async function GET(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ ips: await getBlockedIps() });
}

export async function DELETE(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const key = new URL(request.url).searchParams.get('key');
  if (!key) return NextResponse.json({ error: 'Missing key' }, { status: 400 });
  await removeBlockedIp(key);
  return NextResponse.json({ ok: true });
}
