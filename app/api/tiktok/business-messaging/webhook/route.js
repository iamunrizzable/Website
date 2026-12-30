import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { waitUntil } from '@vercel/functions';
import { getRedis } from '@/lib/tokens';
import { appendToConversation, checkQpsLimit, queueForHumanApproval } from '@/lib/tiktok-messaging';

// TikTok messages never go to an AI company. Each one waits in the queue for a person.
function verifyTikTokSignature(rawBody, signatureHeader, clientSecret) {
  if (!clientSecret || !signatureHeader) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((part) => {
      const [k, ...rest] = part.split('=');
      return [k.trim(), rest.join('=').trim()];
    })
  );
  const timestamp = parts.t;
  const signature = parts.s;
  if (!timestamp || !signature) return false;

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (ageSeconds > 300) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = crypto.createHmac('sha256', clientSecret).update(signedPayload).digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

async function isDuplicateMessage(redis, messageId) {
  if (!messageId || !redis) return false;
  const acquired = await redis.set(`tiktok:dedup:${messageId}`, '1', { nx: true, ex: 86400 });
  return acquired === null;
}

function extractMessage(body) {
  const event = body?.event ?? body?.data ?? body ?? {};
  const message = event.message ?? event.content ?? event.text ?? body.message ?? '';
  const conversationId =
    event.conversation_id ?? event.conversationId ?? body.conversation_id ?? body.conversationId ?? null;
  const openId =
    event.sender_open_id ?? event.open_id ?? event.from_user_id ?? body.sender_open_id ?? body.open_id ?? null;
  const messageId =
    event.message_id ?? event.messageId ?? body.message_id ?? body.messageId ?? body.id ?? null;
  const text = typeof message === 'string' ? message : message?.text ?? message?.content ?? '';
  return {
    text: String(text || '').trim(),
    conversationId: conversationId ? String(conversationId) : null,
    openId: openId ? String(openId) : null,
    messageId: messageId ? String(messageId) : null,
    key: conversationId || openId || null,
  };
}

async function processIncomingTikTokMessage(payload) {
  const extracted = extractMessage(payload);
  if (!extracted.text || !extracted.key) {
    console.log('[tiktok-webhook] no text or conversation key, skipping');
    return;
  }

  // Global 10 QPS limit for messaging operations
  const qps = await checkQpsLimit();
  if (!qps.allowed) {
    console.log('[tiktok-webhook] 10 QPS limit hit');
    return;
  }

  await appendToConversation(extracted.key, 'user', extracted.text);
  await queueForHumanApproval({
    conversationId: extracted.conversationId,
    openId: extracted.openId,
    text: extracted.text,
    messageId: extracted.messageId,
  });
}

export async function POST(request) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-tiktok-signature');

  if (!verifyTikTokSignature(rawBody, signature, process.env.TIKTOK_CLIENT_SECRET)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let payload = {};
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ ok: true, note: 'invalid JSON' }, { status: 200 });
  }

  if (payload.challenge) {
    return Response.json({ challenge: payload.challenge });
  }

  const redis = getRedis();
  const messageId = payload?.event?.message_id || payload?.message_id;
  if (await isDuplicateMessage(redis, messageId)) {
    return Response.json({ ok: true, deduplicated: true });
  }

  waitUntil(
    processIncomingTikTokMessage(payload).catch((err) => {
      console.error('[Hallie TikTok Webhook Error]', err);
    })
  );

  return Response.json({ ok: true });
}

export async function GET(request) {
  const challenge = request.nextUrl?.searchParams?.get('challenge');
  if (challenge) return Response.json({ challenge });
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-webhook',
    limits: { qps: 10, replyWindowHours: 48, maxConsecutiveOutbound: 10 },
  });
}
