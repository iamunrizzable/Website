import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { callHallieLLM, hallieLLMConfigured } from '@/lib/hallie-llm';
import {
  getConversationHistory,
  appendToConversation,
  checkRateLimit,
  withinMessagingWindow,
  needsHumanApproval,
  queueForHumanApproval,
  isMessageSeen,
  markMessageSeen,
} from '@/lib/tiktok-messaging';

const SYSTEM_PROMPT = `You are Hallie™, the official AI creator support assistant for TJB Management Inc.
You help TikTok LIVE creators with RTMP access, ban appeals, growth strategy, and general agency support.
Keep replies short, clear, and professional. Never invent account details. If the request needs a human (refunds, legal, complex ban appeals), say so and offer to escalate.
Do not promise specific outcomes on TikTok bans or payouts.`;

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

// TikTok challenge verification (common on first webhook registration).
function handleChallenge(req, body) {
  const challenge =
    body?.challenge ??
    body?.hub?.challenge ??
    req.nextUrl?.searchParams?.get('challenge') ??
    req.nextUrl?.searchParams?.get('hub.challenge');
  if (challenge) {
    return new NextResponse(String(challenge), { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return null;
}

// Optional signature check. TikTok typically sends X-TikTok-Signature.
// We verify only when TIKTOK_BUSINESS_SECRET is set; otherwise we log and continue
// so sandbox/mock testing still works.
function verifySignature(req, rawBody) {
  const secret = process.env.TIKTOK_BUSINESS_SECRET;
  const signature = req.headers.get('x-tiktok-signature') || req.headers.get('x-tiktok-signature');
  if (!secret || !signature) return true; // skip when not configured
  try {
    const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(signature.replace(/^sha256=/, '')));
  } catch {
    return false;
  }
}

async function processMessage(extracted) {
  if (!extracted.text || !extracted.key) {
    console.log('[tiktok-webhook] no text or conversation key, skipping');
    return;
  }

  if (extracted.messageId && (await isMessageSeen(extracted.messageId))) {
    console.log('[tiktok-webhook] duplicate message_id, skipping', extracted.messageId);
    return;
  }
  if (extracted.messageId) await markMessageSeen(extracted.messageId);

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

export async function POST(req) {
  const rawBody = await req.text();
  let body = {};
  try {
    body = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json({ ok: true, note: 'invalid JSON' }, { status: 200 });
  }

  const challengeRes = handleChallenge(req, body);
  if (challengeRes) return challengeRes;

  if (!verifySignature(req, rawBody)) {
    console.warn('[tiktok-webhook] signature mismatch');
    return NextResponse.json({ ok: false, error: 'invalid signature' }, { status: 401 });
  }

  const extracted = extractMessage(body);

  // Process fully before returning 200 so the serverless function is not
  // terminated early on Vercel. Grok is expected to respond well inside
  // TikTok's webhook timeout. If we later need true background work we can
  // switch to waitUntil from @vercel/functions.
  try {
    await processMessage(extracted);
  } catch (err) {
    console.error('[tiktok-webhook] processing error:', err.message);
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function GET(req) {
  const challengeRes = handleChallenge(req, {});
  if (challengeRes) return challengeRes;
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-webhook',
    providers: ['xai-grok', 'openrouter', 'groq'],
  });
}
