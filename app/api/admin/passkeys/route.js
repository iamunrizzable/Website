import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import { listPasskeys, publicPasskey, beginRegistration, finishRegistration, removePasskey } from '@/lib/webauthn';

// Manage admin passkeys. Admin session required on every method (awaited).
// Registering is only possible while signed in, which needed password + code
// (+ an existing passkey, once one exists).
async function guard(request) {
  if (!(await isValidAdminKey(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return null;
}

export async function GET(request) {
  const denied = await guard(request);
  if (denied) return denied;
  const keys = await listPasskeys('admin');
  return NextResponse.json({
    passkeys: keys.map(publicPasskey),
    requiredAtLogin: process.env.ADMIN_PASSKEY_REQUIRED !== 'false',
  });
}

export async function POST(request) {
  const denied = await guard(request);
  if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  try {
    if (body.action === 'options') {
      const out = await beginRegistration(request, 'admin', { owner: 'admin', userName: 'admin', userDisplayName: 'TJB Admin' });
      return NextResponse.json(out);
    }
    if (body.action === 'verify') {
      const passkey = await finishRegistration(request, 'admin', {
        owner: 'admin', token: body.token, response: body.response, name: body.name,
      });
      return NextResponse.json({ ok: true, passkey });
    }
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Passkey could not be added.' }, { status: 400 });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}

export async function DELETE(request) {
  const denied = await guard(request);
  if (denied) return denied;
  const { id } = await request.json().catch(() => ({}));
  if (typeof id !== 'string') return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const ok = await removePasskey('admin', id, 'admin');
  return NextResponse.json({ ok });
}
