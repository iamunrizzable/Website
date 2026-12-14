// Conversation memory + guardrails for TikTok Business Messaging webhooks.
// Keyed by conversation_id (preferred) or sender open_id.
// Uses the same Redis helper as the rest of the site (lib/tokens.js).
//
// TikTok Business Messaging limits (enforced here):
//   - 10 QPS for messaging operations (global)
//   - 48-hour reply window from the last user message
//   - Max 10 consecutive outbound messages before the user must reply again

import { getRedis } from '@/lib/tokens';

const HISTORY_PREFIX = 'tiktok:msg:history:';
const QPS_KEY = 'tiktok:msg:qps';
const SEEN_PREFIX = 'tiktok:msg:seen:';
const APPROVAL_QUEUE = 'tiktok:msg:approval_queue';
const HISTORY_TTL = 30 * 24 * 60 * 60; // 30 days
const SEEN_TTL = 60 * 60 * 24;
const MAX_HISTORY = 20;
const MAX_QPS = 10;
const QPS_WINDOW_SEC = 1;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const MAX_CONSECUTIVE_OUTBOUND = 10;

function historyKey(id) {
  return `${HISTORY_PREFIX}${id}`;
}
function seenKey(messageId) {
  return `${SEEN_PREFIX}${messageId}`;
}

export async function getConversationHistory(id) {
  if (!id) return [];
  const redis = getRedis();
  if (!redis) return [];
  const raw = await redis.get(historyKey(id));
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function appendToConversation(id, role, content) {
  if (!id || !content) return;
  const redis = getRedis();
  const history = await getConversationHistory(id);
  history.push({ role, content: String(content).slice(0, 4000), ts: Date.now() });
  const trimmed = history.slice(-MAX_HISTORY);
  if (redis) {
    await redis.set(historyKey(id), JSON.stringify(trimmed), { ex: HISTORY_TTL });
  }
}

export async function isMessageSeen(messageId) {
  if (!messageId) return false;
  const redis = getRedis();
  if (!redis) return false;
  const exists = await redis.exists(seenKey(messageId));
  return exists === 1;
}

export async function markMessageSeen(messageId) {
  if (!messageId) return;
  const redis = getRedis();
  if (!redis) return;
  await redis.set(seenKey(messageId), '1', { ex: SEEN_TTL });
}

// Global 10 QPS limit for messaging operations.
// Returns { allowed: boolean, reason?: string }
export async function checkQpsLimit() {
  const redis = getRedis();
  if (!redis) return { allowed: true };
  const current = Number(await redis.get(QPS_KEY)) || 0;
  if (current >= MAX_QPS) {
    return { allowed: false, reason: 'qps_limit' };
  }
  await redis.incr(QPS_KEY);
  await redis.expire(QPS_KEY, QPS_WINDOW_SEC);
  return { allowed: true };
}

// 48-hour reply window from the last user message.
export function withinMessagingWindow(history) {
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  if (!lastUser?.ts) return true;
  return Date.now() - lastUser.ts < FORTY_EIGHT_HOURS_MS;
}

// Max 10 consecutive outbound (assistant) messages before the user must reply.
export function consecutiveOutboundCount(history) {
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'assistant') count++;
    else if (history[i].role === 'user') break;
  }
  return count;
}

export function canSendAnotherReply(history) {
  return consecutiveOutboundCount(history) < MAX_CONSECUTIVE_OUTBOUND;
}

const HUMAN_KEYWORDS = /\b(refund|lawsuit|legal|attorney|ban appeal|human|manager|escalate|complaint)\b/i;

export function needsHumanApproval(text) {
  if (process.env.TIKTOK_MSG_REQUIRE_APPROVAL === 'true') return true;
  return HUMAN_KEYWORDS.test(text || '');
}

export async function queueForHumanApproval(entry) {
  const redis = getRedis();
  const item = { ...entry, queuedAt: Date.now() };
  if (redis) {
    await redis.lpush(APPROVAL_QUEUE, JSON.stringify(item));
    await redis.ltrim(APPROVAL_QUEUE, 0, 99);
  }
  console.log('[tiktok-msg] queued for human approval:', item.conversationId || item.openId);
}

export async function getApprovalQueue(limit = 20) {
  const redis = getRedis();
  if (!redis) return [];
  const raw = await redis.lrange(APPROVAL_QUEUE, 0, limit - 1);
  return (raw ?? []).map((e) => (typeof e === 'string' ? JSON.parse(e) : e));
}
