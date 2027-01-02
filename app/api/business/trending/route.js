import { NextResponse } from 'next/server';
import { searchTrending, getTrendingKeywords, getHashtagSuggestions, getBenchmark } from '@/lib/tiktok/business-api';

import { topHashtags, topSongs } from '@/lib/tiktok/trends';
import { getTikTokAccountToken } from '@/lib/tokens';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';
import { isValidAdminKey as requireAdmin } from '@/lib/auth';

export async function GET(request) {
  if (!(await requireAdmin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') ?? 'trending';
  const keyword = searchParams.get('keyword') ?? '';
  try {
    if (type === 'top_hashtags' || type === 'songs') {
      const token = (await getTikTokUserToken()) ?? (await getTikTokAccountToken());
      if (!token) throw new Error('ACCOUNT_NOT_AUTHENTICATED');
      return NextResponse.json(await (type === 'songs' ? topSongs : topHashtags)({ period: searchParams.get('period') ?? '', token }));
    }
    if (type === 'keywords') {
      if (!keyword) return NextResponse.json({ error: 'A keyword is required for this search' }, { status: 400 });
      return NextResponse.json(await getTrendingKeywords({ keyword }));
    }
    if (type === 'hashtags') {
      if (!keyword) return NextResponse.json({ error: 'A keyword is required for this search' }, { status: 400 });
      return NextResponse.json(await getHashtagSuggestions({ keyword }));
    }
    if (type === 'benchmark') {
      const businessCategory = searchParams.get('business_category') ?? '';
      if (!businessCategory) return NextResponse.json({ error: 'A business category is required' }, { status: 400 });
      return NextResponse.json(await getBenchmark({ businessCategory }));
    }
    return NextResponse.json(await searchTrending({ keyword }));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
