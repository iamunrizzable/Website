import { getBusinessTokens, getRedis } from '@/lib/tokens';

// TikTok's public charts for the US: the most popular hashtags, and the most
// popular songs in the Commercial Music Library (cleared for anyone to use).
const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
const PERIODS = { day: '1DAY', week: '7DAY', month: '30DAY' };
const KEEP_SECONDS = 3600;
export const TREND_PERIODS = Object.keys(PERIODS);
const rangeOf = (period) => PERIODS[period] ?? PERIODS.week;

async function ask(path, token, params) {
  try {
    const res = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, { headers: { 'Access-Token': token }, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    // 19-digit ids do not fit a JavaScript number.
    const d = JSON.parse(text.replace(/:\s*(\d{16,})(?=\s*[,}\]])/g, ': "$1"'));
    if (d.code !== 0) console.error(`[trends] ${path} -> ${d.code} ${d.message ?? ''}`);
    return d;
  } catch (e) {
    console.error(`[trends] ${path} failed:`, e?.message ?? e);
    return { code: -1, message: 'TikTok did not answer. Try again in a minute.' };
  }
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const hashtag = (h) => ({
  name: String(h.hashtag_name ?? h.name ?? '').replace(/^#/, ''),
  rank: num(h.rank_position), rank_change: h.rank_change === 'NEW' ? 'NEW' : num(h.rank_change), views: num(h.views), posts: num(h.posts),
});
const song = (s) => ({
  name: s.commercial_music_name ?? '', artist: s.artist ?? '', rank: num(s.rank_position), seconds: num(s.duration), genres: s.genres ?? [],
});

// Hashtags: the chart TikTok documents takes an ad account's login, so TJB's own
// is used and never leaves the server. Without one that works, the newer chart
// that takes a person's login. The same chart for everyone, so it is kept an hour.
export async function topHashtags({ period, token }) {
  const range = rangeOf(period);
  const redis = getRedis();
  const key = `trends:hashtags:${range}`;
  const kept = await redis?.get(key).catch(() => null);
  if (kept) return { code: 0, data: { list: typeof kept === 'string' ? JSON.parse(kept) : kept } };

  const ads = await getBusinessTokens().catch(() => null);
  let d = ads?.access_token && ads?.advertiser_id
    ? await ask('discovery/trending_list/', ads.access_token, { advertiser_id: ads.advertiser_id, discovery_type: 'HASHTAG', country_code: 'US', date_range: range })
    : null;
  if (d?.code !== 0) {
    if (!d) console.error('[trends] no ad account is connected');
    d = await ask('discovery/trending/hashtag/list/', token.access_token, { business_id: token.business_id ?? token.open_id, country_code: 'US', date_range: range });
  }
  if (d.code !== 0) return { code: d.code, message: d.message };
  const list = (d.data?.list ?? d.data?.hashtags ?? []).map(hashtag).filter((h) => h.name);
  if (!list.length) console.error('[trends] hashtags: an empty list, with the fields', Object.keys(d.data ?? {}).join(','));
  else await redis?.set(key, JSON.stringify(list), { ex: KEEP_SECONDS }).catch(() => {});
  return { code: 0, data: { list } };
}

export async function topSongs({ period, token }) {
  const d = await ask('discovery/cml/trending_list/', token.access_token, { business_id: token.business_id ?? token.open_id, country_code: 'US', date_range: rangeOf(period) });
  return d.code === 0 ? { code: 0, data: { list: (d.data?.list ?? []).map(song).filter((s) => s.name) } } : { code: d.code, message: d.message };
}

// For Hallie: short enough to read whole.
export const trendsForHallie = (d) => (d.data?.list ? { country: 'US', list: d.data.list.slice(0, 15) } : d.data ?? {});
