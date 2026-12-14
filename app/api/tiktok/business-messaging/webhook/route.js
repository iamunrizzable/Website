import { NextResponse, after } from 'next/server';
import { callHallieLLM, hallieLLMConfigured } from '@/lib/hallie-llm';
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

// Parse common TikTok Business Messaging webhook shapes.
// Real payloads vary; this handles the most common fields and a mock sample.
function extractMessage(body) {
  const event = body?.event ?? body?.data ?? body ?? {};
  const message = event.message ?? event.content ?? event.text ?? body.message ?? '';
  const conversationId =
    event.conversation_id ??
    event.conversationId ??
    body.conversation_id ??
    body.conversationId ??
    null;
  const openId =
    event.sender_open_id ??
    event.open_id ??
    event.from_user_id ??
    body.sender_open_id ??
    body.open_id ??
    null;
  const text = typeof message === 'string' ? message : message?.text ?? message?.content ?? '';
  return {
    text: String(text || '').trim(),
    conversationId: conversationId ? String(conversationId) : null,
    openId: openId ? String(openId) : null,
    key: conversationId || openId || null,
  };
}

export async function POST(req) {
  // Always acknowledge quickly so TikTok does not retry.
  let body = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: true, note: 'empty or invalid JSON' }, { status: 200 });
  }

  const extracted = extractMessage(body);

  // Process asynchronously after the 200 is sent when possible.
  after(async () => {
    try {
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
        // Optional: queue a template instead of free-form reply
        return;
      }

      await appendToConversation(extracted.key, 'user', extracted.text);

      if (needsHumanApproval(extracted.text)) {
        await queueForHumanApproval({
          conversationId: extracted.conversationId,
          openId: extracted.openId,
          text: extracted.text,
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

      // TODO: once Business Messaging credentials are allowlisted, POST the reply
      // back to TikTok's messaging API here. For now we only store it.
      console.log('[tiktok-webhook] generated reply for', extracted.key, reply.slice(0, 120));
    } catch (err) {
      console.error('[tiktok-webhook] processing error:', err.message);
    }
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}

// Simple health check for sandbox / reviewers
export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-webhook',
    providers: ['xai-grok', 'openrouter', 'groq'],
  });
}
