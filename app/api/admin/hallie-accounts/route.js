import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import { listAccounts, banAccountEverywhere, unbanAccount, applyReset, adminChangeUsername, adminChangeEmail, adminDeleteAccount, adminLogOut, listDeviceSessions, listAllDevices, adminLogOutDevice } from '@/lib/hallie-accounts';

// Admin only (awaited on every method): list Hallie accounts, ban or unban.
export async function GET(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ accounts: await listAccounts() });
}

export async function POST(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id, action, reason, target, newPassword, value, deviceId } = await request.json().catch(() => ({}));
  if (typeof id !== 'string') return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  if (action === 'ban') {
    const out = await banAccountEverywhere(id, typeof reason === 'string' && reason.trim() ? reason : 'Banned by admin');
    return out ? NextResponse.json({ ok: true, ...out }) : NextResponse.json({ error: 'No such account' }, { status: 404 });
  }
  if (action === 'unban') {
    return NextResponse.json({ ok: await unbanAccount(id) });
  }
  if (action === 'username' || action === 'email' || action === 'delete' || action === 'logout') {
    const out = action === 'username' ? await adminChangeUsername(id, value)
      : action === 'email' ? await adminChangeEmail(id, value)
        : action === 'logout' ? await adminLogOut(id)
          : await adminDeleteAccount(id);
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error || 'Failed.' }, { status: 400 });
  }
  if (action === 'devices') return NextResponse.json({ devices: await listDeviceSessions(id), seen: await listAllDevices(id) });
  if (action === 'logout-device') {
    const out = await adminLogOutDevice(id, deviceId);
    return out.ok ? NextResponse.json({ ok: true, devices: await listDeviceSessions(id), seen: await listAllDevices(id) }) : NextResponse.json({ error: out.error }, { status: 400 });
  }
  if (action === 'reset') {
    const out = await applyReset(id, target, typeof newPassword === 'string' ? newPassword : '');
    return out.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: out.error || 'Reset failed.' }, { status: 400 });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
