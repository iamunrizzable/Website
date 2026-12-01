import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { isAdminSessionValid } from '@/lib/auth';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { accountForLogin, deviceAllowed, DEVICE_COOKIE } from '@/lib/hallie-accounts';

// Hallie's chat and the TikTok moderation system are for people with a TJB
// account (the admin session also counts). Fails closed: if the check cannot
// be made, the answer is no.
export async function hasTjbAccess() {
  try {
    const store = await cookies();
    if (await isAdminSessionValid(store)) return true;
    const sessionId = store.get(SESSION_COOKIE)?.value;
    if (!sessionId) return false;
    const accountId = await connectionSubject(sessionId, 'account');
    if (!accountId) return false;
    const acct = await accountForLogin(accountId);
    if (!acct || acct.banned || acct.deactivated) return false;
    return await deviceAllowed(accountId, store.get(DEVICE_COOKIE)?.value);
  } catch {
    return false;
  }
}

export function needAccountResponse() {
  return NextResponse.json({ error: 'Create or sign in to a TJB account first.', needAccount: true }, { status: 401 });
}
