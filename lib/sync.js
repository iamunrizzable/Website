import { listVideos, listComments, hideComment } from './tiktok/business-api.js';
import { scoreContent, shouldAlert } from './moderation/scorer.js';
import { suggestReply } from './moderation/replies.js';
import { sendModerationAlert } from './email/alerts.js';
import { pushEvent, isCommentSeen, markCommentSeen, queueBlock, getCustomRules, getCategoryFilters } from './tokens.js';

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

export async function syncComments({ videoId, autoHide = false, maxVideos = null } = {}) {
  const customRules = await getCustomRules();
  const categoryFilters = await getCategoryFilters();

  // Fetch videos — paginate until all fetched or maxVideos reached
  const videos = [];
  let videoCursor = 0;

  while (true) {
    const pageSize = maxVideos ? Math.min(maxVideos - videos.length, 20) : 20;
    const videosRes = await listVideos({ cursor: videoCursor, pageSize });
    if (videosRes.code && videosRes.code !== 0) {
      throw new Error(videosRes.message ?? JSON.stringify(videosRes));
    }

    const page = videosRes.data?.videos ?? [];
    videos.push(...page);

    if (!videosRes.data?.has_more || page.length === 0) break;
    if (maxVideos && videos.length >= maxVideos) break;
    videoCursor = videosRes.data.cursor;
  }

  // What TikTok refused: said to whoever asked for the scan, and tried again next time.
  const problems = [];
  const targetVideos = videoId ? videos.filter((v) => v.id === videoId) : videos;
  const results = [];

  for (const video of targetVideos) {
    let commentCursor = 0;

    while (true) {
      const commentsRes = await listComments({ videoId: video.id, cursor: commentCursor });
      if (commentsRes.code) { problems.push(commentsRes.message || `TikTok error ${commentsRes.code}`); break; }
      const comments = commentsRes.data?.comments ?? [];

      for (const comment of comments) {
        if (await isCommentSeen(comment.comment_id)) continue;

        const { score, flags, action } = scoreContent(comment.text, customRules, categoryFilters);

        const event = {
          type: 'comment',
          video_id: video.id,
          video_caption: clip(video.title || video.video_description),
          video_url: tiktokUrl(video.share_url),
          comment_id: comment.comment_id,
          author: comment.username,
          text: comment.text,
          score,
          flags,
          action,
        };

        if (action === 'hide' && autoHide) {
          const answer = await hideComment({ commentId: comment.comment_id, videoId: video.id }).catch((e) => ({ code: -1, message: e.message }));
          if (answer.code) problems.push(answer.message || `TikTok error ${answer.code}`);
          else event.hidden = true;
        }
        // Not marked as seen when hiding failed, so the next scan tries it again, without a second alert.
        const refused = action === 'hide' && autoHide && !event.hidden;
        const retry = `${comment.comment_id}:retry`;
        const known = action === 'hide' && await isCommentSeen(retry);
        await markCommentSeen(refused ? retry : comment.comment_id);
        if (known && refused) continue;

        if (flags.includes('potential_minor') && comment.username && !known) {
          await queueBlock(comment.username);
          event.block_queued = true;
        }

        if (shouldAlert(score) && !known) {
          const suggestedReply = suggestReply(flags);
          event.suggested_reply = suggestedReply;
          await sendModerationAlert({
            type: 'comment',
            content: comment.text,
            author: comment.username,
            score,
            flags,
            videoId: video.id,
            videoCaption: event.video_caption,
            videoUrl: event.video_url,
            suggestedReply,
          }).catch((e) => console.error('[sync] Email alert failed:', e.message));
        }

        await pushEvent(event);
        results.push(event);
      }

      if (!commentsRes.data?.has_more || comments.length === 0) break;
      commentCursor = commentsRes.data.cursor;
    }
  }

  results.problems = problems;
  return results;
}
