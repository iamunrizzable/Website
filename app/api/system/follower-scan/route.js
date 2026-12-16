import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SOCQ_BASE = 'https://api.socq.ai';
const MAX_RESULTS = 2000;
const RESULT_PAGE_SIZE = 500;
const TASK_TTL_SECONDS = 60 * 60;
const SNAPSHOT_TTL_SECONDS = 365 * 24 * 60 * 60;
const COST_PER_RESULT_USD = 0.0025;

function accountToken(cookieStore) {
  try {
    const token = JSON.parse(cookieStore.get('acct_token')?.value ?? 'null');
    if (!token?.access_token || (!token.open_id && !token.business_id)) return null;
    if (token.expires_at && Date.now() >= token.expires_at) return null;
    return token;
  } catch {
    return null;
  }
}

async function redisJson(key) {
  const redis = getRedis();
  if (!redis) throw new Error('SNAPSHOT_STORAGE_UNAVAILABLE');
  const value = await redis.get(key);
  return value ? (typeof value === 'string' ? JSON.parse(value) : value) : null;
}

async function saveRedisJson(key, value, ttl) {
  const redis = getRedis();
  if (!redis) throw new Error('SNAPSHOT_STORAGE_UNAVAILABLE');
  await redis.set(key, JSON.stringify(value), { ex: ttl });
}

async function socqRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${SOCQ_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.SOCQ_API_KEY}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || (payload.code !== undefined && ![0, 200].includes(payload.code))) {
    const message = payload?.error?.message ?? payload?.message ?? `HTTP ${response.status}`;
    const error = new Error(String(message).slice(0, 300));
    error.status = response.status;
    throw error;
  }
  return payload.data ?? payload;
}

