import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { waitUntil } from '@vercel/functions';
import { callHallieLLM, hallieLLMConfigured } from '@/lib/hallie-llm';
import { getRedis } from '@/lib/tokens';
import {
  getConversationHistory,
  appendToConversation,
  checkRateLimit,
  withinMessagingWindow,
  needsHumanApproval,
  queueForHumanApproval,
} from '@/lib/tiktok-messaging';

const SYSTEM_PROMPT = `You are Hallie™, the official AI creator support assistant for TJB Management Inc.
You help TikTok LIVE creators with RTMP access, ban appeals, growth strategy, and general agency support.
Keep replies short, clear, and professional. Never invent account details. If the request needs a human (refunds, legal, complex ban appeals), say so and offer to escalate.
Do not promise specific outcomes on TikTok bans or payouts.`;

function verifyTikTokSignature(rawBody, signatureHeader, clientSecret) {
  if (!clientSecret) return true; // Skip in mock/local mode when secret isn't set
  if (!signatureHeader) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((part) => {
      const [k, ...rest] = part.split('=');
      return [k.trim(), rest.join('=').trim()];
    })
  );
  const timestamp = parts.t;
  const signature = parts.s;
  if (!timestamp || !signature) return false;

  // Reject stale payloads (>5 minutes old) to prevent replay attacks
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (ageSeconds > 300) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac('sha256', clientSecret)
    .update(signedPayload)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(expected, 'hex')
    );
  } catch {
    return false;
  }
}

async function isDuplicateMessage(redis, messageId) {
  if (!messageId || !redis) return false;
  // SET NX returns 'OK' only on the first delivery; expires after 24 hours
  const acquired = await redis.set(`tiktok:dedup:${messageId}`, '1', {
    nx: true,
    ex: 86400,
  });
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

  const rate = await checkRateLimit(extracted.key);
  if (!rate.allowed) {
    console.log('[tiktok-webhook] rate limited', extracted.key);
    return;
  }

  const history = await getConversationHistory(extracted.key);
  if (!withinMessagingWindow(history)) {
    console.log('[tiktok-webhook] outside 24h messaging window', extracted.key);
    return;
  }

  await appendToConversation(extracted.key, 'user', extracted.text);

  if (needsHumanApproval(extracted.text)) {
    await queueForHumanApproval({
      conversationId: extracted.conversationId,
      openId: extracted.openId,
      text: extracted.text,
      messageId: extracted.messageId,
    });
    return;
  }

  if (!hallieLLMConfigured()) {
    console.warn('[tiktok-webhook] no LLM configured');
    return;
  }

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: extracted.text },
  ];

  const reply = await callHallieLLM(messages, { maxTokens: 400, prefer: 'xai' });
  await appendToConversation(extracted.key, 'assistant', reply);
  console.log('[tiktok-webhook] generated reply for', extracted.key, reply.slice(0, 120));
  // TODO: POST reply back to TikTok messaging API once allowlisted.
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

  // Echo challenge if TikTok sends a POST verification event
  if (payload.challenge) {
    return Response.json({ challenge: payload.challenge });
  }

  const redis = getRedis();
  const messageId = payload?.event?.message_id || payload?.message_id;
  if (await isDuplicateMessage(redis, messageId)) {
    return Response.json({ ok: true, deduplicated: true });
  }

  // Return 200 immediately while running Hallie's LLM + Redis pipeline in the background
  waitUntil(
    processIncomingTikTokMessage(payload).catch((err) => {
      console.error('[Hallie TikTok Webhook Error]', err);
    })
  );

  return Response.json({ ok: true });
}

export async function GET(request) {
  const challenge = request.nextUrl?.searchParams?.get('challenge');
  if (challenge) {
    return Response.json({ challenge });
  }
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-webhook',
    providers: ['xai-grok', 'openrouter', 'groq'],
  });
}
