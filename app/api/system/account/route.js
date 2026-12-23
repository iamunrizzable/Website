import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';


export async function GET() {
  if (!(await hasTjbAccess())) return needAccountResponse();
  const cookieStore = await cookies();
  const token = await getTikTokUserToken();
  if (!token) return NextResponse.json({ error: 'Not connected' }, { status: 401 });

  const businessId = token.business_id ?? token.open_id;
  const fields = encodeURIComponent(JSON.stringify(['display_name', 'profile_image', 'followers_count', 'likes', 'videos_count', 'username']));
  const res = await fetch(
    `https://business-api.tiktok.com/open_api/v1.3/business/get/?business_id=${encodeURIComponent(businessId)}&fields=${fields}`,
    { headers: { 'Access-Token': token.access_token } }
  );
  const json = await res.json();
  return NextResponse.json(json);
}