async function getConnectedAccount(token) {
  const businessId = String(token.business_id ?? token.open_id);
  const fields = encodeURIComponent(JSON.stringify(['username', 'followers_count']));
  const response = await fetch(
    `https://business-api.tiktok.com/open_api/v1.3/business/get/?business_id=${encodeURIComponent(businessId)}&fields=${fields}`,
    {
      headers: { 'Access-Token': token.access_token },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || (payload.code !== undefined && payload.code !== 0)) {
    throw new Error(payload?.message ?? 'TikTok could not load the connected account profile.');
  }
  const data = payload.data ?? {};
  const username = String(data.username ?? '').replace(/^@/, '').trim();
  const followerCount = Number(data.followers_count);
  if (!username || !Number.isFinite(followerCount) || followerCount < 0) {
    throw new Error('TikTok did not return a valid username and follower count.');
  }
  return { username, followerCount };
}

function usernameFromUrl(value) {
  try {
    const url = new URL(value);
    const match = url.pathname.match(/@([^/]+)/);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

function normalizeSocqFollower(item) {
  const actor = item?.related_actor ?? item?.actor ?? {};
  const username = String(actor.username ?? usernameFromUrl(actor.url ?? item?.url) ?? '').trim().replace(/^@/, '');
  const id = String(actor.id || actor.username || username || actor.url || item?.url || '').trim();
  if (!id) return null;
  return {
    id,
    username: username || null,
    display_name: actor.name ?? null,
    profile_url: actor.url ?? item?.url ?? null,
  };
}

async function readAllTaskResults(taskId, initialTask) {
  const items = [...(initialTask.results?.items ?? [])];
  let cursor = initialTask.results?.has_more === true ? initialTask.results?.next_cursor : null;
  if (initialTask.results?.has_more === true && !cursor) throw new Error('Follower provider reported more results without a pagination cursor.');
  let pages = 0;
  while (cursor) {
    if (++pages > 10) throw new Error('Follower provider returned too many result pages; no snapshot was saved.');
    const query = new URLSearchParams({ limit: String(RESULT_PAGE_SIZE), cursor: String(cursor) });
    const page = await socqRequest(`/v1/tasks/${encodeURIComponent(taskId)}?${query}`);
    items.push(...(page.results?.items ?? []));
    cursor = page.results?.has_more === true ? page.results?.next_cursor : null;
    if (page.results?.has_more === true && !cursor) {
      throw new Error('Follower provider reported more results without a pagination cursor.');
    }
  }
  return items;
}

export async function POST(req) {
  if (!(await hasTjbAccess())) return needAccountResponse();

  const token = accountToken(await cookies());
  if (!token) {
    return NextResponse.json({ error: 'TikTok account is not connected or its session expired.' }, { status: 401 });
  }

  if (!process.env.SOCQ_API_KEY) {
    return NextResponse.json({
      error: 'Individual follower scanning needs a SocQ API key. TikTok Business API provides aggregate follower metrics, not individual follower identities.',
      code: 'FOLLOWER_PROVIDER_NOT_CONFIGURED',
    }, { status: 503 });
  }

  const accountKey = createHash('sha256')
    .update(String(token.open_id ?? token.business_id))
    .digest('hex')
    .slice(0, 32);
  const snapshotKey = `tiktok:followers:identity-snapshot:${accountKey}`;
  const pendingKey = `tiktok:followers:identity-pending:${accountKey}`;

  try {
    const account = await getConnectedAccount(token);
    if (account.followerCount > MAX_RESULTS) {
      return NextResponse.json({
        error: `This provider currently caps one follower-list collection at ${MAX_RESULTS.toLocaleString()} profiles. This account has ${account.followerCount.toLocaleString()} followers, so Hallie will not collect an incomplete list or misidentify people as unfollowers.`,
        code: 'FOLLOWER_PROVIDER_LIMIT',
        follower_count: account.followerCount,
        provider_limit: MAX_RESULTS,
      }, { status: 422 });
    }

    const body = await req.json().catch(() => ({}));
    const requestedLimit = Math.max(20, account.followerCount);
    const redis = getRedis();
    if (!redis) return NextResponse.json({ error: 'Persistent snapshot storage is unavailable. No paid scan was started.' }, { status: 503 });
    const pendingValue = await redis.get(pendingKey);
    let taskId = pendingValue ? (typeof pendingValue === 'string' ? JSON.parse(pendingValue) : pendingValue) : null;
    if (!taskId) {
      if (body.authorize_paid_scan !== true) {
        return NextResponse.json({
          requires_confirmation: true,
          username: account.username,
          follower_count: account.followerCount,
          estimated_max_cost_usd: Number((requestedLimit * COST_PER_RESULT_USD).toFixed(2)),
          cost_per_follower_result_usd: COST_PER_RESULT_USD,
          provider: 'SocQ',
          message: 'This scan uses a paid public-data provider. Confirm before starting; the estimate is a maximum based on the connected account follower count, and the final charge is based on returned records.',
        });
      }

      const submitted = await socqRequest('/v1/tiktok/followers-list', {
        method: 'POST',
        body: {
          usernames: [account.username],
          results_limit: requestedLimit,
        },
      });
      taskId = String(submitted.task_id ?? '');
      if (!taskId) throw new Error('Follower provider did not return a task ID.');
      await saveRedisJson(pendingKey, taskId, TASK_TTL_SECONDS);
    }

    const task = await socqRequest(`/v1/tasks/${encodeURIComponent(taskId)}?limit=${RESULT_PAGE_SIZE}`);
    if (task.status === 'failed') {
      const redis = getRedis();
      if (redis) await redis.del(pendingKey);
      throw new Error(task.error_message ?? 'Follower provider task failed.');
    }
    if (task.status !== 'succeeded') {
      return NextResponse.json({
        pending: true,
        username: account.username,
        message: 'The follower scan is still processing. Ask Hallie to check the scan again; it will resume the existing task instead of submitting another paid request.',
      }, { status: 202 });
    }

    const rawItems = await readAllTaskResults(taskId, task);
    const followers = [...new Map(rawItems
      .filter(item => !item.relationship || item.relationship === 'follower')
      .map(normalizeSocqFollower)
      .filter(Boolean)
      .map(item => [item.id, item])).values()]
      .sort((a, b) => String(a.username ?? a.id).localeCompare(String(b.username ?? b.id)));

    if (followers.length < account.followerCount || followers.length > requestedLimit) {
      const redis = getRedis();
      if (redis) await redis.del(pendingKey);
      return NextResponse.json({
        error: `The provider returned ${followers.length.toLocaleString()} profiles, while TikTok reports ${account.followerCount.toLocaleString()} followers. The list is incomplete, so Hallie discarded it and did not update the previous snapshot.`,
        code: 'INCOMPLETE_FOLLOWER_LIST',
        returned: followers.length,
        follower_count: account.followerCount,
      }, { status: 422 });
    }

    const previous = await redisJson(snapshotKey);
    const currentById = new Map(followers.map(item => [item.id, item]));
    const previousById = new Map((Array.isArray(previous?.followers) ? previous.followers : []).map(item => [String(item.id), item]));
    const firstScan = !previous;

    const newFollowers = firstScan ? [] : [...currentById.entries()]
      .filter(([id]) => !previousById.has(id))
      .map(([, item]) => item);
    const unfollowed = firstScan ? [] : [...previousById.entries()]
      .filter(([id]) => !currentById.has(id))
      .map(([, item]) => item);

    const scannedAt = new Date().toISOString();
    await saveRedisJson(snapshotKey, {
      scanned_at: scannedAt,
      username: account.username,
      followers,
    }, SNAPSHOT_TTL_SECONDS);
    await redis.del(pendingKey);

    const chargedCredits = Number(task.credits_amount ?? 0);
    return NextResponse.json({
      username: account.username,
      first_scan: firstScan,
      scanned_at: scannedAt,
      follower_count: followers.length,
      new_followers: newFollowers,
      unfollowed,
      changes_available: !firstScan,
      estimated_cost_usd: Number((followers.length * COST_PER_RESULT_USD).toFixed(2)),
      charged_credits: chargedCredits,
      source: 'SocQ public TikTok follower-list API',
      note: firstScan
        ? 'This is the baseline snapshot. Run another scan later to identify accounts that followed or unfollowed since this scan.'
        : 'Changes are calculated against the previous completed scan.',
    });
  } catch (error) {
    console.error('[system/follower-scan] scan failed:', error.message);
    const status = error.status === 401 || error.status === 402 ? error.status : 502;
    return NextResponse.json({ error: error.message ?? 'Follower scan failed.' }, { status });
  }
}
