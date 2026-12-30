import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { takeAppLoginCode } from '@/lib/tokens';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { SESSION_COOKIE, applySessionCookie, connectProvider } from '@/lib/hallie-identity';
import { readAppleAppToken } from '@/lib/apple-app-token';

// Connects Google, Apple or X to the TJB account signed in on the iPhone app.
//   { provider: 'apple', identityToken } - from the phone's own Apple sheet
//   { code, verifier }                   - Google / X: the one-time code the
//       site's sign-in handed back, which only works with the secret the app
//       kept. The connection is made here, with the app's own login, so a
//       sign-in someone else started can never attach to this account.
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
  if (req.headers.get('x-hallie-app') !== '1') return json({ error: 'Not allowed' }, 403);
  if (!(await hasTjbAccess())) return needAccountResponse();
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }

  let link = null;
  try {
    if (body?.provider === 'apple') {
      const apple = await readAppleAppToken(body.identityToken);
      if (!apple) return json({ error: 'Apple sign-in could not be verified.' }, 401);
      link = { provider: 'apple', subject: apple.subject, label: apple.email || 'Apple' };
    } else {
      const { code, verifier } = body ?? {};
      if (typeof code !== 'string' || !/^[a-f0-9]{32}$/.test(code)) return json({ error: 'Invalid code' }, 400);
      if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(verifier)) return json({ error: 'Invalid verifier' }, 400);
      const parked = await takeAppLoginCode(code);
      if (parked?.token?.kind !== 'link') return json({ error: 'That sign-in expired. Try again.' }, 400);
      const a = Buffer.from(crypto.createHash('sha256').update(verifier).digest('hex'));
      const b = Buffer.from(String(parked.challenge ?? ''));
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: 'That sign-in could not be verified.' }, 400);
      link = parked.token;
    }
    const sessionId = await connectProvider({
      currentId: (await cookies()).get(SESSION_COOKIE)?.value, provider: link.provider, subject: link.subject, label: link.label,
    });
    const res = json({ ok: true });
    applySessionCookie(res, sessionId);
    return res;
  } catch (err) {
    return json({ error: err?.message || 'Could not connect that account.' }, 400);
  }
}
