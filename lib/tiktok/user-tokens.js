import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { getRedis } from '@/lib/tokens';
import { refreshTikTokAccountToken, refreshTikTokBusinessAccountToken } from '@/lib/tiktok/business-oauth';
import { openAcct } from '@/lib/tiktok/acct-cookie';

const PREFIX = 'tiktok:user-token:';
const SUBJECTS_KEY = 'tiktok:user-token:subjects';
const REFRESH_WINDOW_MS = 10 * 60 * 1000;

function subjectOf(token) {
  return String(token?.business_id || token?.open_id || '').trim();
}

function redisKey(subject) {
  const id = crypto.createHash('sha256').update(subject).digest('hex');
  return PREFIX + id;
}

function encryptionKey() {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) throw new Error('ADMIN_SECRET is required to encrypt TikTok credentials.');
  return crypto.createHash('sha256').update('hallie-tiktok-user-token:v1:').update(secret).digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: ciphertext.toString('base64'),
  };
}

function decrypt(record) {
  if (!record || record.v !== 1) throw new Error('Unsupported encrypted TikTok token record.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  const clear = Buffer.concat([
    decipher.update(Buffer.from(record.data, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(clear.toString('utf8'));
}

async function redisRequired() {
  const redis = getRedis();
  if (!redis) throw new Error('Persistent TikTok token storage is unavailable.');
  return redis;
}

export async function storeTikTokUserToken(raw, source = 'unknown') {
  const inner = raw?.data ?? raw ?? {};
  const token = {
    access_token: inner.access_token,
    refresh_token: inner.refresh_token ?? null,
    open_id: inner.open_id ?? raw?.open_id ?? null,
    business_id: raw?.business_id ?? inner.business_id ?? inner.open_id ?? null,
    scope: inner.scope ?? raw?.scope ?? null,
    expires_at: raw?.expires_at ?? (Date.now() + Number(inner.expires_in ?? 86400) * 1000),
    refresh_expires_at: raw?.refresh_expires_at ?? ((inner.refresh_expires_in ?? inner.refresh_token_expires_in) != null
      ? Date.now() + Number(inner.refresh_expires_in ?? inner.refresh_token_expires_in) * 1000
      : null),
    source,
    stored_at: Date.now(),
  };
  const subject = subjectOf(token);
  if (!subject || !token.access_token) throw new Error('TikTok did not return a usable account token.');
  const redis = await redisRequired();
  await redis.set(redisKey(subject), JSON.stringify(encrypt(token)));
  await redis.sadd(SUBJECTS_KEY, subject);
  return token;
}

async function readStoredToken(subject) {
  const redis = await redisRequired();
  const raw = await redis.get(redisKey(subject));
  if (!raw) return null;
  const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return decrypt(record);
}

async function refreshIfNeeded(token) {
  if (!token) return null;
  if (Date.now() < token.expires_at - REFRESH_WINDOW_MS) return token;
  if (!token.refresh_token) return token.expires_at > Date.now() ? token : null;
  if (token.refresh_expires_at && Date.now() >= token.refresh_expires_at) return null;

  const subject = subjectOf(token);
  const redis = await redisRequired();
  const key = redisKey(subject);
  const lockKey = key + ':refresh-lock';
  const lockId = crypto.randomBytes(12).toString('hex');
  const acquired = await redis.set(lockKey, lockId, { nx: true, ex: 30 });
  if (!acquired) {
    // Another request is rotating this refresh token. Wait for its write
    // rather than racing it with the now-obsolete token.
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const latest = await readStoredToken(subject);
      if (latest && latest.stored_at > token.stored_at) {
        if (Date.now() < latest.expires_at - REFRESH_WINDOW_MS) return latest;
        return refreshIfNeeded(latest);
      }
    }
    const latest = await readStoredToken(subject);
    return latest?.expires_at > Date.now() ? latest : null;
  }

  try {
    let refreshed;
    let source = token.source;
    if (token.source === 'business_portal') {
      refreshed = await refreshTikTokBusinessAccountToken(token.refresh_token);
    } else if (token.source === 'login_kit') {
      refreshed = await refreshTikTokAccountToken(token.refresh_token);
    } else {
      // Older browser cookies did not record which TikTok OAuth flow issued
      // the token. Try the Login Kit endpoint, then the Business API endpoint.
      try {
        refreshed = await refreshTikTokAccountToken(token.refresh_token);
        if (refreshed?.error || (refreshed?.code != null && refreshed.code !== 0) || !(refreshed?.access_token ?? refreshed?.data?.access_token)) throw new Error('Login Kit refresh rejected');
        source = 'login_kit';
      } catch {
        refreshed = await refreshTikTokBusinessAccountToken(token.refresh_token);
        source = 'business_portal';
      }
    }
    if (refreshed?.error || (refreshed?.code != null && refreshed.code !== 0)) {
      console.error('[tiktok-user-token] Refresh rejected:', refreshed.error_description ?? refreshed.message ?? refreshed.error ?? refreshed.code);
      return token.expires_at > Date.now() ? token : null;
    }
    const inner = refreshed.data ?? refreshed;
    const next = {
      ...token,
      access_token: inner.access_token,
      refresh_token: inner.refresh_token ?? token.refresh_token,
      open_id: inner.open_id ?? token.open_id,
      scope: inner.scope ?? token.scope,
      source,
      expires_at: Date.now() + Number(inner.expires_in ?? 86400) * 1000,
      refresh_expires_at: (inner.refresh_expires_in ?? inner.refresh_token_expires_in) != null
        ? Date.now() + Number(inner.refresh_expires_in ?? inner.refresh_token_expires_in) * 1000
        : token.refresh_expires_at,
      stored_at: Date.now(),
    };
    if (!next.access_token) throw new Error('TikTok refresh response did not contain an access token.');
    await redis.set(key, JSON.stringify(encrypt(next)));
    return next;
  } catch (error) {
    console.error('[tiktok-user-token] Refresh failed:', error?.message ?? error);
    return token.expires_at > Date.now() ? token : null;
  }
}

// Resolves a stored connection by its server-side TikTok identity. This
// also lets Hallie restore the browser's lightweight reference cookie after
// a normal session renewal without asking the user to authorize again.
export async function getTikTokUserTokenForSubject(subject) {
  if (!subject) return null;
  try {
    const token = await readStoredToken(String(subject));
    return token ? await refreshIfNeeded(token) : null;
  } catch (error) {
    console.error('[tiktok-user-token] Stored token lookup failed:', error?.message ?? error);
    return null;
  }
}

async function fromTjbAccount(cookieStore) {
  try {
    const { SESSION_COOKIE, connectionSubject } = await import('@/lib/hallie-identity');
    const { hasTjbAccess } = await import('@/lib/tjb-gate');
    const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
    if (!sessionId || !(await hasTjbAccess())) return null;
    const subject = await connectionSubject(sessionId, 'tiktok');
    return subject ? await getTikTokUserTokenForSubject(subject) : null;
  } catch {
    return null;
  }
}

// Resolves the signed-in browser's TikTok connection from encrypted Redis
// storage. Legacy cookies are migrated on first use; new cookies contain
// only the account identity, never access or refresh credentials.
export async function getTikTokUserToken() {
  const cookieStore = await cookies();
  const raw = cookieStore.get('acct_token')?.value;
  if (!raw) return null;

  const cookieToken = openAcct(raw);
  // Unsigned (from before) or edited: only the TJB account itself says whose TikTok this is.
  if (!cookieToken) return fromTjbAccount(cookieStore);
  const subject = subjectOf(cookieToken);
  if (!subject) return null;

  try {
    let token = await readStoredToken(subject);
    if (!token && cookieToken.access_token) {
      // Migrate an existing browser session without dropping its current access.
      token = await storeTikTokUserToken(cookieToken, 'unknown');
    }
    return token ? await refreshIfNeeded(token) : null;
  } catch (error) {
    console.error('[tiktok-user-token] Storage read failed:', error?.message ?? error);
    return null;
  }
}

export async function clearTikTokUserToken(subject) {
  if (!subject) return;
  const redis = await redisRequired();
  const key = redisKey(String(subject));
  const raw = await redis.get(key);
  if (raw) {
    try {
      const token = decrypt(typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (token?.access_token) {
        const body = token.source === 'business_portal'
          ? JSON.stringify({
              client_id: process.env.TIKTOK_BUSINESS_APP_ID,
              client_secret: process.env.TIKTOK_BUSINESS_SECRET,
              access_token: token.access_token,
            })
          : new URLSearchParams({
              client_key: process.env.TIKTOK_BUSINESS_APP_ID ?? '',
              client_secret: process.env.TIKTOK_BUSINESS_SECRET ?? '',
              token: token.access_token,
            }).toString();
        const url = token.source === 'business_portal'
          ? 'https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/revoke/'
          : 'https://open.tiktokapis.com/v2/oauth/revoke/';
        try {
          const response = await fetch(url, {
            method: 'POST',
            signal: AbortSignal.timeout(8000),
            headers: { 'Content-Type': token.source === 'business_portal' ? 'application/json' : 'application/x-www-form-urlencoded' },
            body,
          });
          if (!response.ok) console.error('[tiktok-user-token] Provider revocation failed:', response.status);
        } catch (error) {
          console.error('[tiktok-user-token] Provider revocation request failed:', error?.message ?? error);
        }
      }
    } catch (error) {
      console.error('[tiktok-user-token] Could not decrypt token during revocation:', error?.message ?? error);
    }
  }
  await redis.del(key);
  await redis.srem(SUBJECTS_KEY, String(subject));
}

/**
 * Daily Vercel job: rotate every active refresh token before TikTok's
 * provider-defined refresh-token lifetime elapses. Access tokens may expire
 * between runs; getTikTokUserToken refreshes them on demand before API use.
 */
export async function refreshAllTikTokUserTokens() {
  const redis = await redisRequired();
  const subjects = await redis.smembers(SUBJECTS_KEY);
  const summary = { checked: 0, refreshed: 0, reconnect_required: 0, failed: 0 };
  for (let offset = 0; offset < subjects.length; offset += 5) {
    const batch = subjects.slice(offset, offset + 5);
    await Promise.all(batch.map(async (subject) => {
      summary.checked += 1;
      try {
        const token = await readStoredToken(String(subject));
        if (!token) {
          summary.reconnect_required += 1;
          return;
        }
        const before = token.stored_at;
        // Force one daily refresh so the rotating refresh token is renewed
        // even when no user-facing API request has occurred.
        const updated = await refreshIfNeeded({ ...token, expires_at: 0 });
        if (!updated) {
          summary.reconnect_required += 1;
        } else if (updated.stored_at > before) {
          summary.refreshed += 1;
        }
      } catch (error) {
        summary.failed += 1;
        console.error('[tiktok-user-token] Scheduled refresh failed:', String(subject), error?.message ?? error);
      }
    }));
  }
  return summary;
}
