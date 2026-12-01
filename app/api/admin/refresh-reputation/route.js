import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import { refreshTorList, refreshVpnLists, refreshPrivateRelayList } from '@/lib/reputation/ipLists';

export const maxDuration = 60;

// Admin only: rebuild the Tor/VPN/datacenter/Private Relay lists now instead
// of waiting for the daily job (the lists are stored compressed).
export async function POST(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const out = { errors: [] };
  for (const [name, fn] of [['tor', refreshTorList], ['vpn', refreshVpnLists], ['privateRelay', refreshPrivateRelayList]]) {
    try { out[name] = await fn(); } catch (err) { out.errors.push(`${name}: ${err.message}`); }
  }
  return NextResponse.json(out);
}
