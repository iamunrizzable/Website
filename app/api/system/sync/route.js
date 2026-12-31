import { hasTjbAccess, needAccountResponse } from '@/lib/tjb-gate';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';
import { scoreContent } from '@/lib/moderation/scorer';

const BASE = 'https://business-api.tiktok.com/open_api/v1.3';

function clip(text, n = 90) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function tiktokUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)tiktok\.com$/.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// TikTok IDs are 19 digits: quote 16+ digit numbers before parsing so they
// keep every digit (see the tiktok-api-calls skill, "big-integer bug").
async function parseSafe(res) {
  const text = await res.text();
  try { return JSON.parse(text.replace(/:\s*(\d{16,})(?=\s*[,}\]])/g, ': "$1"')); } catch { return { code: -1, message: `Unreadable reply (HTTP ${res.status})` }; }
}



function getCustomRules(cookieStore) {
  const raw = cookieStore.get('custom_rules')?.value;
  if (!raw) return [];
  try { return JSON.parse(raw); } catch { return []; }
}

function getCategoryFilters(cookieStore) {
  const raw = cookieStore.get('category_filters')?.value;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export async function POST(request) {
  if (!(await hasTjbAccess())) return needAccountResponse();
  const cookieStore = await cookies();
  const token = await getTikTokUserToken();
  if (!token) return NextResponse.json({ error: 'Not connected' }, { status: 401 });
  const customRules = getCustomRules(cookieStore);
  const categoryFilters = getCategoryFilters(cookieStore);

  const body = await request.json().catch(() => ({}));
  const maxVideos = body.maxVideos && Number.isInteger(body.maxVideos) && body.maxVideos > 0 ? body.maxVideos : null;

  const businessId = token.business_id ?? token.open_id;
  const headers = { 'Access-Token': token.access_token, 'Content-Type': 'application/json' };

  // Fetch videos
  const videos = [];
  let videoCursor = 0;
  let stoppedEarly = null;
  let commentErrors = 0, commentError = null;
  while (true) {
    const pageSize = maxVideos ? Math.min(maxVideos - videos.length, 20) : 20;
    const fields = encodeURIComponent(JSON.stringify(['item_id', 'caption', 'share_url', 'create_time', 'thumbnail_url', 'video_views', 'likes', 'comments']));
    const res = await fetch(
      `${BASE}/business/video/list/?business_id=${encodeURIComponent(businessId)}&fields=${fields}&cursor=${videoCursor}&page_size=${pageSize}`,
      { headers }
    );
    const json = await parseSafe(res);
    if (json.code && json.code !== 0) {
      // First page failing is an error; a later page failing means we stop early — say so.
      if (videos.length === 0) return NextResponse.json({ error: json.message || 'TikTok would not list your videos.' }, { status: 502 });
      stoppedEarly = json.message || `TikTok error ${json.code}`;
      break;
    }
    const page = json.data?.videos ?? [];
    videos.push(...page);
    if (!json.data?.has_more || page.length === 0) break;
    if (maxVideos && videos.length >= maxVideos) break;
    videoCursor = json.data.cursor;
  }

  let synced = 0, hidden = 0;
  const processed = [];

  for (const video of videos) {
    let commentCursor = 0;
    while (true) {
      const commentFields = encodeURIComponent(JSON.stringify(['comment_id', 'text', 'username', 'create_time', 'like_count', 'status']));
      const res = await fetch(
        `${BASE}/business/comment/list/?business_id=${encodeURIComponent(businessId)}&video_id=${encodeURIComponent(video.item_id)}&fields=${commentFields}&cursor=${commentCursor}`,
        { headers }
      );
      const json = await parseSafe(res);
      if (json.code && json.code !== 0) { commentErrors++; commentError = commentError || json.message || `TikTok error ${json.code}`; break; }
      const comments = json.data?.comments ?? [];

      for (const comment of comments) {
        const { score, action } = scoreContent(comment.text ?? '', customRules, categoryFilters);
        synced++;
        let wasHidden = false;
        if (action === 'hide' && comment.status !== 'HIDDEN') {
          const res = await fetch(`${BASE}/business/comment/hide/`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ business_id: businessId, comment_id: comment.comment_id, action: 'HIDE', video_id: video.item_id }),
          });
          // Counted only when TikTok says it worked.
          const answer = await parseSafe(res);
          if (answer.code) { commentErrors++; commentError = commentError || answer.message || `TikTok error ${answer.code}`; }
          else { hidden++; wasHidden = true; }
        }
        processed.push({
          comment_id: comment.comment_id,
          username: comment.username,
          text: comment.text ?? '',
          score,
          action: wasHidden ? 'hidden' : 'ok',
          video_id: String(video.item_id ?? ''),
          video_caption: clip(video.caption),
          video_url: tiktokUrl(video.share_url),
        });
      }

      if (!json.data?.has_more || comments.length === 0) break;
      commentCursor = json.data.cursor;
    }
  }

  return NextResponse.json({ synced, hidden, videos: videos.length, stoppedEarly, commentErrors, commentError, comments: processed });
}
