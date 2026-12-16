import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SNAPSHOT_TTL_SECONDS = 365 * 24 * 60 * 60;
const MAX_PAGES = 50;
const MAX_FOLLOWERS = 5000;
const memorySnapshots = new Map();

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

function extractRows(payload) {
  const data = payload?.data ?? payload;
  const rows = data?.followers ?? data?.list ?? data?.items ?? data?.users;
  return Array.isArray(rows) ? rows : null;
}

function normalizeFollower(row) {
  if (!row || typeof row !== 'object') return null;
  const username = String(row.username ?? row.unique_id ?? row.uniqueId ?? row.handle ?? '').trim().replace(/^@/, '');
  const stableId = String(row.user_id ?? row.id ?? row.open_id ?? row.sec_uid ?? row.secUid ?? username).trim();
  if (!username || !stableId) return null;
  return { id: stableId, username, display_name: String(row.display_name ?? row.nickname ?? row.name ?? '').trim() || null };
}

function parseProviderUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

async function readSnapshot(key) {
  try {
    const redis = getRedis();
    if (redis) {
      const value = await redis.get(key);
      if (value) return typeof value === 'string' ? JSON.parse(value) : value;
    }
  } catch (error) {
    console.error('[system/follower-scan] snapshot read failed:', error.message);
  }
  return memorySnapshots.get(key) ?? null;
}

async function writeSnapshot(key, snapshot) {
  try {
    const redis = getRedis();
    if (redis) {
      await redis.set(key, JSON.stringify(snapshot), { ex: SNAPSHOT_TTL_SECONDS });
      return true;
    }
  } catch (error) {
    console.error('[system/follower-scan] snapshot write failed:', error.message);
  }
  memorySnapshots.set(key, snapshot);
  return false;
}

async function fetchFollowerSnapshot(username, endpoint, apiToken) {
  const followers = new Map();
  let cursor = '';
  let previousCursor = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(endpoint);
    url.searchParams.set('username', username);
    url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set('cursor', cursor);

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || (payload.code !== undefined && payload.code !== 0)) {
      const detail = payload?.message ?? payload?.error ?? `HTTP ${response.status}`;
      throw new Error(`FOLLOWER_PROVIDER_ERROR: ${String(detail).slice(0, 300)}`);
    }

    const rows = extractRows(payload);
    if (!rows) throw new Error('FOLLOWER_PROVIDER_FORMAT: expected data.followers, data.list, data.items, or data.users.');
    for (const raw of rows) {
      const follower = normalizeFollower(raw);
      if (follower) followers.set(follower.id, follower);
      if (followers.size > MAX_FOLLOWERS) throw new Error(`FOLLOWER_LIMIT: more than ${MAX_FOLLOWERS} followers; refusing to save an incomplete snapshot.`);
    }

    const data = payload.data ?? payload;
    const hasMore = Boolean(data.has_more ?? data.hasMore ?? data.pagination?.has_more);
    const next = data.next_cursor ?? data.nextCursor ?? data.cursor ?? data.pagination?.next_cursor ?? '';
    if (!hasMore) return [...followers.values()];
    if (!next || String(next) === previousCursor || String(next) === cursor) {
      throw new Error('FOLLOWER_PROVIDER_PAGINATION: provider reported more pages but did not return a new cursor.');
    }
    previousCursor = cursor;
    cursor = String(next);
  }

  throw new Error(`FOLLOWER_LIMIT: more than ${MAX_PAGES} pages; refusing to save an incomplete snapshot.`);
}

export async function POST() {
  if (!(await hasTjbAccess())) return needAccountResponse();

  const token = accountToken(await cookies());
  if (!token) {
    return NextResponse.json({ error: 'TikTok account is not connected or its session expired.' }, { status: 401 });
  }

  const endpoint = parseProviderUrl(process.env.TIKTOK_FOLLOWERS_API_URL ?? '');
  const apiToken = process.env.TIKTOK_FOLLOWERS_API_TOKEN;
  if (!endpoint || !apiToken) {
    return NextResponse.json({
      error: 'Individual follower scanning is not configured yet. TikTok Business API provides aggregate follower metrics, but not the individual follower list. Configure an approved follower-list provider before scanning.',
      code: 'FOLLOWER_LIST_PROVIDER_NOT_CONFIGURED',
    }, { status: 503 });
  }

  try {
    const businessId = String(token.business_id ?? token.open_id);
    const accountFields = encodeURIComponent(JSON.stringify(['username']));
    const accountResponse = await fetch(
      `https://business-api.tiktok.com/open_api/v1.3/business/get/?business_id=${encodeURIComponent(businessId)}&fields=${accountFields}`,
      { headers: { 'Access-Token': token.access_token }, cache: 'no-store', signal: AbortSignal.timeout(15000) }
    );
    const accountPayload = await accountResponse.json().catch(() => null);
    if (!accountResponse.ok || !accountPayload || (accountPayload.code !== undefined && accountPayload.code !== 0)) {
      return NextResponse.json({ error: accountPayload?.message ?? 'TikTok could not identify the connected account.' }, { status: 502 });
    }
    const accountUsername = String(accountPayload.data?.username ?? '').replace(/^@/, '').trim();
    if (!accountUsername) {
      return NextResponse.json({ error: 'TikTok did not return a username for the connected account.' }, { status: 422 });
    }

    const followers = await fetchFollowerSnapshot(accountUsername, endpoint, apiToken);
    const accountKey = createHash('sha256')
      .update(String(token.open_id ?? token.business_id))
      .digest('hex')
      .slice(0, 32);
    const key = `tiktok:followers:identity-snapshot:${accountKey}`;
    const previous = await readSnapshot(key);
    const currentById = new Map(followers.map(item => [item.id, item]));
    const previousById = new Map((Array.isArray(previous?.followers) ? previous.followers : []).map(item => [String(item.id), item]));

    const firstScan = !previous;
    const newFollowers = firstScan ? [] : [...currentById.entries()]
      .filter(([id]) => !previousById.has(id))
      .map(([, item]) => item)
      .sort((a, b) => a.username.localeCompare(b.username));
    const unfollowed = firstScan ? [] : [...previousById.entries()]
      .filter(([id]) => !currentById.has(id))
      .map(([, item]) => item)
      .sort((a, b) => a.username.localeCompare(b.username));

    const scannedAt = new Date().toISOString();
    const persistent = await writeSnapshot(key, {
      scanned_at: scannedAt,
      username: accountUsername,
      followers,
    });
    if (!persistent) {
      return NextResponse.json({ error: 'Persistent snapshot storage is unavailable. No scan was recorded; connect the configured Redis database and retry.' }, { status: 503 });
    }

    return NextResponse.json({
      username: accountUsername,
      first_scan: firstScan,
      scanned_at: scannedAt,
      follower_count: followers.length,
      new_followers: newFollowers,
      unfollowed,
      changes_available: !firstScan,
      snapshot_persistent: persistent,
      source: 'configured follower-list provider',
      note: firstScan
        ? 'This is the baseline snapshot. Run another scan later to identify accounts that followed or unfollowed since this scan.'
        : 'Changes are calculated against the previous completed scan.',
    });
  } catch (error) {
    const message = String(error.message ?? 'Follower scan failed');
    const status = message.startsWith('FOLLOWER_PROVIDER_ERROR:') ? 502 : 422;
    return NextResponse.json({ error: message.replace(/^FOLLOWER_[A-Z_]+:\s*/, '') }, { status });
  }
}
