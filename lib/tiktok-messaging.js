// Conversation memory + guardrails for TikTok Business Messaging webhooks.
// Keyed by conversation_id (preferred) or sender open_id.
// Uses the same Redis helper as the rest of the site (lib/tokens.js).

import { getRedis } from '@/lib/tokens';

const HISTORY_PREFIX = 'tiktok:msg:history:';
const RATE_PREFIX = 'tiktok:msg:rate:';
const SEEN_PREFIX = 'tiktok:msg:seen:';
const APPROVAL_QUEUE = 'tiktok:msg:approval_queue';
const HISTORY_TTL = 30 * 24 * 60 * 60; // 30 days
const SEEN_TTL = 60 * 60 * 24; // 24h — enough to absorb TikTok retries
const MAX_HISTORY = 20;
const RATE_WINDOW_SEC = 60 * 60;
const MAX_PER_HOUR = 12;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function historyKey(id) {
  return `${HISTORY_PREFIX}${id}`;
}
function rateKey(id) {
  return `${RATE_PREFIX}${id}`;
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

// Returns true if this message_id was already processed (TikTok retry).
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

export async function checkRateLimit(id) {
  if (!id) return { allowed: true };
  const redis = getRedis();
  if (!redis) return { allowed: true };
  const key = rateKey(id);
  const current = Number(await redis.get(key)) || 0;
  if (current >= MAX_PER_HOUR) {
    return { allowed: false, reason: 'rate_limit' };
  }
  await redis.incr(key);
  await redis.expire(key, RATE_WINDOW_SEC);
  return { allowed: true };
}

export function withinMessagingWindow(history) {
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  if (!lastUser?.ts) return true;
  return Date.now() - lastUser.ts < TWENTY_FOUR_HOURS_MS;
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
