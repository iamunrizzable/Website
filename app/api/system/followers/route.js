import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HISTORY_TTL_SECONDS = 180 * 24 * 60 * 60;
const memoryHistory = new Map();

function parseAccountToken(cookieStore) {
  const raw = cookieStore.get('acct_token')?.value;
  if (!raw) return null;
  try {
    const token = JSON.parse(raw);
    if (!token?.access_token || (!token.open_id && !token.business_id)) return null;
    if (token.expires_at && Date.now() >= token.expires_at) return null;
    return token;
  } catch {
    return null;
  }
}

function utcDate(date) {
  return date.toISOString().slice(0, 10);
}

function normalizeMetric(row) {
  if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null;
  const numberOrNull = (value) => value == null || value === '' ? null : (Number.isFinite(Number(value)) ? Number(value) : null);
  return {
    date: row.date,
    followers_count: numberOrNull(row.followers_count),
    daily_new_followers: numberOrNull(row.daily_new_followers),
    daily_lost_followers: numberOrNull(row.daily_lost_followers),
    daily_total_followers: numberOrNull(row.daily_total_followers),
  };
}

async function readHistory(key) {
  try {
    const redis = getRedis();
    if (redis) {
      const raw = await redis.get(key);
      if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw;
    }
  } catch (error) {
    console.error('[system/followers] Redis history read failed:', error.message);
  }
  return memoryHistory.get(key) ?? [];
}

async function writeHistory(key, history) {
  const value = JSON.stringify(history);
  try {
    const redis = getRedis();
    if (redis) {
      await redis.set(key, value, { ex: HISTORY_TTL_SECONDS });
      return;
    }
  } catch (error) {
    console.error('[system/followers] Redis history write failed:', error.message);
  }
  memoryHistory.set(key, history);
}

export async function GET() {
  if (!(await hasTjbAccess())) return needAccountResponse();

  const cookieStore = await cookies();
  const token = parseAccountToken(cookieStore);
  if (!token) {
    return NextResponse.json({ error: 'TikTok account is not connected or its session expired.' }, { status: 401 });
  }

  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 59);

  const fields = [
    'username',
    'followers_count',
    'daily_new_followers',
    'daily_lost_followers',
    'daily_total_followers',
  ];
  const params = new URLSearchParams({
    business_id: String(token.business_id ?? token.open_id),
    fields: JSON.stringify(fields),
    start_date: utcDate(start),
    end_date: utcDate(end),
  });

  try {
    const response = await fetch(
      `https://business-api.tiktok.com/open_api/v1.3/business/get/?${params.toString()}`,
      {
        headers: { 'Access-Token': token.access_token },
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      }
    );
    const payload = await response.json();
    if (!response.ok || (payload.code !== undefined && payload.code !== 0)) {
      return NextResponse.json({
        error: payload.message ?? `TikTok Business API returned HTTP ${response.status}.`,
        code: payload.code ?? response.status,
      }, { status: response.status >= 400 ? response.status : 502 });
    }

    const account = payload.data ?? {};
    const freshRows = Array.isArray(account.metrics)
      ? account.metrics.map(normalizeMetric).filter(Boolean)
      : [];
    const accountKey = createHash('sha256')
      .update(String(token.open_id ?? token.business_id))
      .digest('hex')
      .slice(0, 32);
    const historyKey = `tiktok:followers:daily:${accountKey}`;
    const previous = await readHistory(historyKey);
    const byDate = new Map(
      (Array.isArray(previous) ? previous : [])
        .filter(row => row && /^\d{4}-\d{2}-\d{2}$/.test(row.date))
        .map(row => [row.date, normalizeMetric(row)])
        .filter(([, row]) => row)
    );

    for (const row of freshRows) byDate.set(row.date, row);
    const cutoff = utcDate(start);
    const history = [...byDate.values()]
      .filter(row => row.date >= cutoff)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (history.length) await writeHistory(historyKey, history);

    return NextResponse.json({
      username: account.username ?? null,
      followers_count: account.followers_count == null || account.followers_count === '' ? null : (Number.isFinite(Number(account.followers_count)) ? Number(account.followers_count) : null),
      metrics: history,
      refreshed_at: new Date().toISOString(),
      data_source: 'TikTok Business API',
      identity_tracking_available: false,
    });
  } catch (error) {
    return NextResponse.json({
      error: error.name === 'TimeoutError' ? 'TikTok Business API request timed out.' : 'Unable to retrieve TikTok follower analytics.',
    }, { status: 502 });
  }
}
