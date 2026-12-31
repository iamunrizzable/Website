import { NextResponse } from 'next/server';
import { isValidAdminKey } from '@/lib/auth';
import {
  getConversationHistory,
  appendToConversation,
  consecutiveOutboundCount,
  canSendAnotherReply,
  withinMessagingWindow,
} from '@/lib/tiktok-messaging';

// Test-only route, for the admin. It writes to message history, so nobody else may call it. Disable in production by setting TIKTOK_MSG_TEST_ENABLED=false
// or by removing this file before going live.
//
// Actions:
//   inject-assistant  — append N assistant messages (does not reset consecutive count)
//   inject-user       — append a user message (resets consecutive count + 48h window)
//   check             — return current consecutive count, window status, and whether another reply is allowed
//   attempt-outbound  — simulate an outbound send; returns blocked if 10 consecutive reached

function enabled() {
  return process.env.TIKTOK_MSG_TEST_ENABLED !== 'false';
}

export async function POST(req) {
  if (!enabled()) {
    return NextResponse.json({ error: 'test endpoint disabled' }, { status: 403 });
  }

  if (!(await isValidAdminKey(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const { action, conversationId, count = 1, text } = body;
  if (!conversationId) {
    return NextResponse.json({ error: 'conversationId required' }, { status: 400 });
  }

  if (action === 'inject-assistant') {
    for (let i = 0; i < Math.min(Number(count) || 0, 20); i++) {
      await appendToConversation(conversationId, 'assistant', text || `outbound ${i + 1}`);
    }
  } else if (action === 'inject-user') {
    await appendToConversation(conversationId, 'user', text || 'user reply');
  } else if (action === 'attempt-outbound') {
    const history = await getConversationHistory(conversationId);
    if (!canSendAnotherReply(history)) {
      return NextResponse.json({
        ok: false,
        blocked: true,
        reason: '10 consecutive replies reached',
        consecutive: consecutiveOutboundCount(history),
      });
    }
    await appendToConversation(conversationId, 'assistant', text || 'outbound attempt');
  } else if (action !== 'check') {
    return NextResponse.json({ error: 'unknown action' }, { status: 400 });
  }

  const history = await getConversationHistory(conversationId);
  return NextResponse.json({
    ok: true,
    conversationId,
    consecutiveOutbound: consecutiveOutboundCount(history),
    canSendAnother: canSendAnotherReply(history),
    within48hWindow: withinMessagingWindow(history),
    historyLength: history.length,
  });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: 'tiktok-business-messaging-test-limits',
    enabled: enabled(),
    actions: ['inject-assistant', 'inject-user', 'check', 'attempt-outbound'],
  });
}
