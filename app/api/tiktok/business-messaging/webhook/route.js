import { NextResponse } from 'next/server';
import crypto from 'crypto';

// TikTok Business Messaging is deliberately paused until the webhook runtime,
// storage, inference provider, support access, and all subprocessors have been
// verified against the US-only data-handling requirement.

function verifyTikTokSignature(rawBody, signatureHeader, clientSecret) {
  if (!clientSecret || typeof clientSecret !== 'string' || !clientSecret.trim()) return false;
  if (!signatureHeader) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((part) => {
      const [k, ...rest] = part.split('=');
      return [k.trim(), rest.join('=').trim()];
    })
  );
  const timestamp = parts.t;
  const signature = parts.s;
  if (!timestamp || !signature || !/^([a-f0-9]{64})$/i.test(signature)) return false;

  const timestampNumber = Number(timestamp);
  if (!Number.isSafeInteger(timestampNumber)) return false;
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - timestampNumber);
  if (ageSeconds > 300) return false;

  const expected = crypto.createHmac('sha256', clientSecret).update(`${timestamp}.${rawBody}`).digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

export async function POST(request) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-tiktok-signature');

  if (!verifyTikTokSignature(rawBody, signature, process.env.TIKTOK_CLIENT_SECRET)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let payload;
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }

  // TikTok's endpoint verification challenge contains no message payload and
  // remains available while message processing is paused.
  if (payload?.challenge) {
    return Response.json({ challenge: payload.challenge });
  }

  // Do not persist, log, or forward protected message content through the
  // current unverified Vercel/Redis/provider path.
  return NextResponse.json({
    ok: false,
    error: 'TikTok message processing is temporarily disabled pending US-only infrastructure verification',
  }, { status: 503 });
}

export async function GET(request) {
  const challenge = request.nextUrl?.searchParams?.get('challenge');
  if (challenge) return Response.json({ challenge });
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-webhook',
    status: 'paused-pending-us-only-infrastructure-verification',
  });
}
