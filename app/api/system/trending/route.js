import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { NextResponse } from 'next/server';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';
import { topHashtags, topSongs } from '@/lib/tiktok/trends';

const BASE = 'https://business-api.tiktok.com/open_api/v1.3';



export async function GET(request) {
  if (!(await hasTjbAccess())) return needAccountResponse();
  const token = await getTikTokUserToken();
  if (!token) return NextResponse.json({ error: 'Not connected' }, { status: 401 });

  const businessId = token.business_id ?? token.open_id;
  const headers = { 'Access-Token': token.access_token };
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') ?? 'trending';
  const keyword = searchParams.get('keyword') ?? '';
  const period = searchParams.get('period') ?? '';
  if (type === 'top_hashtags') return NextResponse.json(await topHashtags({ period, token }));
  if (type === 'songs') return NextResponse.json(await topSongs({ period, token }));
  const businessCategory = searchParams.get('business_category') ?? '';

  if ((type === 'keywords' || type === 'hashtags') && !keyword) {
    return NextResponse.json({ error: 'A keyword is required for this search' }, { status: 400 });
  }
  if (type === 'benchmark' && !businessCategory) {
    return NextResponse.json({ error: 'A business category is required' }, { status: 400 });
  }

  const params = new URLSearchParams({ business_id: businessId });
  if (keyword) params.set('keyword', keyword);
  // discovery/trending/search/keyword/ requires a non-empty `query` param
  // (confirmed via TikTok's own error: "query: value is required but missing").
  const keywordParams = new URLSearchParams({ business_id: businessId, query: keyword });

  const endpoints = {
    trending: `${BASE}/discovery/trending/search/?${params}`,
    keywords: `${BASE}/discovery/trending/search/keyword/?${keywordParams}`,
    hashtags: `${BASE}/business/hashtag/suggestion/?${params}`,
    benchmark: `${BASE}/business/benchmark/?business_id=${encodeURIComponent(businessId)}&business_category=${encodeURIComponent(businessCategory)}`,
  };
  const url = endpoints[type] ?? endpoints.trending;

  const res = await fetch(url, { headers });
  return NextResponse.json(await res.json());
}
