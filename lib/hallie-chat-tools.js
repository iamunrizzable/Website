// Tools for the chat widget's connected-account path — the same features
// the /hallie/tiktok/moderation/system page offers, run against the
// VISITOR'S OWN acct_token cookie. Every tool calls the existing
// /api/system/* (or /api/moderate) route handler in-process, inside the
// current /api/chat request, so the handler's cookies() reads this
// visitor's cookies and the TikTok calls/payloads are byte-for-byte what
// the page's buttons send. No new TikTok endpoints, no shared tokens.

import { cookies } from 'next/headers';
import { GET as accountGET } from '@/app/api/system/account/route';
import { GET as videosGET } from '@/app/api/system/videos/route';
import { GET as commentsGET, POST as commentsPOST } from '@/app/api/system/comments/route';
import { GET as resolveVideoGET } from '@/app/api/system/resolve-video/route';
import { GET as commentRepliesGET } from '@/app/api/system/comment-replies/route';
import { GET as rulesGET, POST as rulesPOST } from '@/app/api/system/rules/route';
import { GET as categoryFiltersGET, POST as categoryFiltersPOST } from '@/app/api/system/category-filters/route';
import { POST as syncPOST } from '@/app/api/system/sync/route';
import { GET as mentionsGET, POST as mentionsPOST } from '@/app/api/system/mentions/route';
import { GET as trendingGET } from '@/app/api/system/trending/route';
import { TREND_PERIODS, trendsForHallie } from '@/lib/tiktok/trends';
import { GET as publishGET, POST as publishPOST } from '@/app/api/system/publish/route';
import { POST as disconnectPOST } from '@/app/api/system/disconnect/route';
import { POST as moderatePOST } from '@/app/api/moderate/route';
import { TOGGLEABLE_CATEGORIES } from '@/lib/moderation/scorer';
import { searchSite } from '@/lib/site-knowledge';
import { searchWeb } from '@/lib/web-search';
import { accountIdFromToken, deleteAllHallieChats } from '@/lib/hallie-chats';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';

// Same list as BUSINESS_CATEGORIES on the system page (TikTok's own enum
// for /business/benchmark/). Duplicated because that page is a client module.
export const BUSINESS_CATEGORIES = [
  'PERSONAL_BLOG', 'MACHINERY_AND_EQUIPMENT', 'HEALTH_AND_WELLNESS', 'PETS',
  'AUTOMOTIVE_AND_TRANSPORTATION', 'EDUCATION_AND_TRAINING', 'FOOD_AND_BEVERAGE',
  'REAL_ESTATE', 'ELECTRONICS', 'SHOPPING_AND_RETAIL', 'PUBLIC_ADMINISTRATION',
  'ART_AND_CRAFTS', 'BABY', 'GAMING', 'RESTAURANTS_AND_BARS',
  'HOME_FURNITURE_AND_APPLIANCES', 'PROFESSIONAL_SERVICES', 'SOFTWARE_AND_APPS',
  'MEDIA_AND_ENTERTAINMENT', 'BEAUTY', 'SPORTS_FITNESS_AND_OUTDOORS',
  'CLOTHING_AND_ACCESSORIES', 'TRAVEL_AND_TOURISM', 'OTHERS', 'FINANCE_AND_INVESTING',
];

const CONNECTION_PROBLEMS = {
  not_connected: 'Not connected: this visitor has no working TikTok connection (it is missing or has expired).',
  reconnect_required: 'Reconnect required: TikTok rejected the saved connection (its access token is invalid or expired).',
  read_only: 'Read-only connection: this TikTok connection can read data, but TikTok rejected this change.',
};

export function connectionProblem(kind) {
  return {
    error: CONNECTION_PROBLEMS[kind],
    connection: kind,
    fix: 'The visitor needs to connect or reconnect their TikTok account by tapping the "connect me to your tiktok" button under your message.',
  };
}

// ── Calling the existing route handlers ──────────────────────────────────────

// Quote 16+-digit numbers before JSON.parse so TikTok's 19-digit IDs stay
// exact strings (same fix as parseRes() in lib/tiktok/business-api.js).
function safeJsonParse(text) {
  return JSON.parse(text.replace(/:\s*(\d{16,})(?=\s*[,}\]])/g, ': "$1"'));
}

async function callRoute(handler, path, { method = 'GET', query, body } = {}) {
  const url = new URL(path, 'http://internal.invalid');
  for (const [k, v] of Object.entries(query ?? {})) if (v != null && v !== '') url.searchParams.set(k, v);
  const init = method === 'GET'
    ? { method }
    : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) };
  const res = await handler(new Request(url, init));
  const text = await res.text();
  let data;
  try { data = text ? safeJsonParse(text) : {}; } catch { data = { error: 'Unreadable response' }; }
  return { status: res.status, data, setCookies: res.headers.getSetCookie?.() ?? [] };
}

// Login Kit tokens carry only an open_id (leading "-"), not the numeric
// business_id TikTok's comment write endpoints require (TJB-RULES.md).
async function hasReadOnlyToken() {
  try {
    const token = JSON.parse((await cookies()).get('acct_token')?.value ?? '');
    return !/^\d+$/.test(String(token.business_id ?? token.open_id ?? ''));
  } catch {
    return false;
  }
}

// TikTok saying the access token itself is bad (message-text match; the
// exact error codes for this aren't documented in this repo).
function isTokenRejected(d) {
  const msg = String(d?.message ?? d?.error?.message ?? '');
  return /access[ _-]?token/i.test(msg) && /invalid|expired|revoked|incorrect|not valid/i.test(msg);
}

// Error result for a route response, or null if it succeeded.
// writeCall: a TikTok write — a failure on a read-only token is reported
// as a read-only connection.
async function routeError(r, { writeCall = false } = {}) {
  if (r.status === 401 || r.data?.error === 'Not connected') return connectionProblem('not_connected');
  const err = apiError(r.data);
  if (!err) return null;
  if (isTokenRejected(r.data)) return connectionProblem('reconnect_required');
  // Report TikTok's real error for failed writes instead of guessing "read-only".
  if (writeCall) console.error('[hallie-chat] TikTok write failed:', err, (await hasReadOnlyToken()) ? '(token has no numeric business_id)' : '');
  return { error: err };
}

// Same error checks the system page uses on each response.
function apiError(d) {
  if (!d || typeof d !== 'object') return 'Empty response';
  if (typeof d.error === 'string') return d.error;
  if (d.code && d.code !== 0) return `TikTok error ${d.code}: ${d.message ?? 'unknown'}`;
  const ec = d.error?.code;
  if (ec && ec !== 'ok' && ec !== 'success') return `TikTok error ${ec}: ${d.error?.message ?? 'unknown'}`;
  return null;
}

// Mirrors extractVideoId() + the short-link resolve step in CommentsPanel.
async function resolveVideoId(input) {
  const raw = String(input ?? '').trim();
  const match = raw.match(/\/(?:video|photo)\/(\d+)/);
  if (match) return { videoId: match[1] };
  if (/^\d+$/.test(raw)) return { videoId: raw };
  if (/tiktok\.com\/t\//i.test(raw) || /^https:\/\/v[mt]\.tiktok\.com\//i.test(raw)) {
    const r = await callRoute(resolveVideoGET, '/api/system/resolve-video', { query: { url: raw } });
    if (r.status === 401) return connectionProblem('not_connected');
    if (r.data?.error) return { error: `Could not resolve link: ${r.data.error}` };
    return { videoId: String(r.data.video_id) };
  }
  return { error: 'Need a TikTok video URL, a short share link (tiktok.com/t/…), or a numeric video ID.' };
}

// { username } or an error result.
async function accountUsername() {
  const r = await callRoute(accountGET, '/api/system/account');
  const err = await routeError(r);
  if (err) return err;
  const username = (r.data?.data ?? r.data)?.username;
  return username ? { username } : { error: "Couldn't load the account's TikTok username." };
}

async function loadComments(videoId) {
  const r = await callRoute(commentsGET, '/api/system/comments', { query: { video_id: videoId } });
  const err = await routeError(r);
  if (err) return err;
  return { comments: asComments(r.data.data?.comments ?? r.data.comments ?? []) };
}

function asVideos(list) {
  return (Array.isArray(list) ? list : []).map((v) => ({
    ...v,
    id: String(v.item_id ?? v.id ?? v.video_id ?? ''),
  }));
}

function asComments(list) {
  return (Array.isArray(list) ? list : []).map((c) => ({
    ...c,
    comment_id: String(c.comment_id ?? c.id ?? ''),
  }));
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const cleanHashtag = (v) => str(v).replace(/^#+/, '').trim();

export function scannerReply(synced, hidden, comments, refused = 0, why = '') {
  const names = [...new Set((comments ?? [])
    .filter((c) => c.action === 'hidden')
    .map((c) => c.video_caption || (c.video_id ? `video ${c.video_id}` : ''))
    .filter(Boolean))];
  const shown = names.slice(0, 8).map((n) => `“${n}”`).join(', ');
  const extra = names.length > 8 ? `, and ${names.length - 8} more` : '';
  const where = shown ? ` on ${shown}${extra}` : '';
  return `Done — ${synced} comment${synced === 1 ? '' : 's'} processed, ${hidden > 0 ? `${hidden} hidden${where}` : refused ? 'none hidden' : 'nothing new needed hiding'}.${refused ? ` TikTok refused ${refused} request${refused === 1 ? '' : 's'}, so some may be missed${why ? `: ${why}` : '.'}` : ''}`;
}

// ── Tool registry ────────────────────────────────────────────────────────────
// changesAccount: true → confirm-gated (see lib/hallie-chat-actions.js).
// Change tools have prepare(args) → { args, summary } | { error }, which
// validates and looks things up WITHOUT changing anything, and
// execute(args) which runs the stored, signed args. Read tools have run().

export const TOOLS = {
  connect_account: {
    needsNoAccount: true,
    description: 'Show the visitor the "connect me to your tiktok" button so they can connect or reconnect their TikTok account (TikTok sign-in). Use when they ask to log in, connect, reconnect or switch accounts.',
    parameters: { type: 'object', properties: {} },
    async run() {
      return { connect_button: true, note: 'The "connect me to your tiktok" button is shown under your reply. Tell the visitor to tap it; never write a link or URL.' };
    },
  },

  web_search: {
    needsNoAccount: true,
    description: "Look something up: every page of tjbmanagementinc.com is preloaded (TJB Management, Tyler, Hallie, creator agencies, news, legal and policies), and it also searches the internet. Returns matching pages with their address and a short extract. Open the best ones with read_page before answering anything that needs detail, and search again with other words if these do not settle it.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look up, in the words a good web search would use.' },
        where: { type: 'string', enum: ['encyclopedia', 'news', 'web'], description: 'encyclopedia: people, places, history, science, companies, what something is. news: current events; use two to four key words. web: everything else, such as how-to, prices, products, reviews, local things.' },
      },
      required: ['query'],
    },
    async run(args) {
      const query = String(args.query ?? '').trim().slice(0, 500);
      if (!query) return { error: 'query is required' };
      // The site's own pages are searched here too, in code.
      const site = searchSite(query);
      const web = await searchWeb(query, args.where);
      if (web.results?.length) return { ...(site.strong ? { our_site: site.pages } : {}), results: web.results };
      if (web.error && !site.pages.length) return web;
      return { note: web.error ?? 'Nothing on the internet matched. Try other words.', our_site: site.pages };
    },
  },

  read_page: {
    needsNoAccount: true,
    description: 'Open one public web page and read it. Use an address from web_search, from a page you already read, or one the user gave you, exactly as written.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'The full address of the page.' } },
      required: ['url'],
    },
    async run(args) {
      return { error: `The app opens pages itself. Update the app to read ${String(args.url ?? 'that page').slice(0, 200)}.` };
    },
  },

  get_account: {
    description: "Get the visitor's connected TikTok account info (display name, username, followers, likes, video count).",
    parameters: { type: 'object', properties: {} },
    async run() {
      const r = await callRoute(accountGET, '/api/system/account');
      return (await routeError(r)) ?? { account: r.data.data ?? r.data };
    },
  },

  list_videos: {
    description: "List the visitor's TikTok videos: title, posted date, views, likes, comments, shares. Each also has an id for other tools; never show it to the visitor.",
    parameters: { type: 'object', properties: {} },
    async run() {
      const r = await callRoute(videosGET, '/api/system/videos');
      return (await routeError(r)) ?? { videos: asVideos(r.data.data?.videos ?? r.data.videos ?? []) };
    },
  },

  get_comments: {
    description: 'Load the comments on one of the visitor\'s videos from the same comment list as the moderation page. Returns each comment\'s author and exact text. Quote that text word for word. Never show comment_id.',
    parameters: {
      type: 'object',
      properties: { video: { type: 'string', description: 'TikTok video/photo URL, short share link (tiktok.com/t/…), or numeric video ID (as a string).' } },
      required: ['video'],
    },
    async run(args) {
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      const c = await loadComments(v.videoId);
      return c.error ? c : { video_id: v.videoId, comments: c.comments };
    },
  },

  get_comment_replies: {
    description: "Load the replies under one comment on one of the visitor's videos: author, text, date, likes. Pass comment_id exactly as get_comments returned it.",
    parameters: {
      type: 'object',
      properties: {
        video: { type: 'string', description: 'Video URL, share link, or numeric video ID (as a string).' },
        comment_id: { type: 'string' },
      },
      required: ['video', 'comment_id'],
    },
    async run(args) {
      const commentId = str(String(args.comment_id ?? ''));
      if (!commentId) return { error: 'comment_id is required' };
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      const r = await callRoute(commentRepliesGET, '/api/system/comment-replies', { query: { video_id: v.videoId, comment_id: commentId } });
      const err = await routeError(r);
      if (err) return err;
      const d = r.data.data ?? r.data;
      const list = d.comments ?? d.replies ?? d.comment_replies;
      return Array.isArray(list) ? { video_id: v.videoId, replies: asComments(list) } : { video_id: v.videoId, data: d };
    },
  },

  list_comment_rules: {
    description: 'List the visitor\'s Automated Comment Rules (keyword rules; matching comments are hidden the next time the comment scanner runs).',
    parameters: { type: 'object', properties: {} },
    async run() {
      const r = await callRoute(rulesGET, '/api/system/rules');
      return { rules: r.data.rules ?? [] };
    },
  },

  get_comment_filters: {
    description: 'Get the Comment Filters: which built-in categories (hate speech, harassment, scam, etc.) the comment scanner applies.',
    parameters: { type: 'object', properties: {} },
    async run() {
      const r = await callRoute(categoryFiltersGET, '/api/system/category-filters');
      return { enabled: r.data.enabled ?? [], categories: r.data.categories ?? [] };
    },
  },

  get_mentions: {
    description: "Get Mentions data for the visitor's account: videos or comments that mention them, top words, top hashtags, or their tracked hashtags.",
    parameters: {
      type: 'object',
      properties: { type: { type: 'string', enum: ['videos', 'comments', 'top_words', 'top_hashtags', 'tracked_hashtags'] } },
      required: ['type'],
    },
    async run(args) {
      const type = ['videos', 'comments', 'top_words', 'top_hashtags', 'tracked_hashtags'].includes(args.type) ? args.type : 'videos';
      const query = { type };
      if (type === 'tracked_hashtags') {
        const u = await accountUsername();
        if (u.error) return u;
        query.username = u.username;
      }
      const r = await callRoute(mentionsGET, '/api/system/mentions', { query });
      return (await routeError(r)) ?? { type, data: r.data.data ?? {} };
    },
  },

  list_verified_hashtags: {
    description: 'Hashtags TikTok already treats as verified for a username. Defaults to the connected account.',
    parameters: { type: 'object', properties: { username: { type: 'string' } } },
    async run(args) {
      let username = str(args.username).replace(/^@/, '');
      if (!username) {
        const u = await accountUsername();
        if (u.error) return u;
        username = u.username;
      }
      const r = await callRoute(mentionsGET, '/api/system/mentions', { query: { type: 'verify_hashtag', username } });
      return (await routeError(r)) ?? { username, data: r.data.data ?? r.data };
    },
  },

  list_hashtag_videos: {
    description: 'Videos TikTok returns for one hashtag in Mentions. Pass the tag without #.',
    parameters: { type: 'object', properties: { hashtag: { type: 'string' } }, required: ['hashtag'] },
    async run(args) {
      const hashtag = str(args.hashtag).replace(/^#/, '').slice(0, 80);
      if (!hashtag) return { error: 'hashtag is required' };
      const r = await callRoute(mentionsGET, '/api/system/mentions', { query: { type: 'hashtag_videos', hashtag } });
      return (await routeError(r)) ?? { hashtag, data: r.data.data ?? r.data };
    },
  },

  get_trending: {
    description: 'Trending & Discovery: the most popular hashtags right now (top_hashtags) or songs right now (songs), for the day, week or month; trending searches (keyword optional), related keywords (keyword required), hashtag suggestions (keyword required), or a benchmark for a business category (business_category required).',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['top_hashtags', 'songs', 'trending', 'keywords', 'hashtags', 'benchmark'] },
        period: { type: 'string', enum: TREND_PERIODS },
        keyword: { type: 'string' },
        business_category: { type: 'string', enum: BUSINESS_CATEGORIES },
      },
      required: ['type'],
    },
    async run(args) {
      const type = ['top_hashtags', 'songs', 'trending', 'keywords', 'hashtags', 'benchmark'].includes(args.type) ? args.type : 'trending';
      const r = await callRoute(trendingGET, '/api/system/trending', {
        query: { type, period: str(args.period), keyword: str(args.keyword), business_category: str(args.business_category) },
      });
      return (await routeError(r)) ?? { type, data: type === 'top_hashtags' || type === 'songs' ? trendsForHallie(r.data) : r.data.data ?? {} };
    },
  },

  moderate_comment: {
    changesAccount: true,
    description: 'Hide, show, like, unlike, pin, unpin, delete, or reply to a comment on one of the visitor\'s videos. Pass comment_id exactly as get_comments returned it.',
    parameters: {
      type: 'object',
      properties: {
        video: { type: 'string', description: 'Video URL, share link, or numeric video ID (as a string).' },
        comment_id: { type: 'string' },
        action: { type: 'string', enum: ['hide', 'show', 'reply', 'like', 'unlike', 'pin', 'unpin', 'delete'] },
        reply_text: { type: 'string', description: 'Required when action is reply.' },
      },
      required: ['video', 'comment_id', 'action'],
    },
    async prepare(args) {
      const action = ['hide', 'show', 'reply', 'like', 'unlike', 'pin', 'unpin', 'delete'].includes(args.action) ? args.action : null;
      if (!action) return { error: 'action must be hide, show, reply, like, unlike, pin, unpin, or delete' };
      const commentId = str(String(args.comment_id ?? ''));
      if (!commentId) return { error: 'comment_id is required' };
      const content = str(args.reply_text);
      if (action === 'reply' && !content) return { error: 'reply_text is required to reply' };
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      const c = await loadComments(v.videoId);
      if (c.error) return c;
      const comment = c.comments.find((x) => String(x.comment_id) === commentId);
      if (!comment) return { error: 'That comment_id was not found on that video. Load the comments again with get_comments.' };
      const who = `@${comment.username ?? 'unknown'}`;
      const quoted = `“${String(comment.text ?? '').slice(0, 140)}”`;
      const verb = { hide: 'Hide', show: 'Show (unhide)', like: 'Like', unlike: 'Unlike', pin: 'Pin', unpin: 'Unpin', delete: 'PERMANENTLY DELETE' }[action];
      const summary = action === 'reply'
        ? `Reply to ${who}'s comment ${quoted} with: “${content.slice(0, 300)}”`
        : `${verb} ${who}'s comment ${quoted}`;
      const out = { action: action === 'unpin' ? 'pin' : action, video_id: v.videoId, comment_id: commentId };
      if (action === 'reply') out.content = content;
      if (action === 'pin') out.is_pinned = true;
      if (action === 'unpin') out.is_pinned = false;
      return { args: out, summary };
    },
    async execute(args) {
      const r = await callRoute(commentsPOST, '/api/system/comments', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      if (err) return err;
      const done = {
        hide: 'Done — the comment is hidden.',
        show: 'Done — the comment is visible again.',
        reply: 'Done — your reply was posted.',
        like: 'Done — the comment is liked.',
        unlike: 'Done — the like is removed.',
        pin: 'Done — the comment is pinned.',
        unpin: 'Done — the comment is unpinned.',
        delete: 'Done — the comment is deleted.',
      };
      const key = args.is_pinned === false ? 'unpin' : args.action;
      return { reply: done[key] ?? 'Done.' };
    },
  },

  create_comment_rule: {
    changesAccount: true,
    description: 'Create an Automated Comment Rule: comments containing any of the keywords are hidden the next time the comment scanner runs.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } },
      required: ['name', 'keywords'],
    },
    async prepare(args) {
      const name = str(args.name);
      const keywords = (Array.isArray(args.keywords) ? args.keywords : String(args.keywords ?? '').split(','))
        .map((k) => str(String(k))).filter(Boolean);
      if (!name || !keywords.length) return { error: 'name and at least one keyword are required' };
      return { args: { name, keywords }, summary: `Create rule “${name}” — hide comments containing: ${keywords.join(', ')}` };
    },
    async execute(args) {
      const r = await callRoute(rulesPOST, '/api/system/rules', { method: 'POST', body: args });
      if (!r.data.ok) return { error: r.data.error ?? 'Rule was not created' };
      return { reply: `Rule “${args.name}” created. It applies the next time the comment scanner runs.`, setCookies: r.setCookies };
    },
  },

  delete_comment_rule: {
    changesAccount: true,
    description: 'Delete one of the visitor\'s Automated Comment Rules by its id (from list_comment_rules).',
    parameters: { type: 'object', properties: { rule_id: { type: 'string' } }, required: ['rule_id'] },
    async prepare(args) {
      const r = await callRoute(rulesGET, '/api/system/rules');
      const rule = (r.data.rules ?? []).find((x) => x.id === args.rule_id);
      if (!rule) return { error: 'No rule with that id. Use list_comment_rules to get the id.' };
      return { args: { action: 'delete', rule_id: rule.id }, summary: `Delete rule “${rule.name}” (${(rule.keywords ?? []).join(', ')})` };
    },
    async execute(args) {
      const r = await callRoute(rulesPOST, '/api/system/rules', { method: 'POST', body: args });
      if (!r.data.ok) return { error: r.data.error ?? 'Rule was not deleted' };
      return { reply: 'Rule deleted.', setCookies: r.setCookies };
    },
  },

  update_comment_filters: {
    changesAccount: true,
    description: `Turn Comment Filters categories on or off. Category keys: ${TOGGLEABLE_CATEGORIES.join(', ')}.`,
    parameters: {
      type: 'object',
      properties: {
        turn_on: { type: 'array', items: { type: 'string', enum: TOGGLEABLE_CATEGORIES } },
        turn_off: { type: 'array', items: { type: 'string', enum: TOGGLEABLE_CATEGORIES } },
      },
    },
    async prepare(args) {
      const r = await callRoute(categoryFiltersGET, '/api/system/category-filters');
      const labels = Object.fromEntries((r.data.categories ?? []).map((c) => [c.key, c.label ?? c.key]));
      const next = new Set(r.data.enabled ?? []);
      const on = (Array.isArray(args.turn_on) ? args.turn_on : []).filter((c) => TOGGLEABLE_CATEGORIES.includes(c));
      const off = (Array.isArray(args.turn_off) ? args.turn_off : []).filter((c) => TOGGLEABLE_CATEGORIES.includes(c));
      if (!on.length && !off.length) return { error: 'Give at least one category to turn on or off.' };
      on.forEach((c) => next.add(c));
      off.forEach((c) => next.delete(c));
      const enabled = TOGGLEABLE_CATEGORIES.filter((c) => next.has(c));
      const disabled = TOGGLEABLE_CATEGORIES.filter((c) => !next.has(c));
      const name = (list) => (list.length ? list.map((c) => labels[c] ?? c).join(', ') : 'none');
      return { args: { enabled }, summary: `Save Comment Filters — on: ${name(enabled)}; off: ${name(disabled)}` };
    },
    async execute(args) {
      const r = await callRoute(categoryFiltersPOST, '/api/system/category-filters', { method: 'POST', body: args });
      if (!r.data.ok) return { error: r.data.error ?? 'Filters were not saved' };
      return { reply: 'Filters saved.', setCookies: r.setCookies };
    },
  },

  run_comment_scanner: {
    changesAccount: true,
    description: 'Run the Comment Scanner ("Auto Moderate Your Comments"): scores comments and auto-hides anything that triggers the filters and rules. All videos by default, or only the last N videos.',
    parameters: { type: 'object', properties: { last_n_videos: { type: 'integer', minimum: 1 } } },
    async prepare(args) {
      const n = Number.isInteger(args.last_n_videos) && args.last_n_videos > 0 ? args.last_n_videos : null;
      return { args: { maxVideos: n }, summary: `Scan comments and auto-hide flagged ones on ${n ? `your last ${n} video${n === 1 ? '' : 's'}` : 'all your videos'}` };
    },
    async execute(args) {
      const r = await callRoute(syncPOST, '/api/system/sync', { method: 'POST', body: args });
      if (r.status === 401) return connectionProblem('not_connected');
      if (r.data.error) return { error: r.data.error };
      const { synced = 0, hidden = 0, comments = [], commentErrors = 0, commentError = '' } = r.data;
      return { reply: scannerReply(synced, hidden, comments, commentErrors, commentError) };
    },
  },

  add_tracked_hashtag: {
    changesAccount: true,
    description: 'Add a hashtag to the visitor\'s Mentions tracked hashtags (without #).',
    parameters: { type: 'object', properties: { hashtag: { type: 'string' } }, required: ['hashtag'] },
    async prepare(args) {
      const hashtag = cleanHashtag(args.hashtag);
      if (!hashtag) return { error: 'hashtag is required' };
      const u = await accountUsername();
      if (u.error) return u;
      return { args: { action: 'add_hashtag', hashtag, username: u.username }, summary: `Track hashtag #${hashtag} in Mentions` };
    },
    async execute(args) {
      const r = await callRoute(mentionsPOST, '/api/system/mentions', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      return err ?? { reply: 'Hashtag added.' };
    },
  },

  remove_tracked_hashtag: {
    changesAccount: true,
    description: 'Remove a hashtag from the visitor\'s Mentions tracked hashtags (without #).',
    parameters: { type: 'object', properties: { hashtag: { type: 'string' } }, required: ['hashtag'] },
    async prepare(args) {
      const hashtag = cleanHashtag(args.hashtag);
      if (!hashtag) return { error: 'hashtag is required' };
      const u = await accountUsername();
      if (u.error) return u;
      return { args: { action: 'remove_hashtag', hashtag, username: u.username }, summary: `Stop tracking hashtag #${hashtag} in Mentions` };
    },
    async execute(args) {
      const r = await callRoute(mentionsPOST, '/api/system/mentions', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      return err ?? { reply: 'Hashtag removed.' };
    },
  },

  test_moderation: {
    changesAccount: true,
    description: 'Test Moderation: score a piece of comment text with the moderation scorer (score 0-100, flags, action, suggested reply). Does not touch TikTok.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    async prepare(args) {
      const text = str(args.text).slice(0, 2000);
      if (!text) return { error: 'text is required' };
      return { args: { text, type: 'test', send_alert: false }, summary: `Score this comment: “${text.slice(0, 200)}”` };
    },
    async execute(args) {
      const r = await callRoute(moderatePOST, '/api/moderate', { method: 'POST', body: args });
      if (r.data.error) return { error: r.data.error };
      const { score, flags = [], action, suggested_reply } = r.data;
      return {
        reply: `Score: ${score}/100 — ${action}.${flags.length ? ` Flags: ${flags.join(', ')}.` : ''}${suggested_reply ? ` Suggested reply: “${suggested_reply}”` : ''}`,
      };
    },
  },

  post_comment: {
    changesAccount: true,
    description: 'Post a new top-level comment on one of the visitor\'s videos (not a reply).',
    parameters: {
      type: 'object',
      properties: {
        video: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['video', 'text'],
    },
    async prepare(args) {
      const text = str(args.text).slice(0, 1200);
      if (!text) return { error: 'text is required' };
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      return { args: { action: 'comment', video_id: v.videoId, content: text }, summary: `Post this comment on your video: “${text.slice(0, 300)}”` };
    },
    async execute(args) {
      const r = await callRoute(commentsPOST, '/api/system/comments', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      return err ?? { reply: 'Done — the comment is posted.' };
    },
  },

  get_mention: {
    description: 'One mention in detail. type video needs item_id. type comment needs comment_id.',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['video', 'comment'] },
        item_id: { type: 'string' },
        comment_id: { type: 'string' },
      },
      required: ['type'],
    },
    async run(args) {
      const query = { type: args.type === 'comment' ? 'comment' : 'video' };
      if (query.type === 'video') {
        const itemId = str(String(args.item_id ?? ''));
        if (!itemId) return { error: 'item_id is required' };
        query.item_id = itemId;
      } else {
        const commentId = str(String(args.comment_id ?? ''));
        if (!commentId) return { error: 'comment_id is required' };
        query.comment_id = commentId;
        if (str(String(args.item_id ?? ''))) query.item_id = str(String(args.item_id));
      }
      const r = await callRoute(mentionsGET, '/api/system/mentions', { query });
      return (await routeError(r)) ?? { detail: r.data.data ?? r.data };
    },
  },

  publish_settings: {
    description: 'What the visitor\'s TikTok account is allowed to publish: privacy options, comment/duet/stitch, max video length.',
    parameters: { type: 'object', properties: {} },
    async run() {
      const r = await callRoute(publishGET, '/api/system/publish', { query: { type: 'settings' } });
      return (await routeError(r)) ?? { settings: r.data.data ?? r.data };
    },
  },

  publish_status: {
    description: 'Whether a video or photo publish finished. publish_id comes back from publish_video or publish_photo.',
    parameters: { type: 'object', properties: { publish_id: { type: 'string' } }, required: ['publish_id'] },
    async run(args) {
      const publishId = str(args.publish_id);
      if (!publishId) return { error: 'publish_id is required' };
      const r = await callRoute(publishGET, '/api/system/publish', { query: { type: 'status', publish_id: publishId } });
      return (await routeError(r)) ?? { status: r.data.data ?? r.data };
    },
  },

  publish_locations: {
    description: 'Search location tags that can be attached to a post.',
    parameters: { type: 'object', properties: { keyword: { type: 'string' } }, required: ['keyword'] },
    async run(args) {
      const keyword = str(args.keyword).slice(0, 80);
      if (!keyword) return { error: 'keyword is required' };
      const r = await callRoute(publishGET, '/api/system/publish', { query: { type: 'locations', keyword } });
      return (await routeError(r)) ?? { locations: r.data.data ?? r.data };
    },
  },

  publish_video: {
    changesAccount: true,
    description: 'Publish a video to the visitor\'s own TikTok from a public https URL, or save it as a draft. Defaults to a draft unless they say to post it live.',
    parameters: {
      type: 'object',
      properties: {
        video_url: { type: 'string' },
        caption: { type: 'string' },
        draft: { type: 'boolean' },
        disable_comment: { type: 'boolean' },
        disable_duet: { type: 'boolean' },
        disable_stitch: { type: 'boolean' },
        is_ai_generated: { type: 'boolean' },
        location_id: { type: 'string' },
        location_name: { type: 'string' },
      },
      required: ['video_url'],
    },
    async prepare(args) {
      const videoUrl = str(args.video_url);
      if (!/^https:\/\//i.test(videoUrl)) return { error: 'video_url has to be a public https link TikTok can download.' };
      const caption = str(args.caption).slice(0, 2200);
      const draft = args.draft !== false;
      const loc = str(args.location_name);
      return {
        args: {
          action: 'video', video_url: videoUrl, caption, upload_to_draft: draft,
          disable_comment: !!args.disable_comment, disable_duet: !!args.disable_duet, disable_stitch: !!args.disable_stitch,
          is_ai_generated: !!args.is_ai_generated, location_id: str(args.location_id) || undefined, location_name: loc || undefined,
        },
        summary: `${draft ? 'Save a draft to your TikTok' : 'Publish live to your TikTok'}${caption ? `: “${caption.slice(0, 180)}”` : ''}${loc ? ` at ${loc}` : ''}.`,
      };
    },
    async execute(args) {
      const r = await callRoute(publishPOST, '/api/system/publish', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      if (err) return err;
      const id = r.data?.data?.share_id ?? r.data?.data?.publish_id;
      return { reply: 'TikTok accepted it. Ask me to check whether it finished.', publish_id: id };
    },
  },

  publish_photo: {
    changesAccount: true,
    description: 'Publish a photo post (up to 35 public https image URLs) to the visitor\'s own TikTok. Privacy is SELF_ONLY unless they name another level from publish_settings.',
    parameters: {
      type: 'object',
      properties: {
        photo_urls: { type: 'array', items: { type: 'string' } },
        caption: { type: 'string' },
        title: { type: 'string' },
        privacy_level: { type: 'string', enum: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] },
        disable_comment: { type: 'boolean' },
        auto_add_music: { type: 'boolean' },
      },
      required: ['photo_urls'],
    },
    async prepare(args) {
      const urls = (Array.isArray(args.photo_urls) ? args.photo_urls : []).map(str).filter((u) => /^https:\/\//i.test(u)).slice(0, 35);
      if (!urls.length) return { error: 'At least one public https image URL is required.' };
      const privacy = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'].includes(args.privacy_level) ? args.privacy_level : 'SELF_ONLY';
      const caption = str(args.caption).slice(0, 4000);
      const who = { PUBLIC_TO_EVERYONE: 'everyone', MUTUAL_FOLLOW_FRIENDS: 'friends', FOLLOWER_OF_CREATOR: 'followers', SELF_ONLY: 'only you' }[privacy];
      return {
        args: { action: 'photo', photo_urls: urls, caption, title: str(args.title).slice(0, 90), privacy_level: privacy, disable_comment: !!args.disable_comment, auto_add_music: args.auto_add_music !== false },
        summary: `Post ${urls.length} photo${urls.length === 1 ? '' : 's'} on your TikTok, visible to ${who}${caption ? `: “${caption.slice(0, 180)}”` : ''}.`,
      };
    },
    async execute(args) {
      const r = await callRoute(publishPOST, '/api/system/publish', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      if (err) return err;
      return { reply: 'TikTok accepted the photo post. Ask me to check whether it finished.', publish_id: r.data?.data?.share_id ?? r.data?.data?.publish_id };
    },
  },

  post_auth_status: {
    description: 'Spark Ads authorization status for one of the visitor\'s posts.',
    parameters: { type: 'object', properties: { video: { type: 'string' } }, required: ['video'] },
    async run(args) {
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      const r = await callRoute(publishGET, '/api/system/publish', { query: { type: 'authorize_status', item_id: v.videoId } });
      return (await routeError(r)) ?? { authorization: r.data.data ?? r.data };
    },
  },

  authorize_post: {
    changesAccount: true,
    description: 'Create a Spark Ads authorization code for one of the visitor\'s posts, valid for 1–365 days.',
    parameters: {
      type: 'object',
      properties: { video: { type: 'string' }, days: { type: 'integer', minimum: 1, maximum: 365 } },
      required: ['video', 'days'],
    },
    async prepare(args) {
      const days = Number(args.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) return { error: 'days must be a whole number from 1 to 365' };
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      return { args: { action: 'authorize', item_id: v.videoId, authorization_days: days }, summary: `Create a Spark Ads code for your post, good for ${days} day${days === 1 ? '' : 's'}.` };
    },
    async execute(args) {
      const r = await callRoute(publishPOST, '/api/system/publish', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      if (err) return err;
      const code = r.data?.data?.auth_code;
      return { reply: code ? `Done. The code is ${code}.` : 'Done — the authorization code was created.' };
    },
  },

  delete_post_auth: {
    changesAccount: true,
    description: 'Delete the Spark Ads authorization code on one of the visitor\'s posts.',
    parameters: { type: 'object', properties: { video: { type: 'string' } }, required: ['video'] },
    async prepare(args) {
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      return { args: { action: 'delete_authorization', item_id: v.videoId }, summary: 'Delete the Spark Ads code on your post.' };
    },
    async execute(args) {
      const r = await callRoute(publishPOST, '/api/system/publish', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      return err ?? { reply: 'Done — the authorization code is deleted.' };
    },
  },

  set_promotable: {
    changesAccount: true,
    description: 'Allow or block one of the visitor\'s posts from being used in ads.',
    parameters: {
      type: 'object',
      properties: { video: { type: 'string' }, promotable: { type: 'boolean' } },
      required: ['video', 'promotable'],
    },
    async prepare(args) {
      const v = await resolveVideoId(args.video);
      if (v.error) return v;
      const on = args.promotable !== false;
      return { args: { action: 'promotable', item_id: v.videoId, promotable: on }, summary: `${on ? 'Allow' : 'Block'} ads on your post.` };
    },
    async execute(args) {
      const r = await callRoute(publishPOST, '/api/system/publish', { method: 'POST', body: args });
      const err = await routeError(r, { writeCall: true });
      return err ?? { reply: args.promotable ? 'Done — this post can be promoted.' : 'Done — this post cannot be promoted.' };
    },
  },

  delete_saved_chat: {
    changesAccount: true,
    description: 'Delete the Hallie chat saved for this TikTok account, on every device. Use when they say delete my data, delete my chat, or delete this conversation. Does not disconnect TikTok.',
    parameters: { type: 'object', properties: {} },
    async prepare() {
      return { args: {}, summary: 'Delete the saved Hallie chat for this TikTok account on every device.' };
    },
    async execute() {
      const id = accountIdFromToken(await getTikTokUserToken());
      if (!id) return connectionProblem('not_connected');
      await deleteAllHallieChats(id);
      return { reply: 'Done. The saved chat is deleted on every device.', chatDeleted: true };
    },
  },

  disconnect_account: {
    changesAccount: true,
    description: "Disconnect the visitor's TikTok account and delete the session data. They can reconnect any time by asking you.",
    parameters: { type: 'object', properties: {} },
    async prepare() {
      return { args: {}, summary: 'Disconnect your TikTok account and delete all session data. You can reconnect at any time.' };
    },
    async execute() {
      const r = await callRoute(disconnectPOST, '/api/system/disconnect', { method: 'POST' });
      if (!r.data.ok) return { error: 'Disconnect failed' };
      return { reply: 'Your TikTok account is disconnected. Ask me any time and I\'ll reconnect it.', setCookies: r.setCookies, disconnected: true };
    },
  },
};

// ── Plain-read intents the code can answer without a planning call ──────────
// Deliberately conservative: unrecognised or ambiguous → null and the model
// decides as usual. The newest video is the first one TikTok returns.
const VIDEO_REF = /(tiktok\.com\/\S+|\b\d{15,}\b)/i;
const OLD_OR_NTH = /\b(first|oldest|earliest|second|third|older|previous|before)\b/i;

// names: the tool names for this surface (visitor vs admin).
export function readIntentPlan(text, names) {
  const t = String(text ?? '');
  const has = (re) => re.test(t);
  if (has(/\bmentions?\b/i) && !has(/\b(add|track|remove|stop|untrack)\b/i) && names.mentions) {
    if (has(/\bcomments?\b/i)) return [{ name: names.mentions, args: { type: 'comments' } }];
    if (has(/\bwords?\b/i)) return [{ name: names.mentions, args: { type: 'top_words' } }];
    if (has(/\btracked\b/i)) return [{ name: names.mentions, args: { type: 'tracked_hashtags' } }];
    if (has(/\bhashtags?\b/i)) return [{ name: names.mentions, args: { type: 'top_hashtags' } }];
    return [{ name: names.mentions, args: { type: 'videos' } }];
  }
  const hot = has(/\b(trending|trends|what's hot|whats hot|popular|top|hottest)\b/i);
  const period = has(/\b(today|day)\b/i) ? 'day' : has(/\bmonth\b/i) ? 'month' : 'week';
  if (names.trending && hot && has(/\b(songs?|sounds?|music|tracks?)\b/i)) return [{ name: names.trending, args: { type: 'songs', period } }];
  if (names.trending && hot && has(/\bhashtags?\b/i) && !has(/\b(suggest\w*|for my|about)\b/i)) return [{ name: names.trending, args: { type: 'top_hashtags', period } }];
  if (names.trending && has(/\b(trending|trends|what's hot|whats hot)\b/i) && !has(/\b(keyword|hashtag suggestion|benchmark)\b/i)) {
    return [{ name: names.trending, args: { type: 'trending' } }];
  }
  // A scan is its own tool. Fetching the video list for "scan my videos" hid that tool from her.
  if (has(/\bscan\b/i)) return null;
  const comments = has(/\bcomments?\b/i) && !has(/\b(rules?|filters?|scanner|scan)\b/i);
  if (comments) {
    const ref = t.match(VIDEO_REF)?.[0];
    if (ref) return [{ name: names.comments, args: { video: ref } }];
    if (has(OLD_OR_NTH)) return null;
    return [
      { name: names.videos, args: {} },
      { name: names.comments, args: (r) => { const v = r[names.videos]?.videos?.[0]?.id; return v ? { video: v } : null; } },
    ];
  }
  if (has(/\b(videos?|posts?)\b/i) && has(/\b(show|list|pull|get|see|check|fetch|view|latest|recent|my|all)\b/i)) {
    return [{ name: names.videos, args: {} }];
  }
  if (has(/\brules?\b/i) && !has(/\b(create|add|make|new|delete|remove)\b/i)) return [{ name: names.rules, args: {} }];
  if (has(/\bfilters?\b/i) && !has(/\b(turn|enable|disable|set|switch|toggle|change|update)\b/i)) return [{ name: names.filters, args: {} }];
  if (has(/\b(followers?|how many (likes|videos)|my account|account info|profile)\b/i)) return [{ name: names.account, args: {} }];
  return null;
}

export const visitorPrefetchPlan = (text) => readIntentPlan(text, {
  comments: 'get_comments', videos: 'list_videos', rules: 'list_comment_rules', filters: 'get_comment_filters', account: 'get_account',
  mentions: 'get_mentions', trending: 'get_trending',
});

// The tool result goes to her whole. Cutting it is what made her guess the rest.
export function toolResultForModel(result) {
  return JSON.stringify(stripImageUrls(result));
}

const IMAGE_KEYS = new Set(['thumbnail_url', 'cover_image_url', 'profile_image', 'avatar_url', 'embed_link']);

function stripImageUrls(value) {
  if (Array.isArray(value)) return value.map(stripImageUrls);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (!IMAGE_KEYS.has(k)) out[k] = stripImageUrls(v);
  return out;
}

const MAX_BATCH = 40;

// Runs a confirmed, signature-verified action exactly as stored.
export async function executeConfirmedAction(toolName, args, tools = TOOLS) {
  const tool = Object.hasOwn(tools, toolName) ? tools[toolName] : null;
  if (!tool?.changesAccount) return { reply: "That action isn't available.", ok: false };
  const result = await tool.execute(args).catch((e) => ({ error: e.message }));
  if (result.admin_login) {
    return { reply: 'Your admin session expired, so I did not run that. Log in again with the button below and ask me again.', ok: false, adminLogin: true };
  }
  if (result.connection) {
    return { reply: connectionReply(result.connection), ok: false, connect: true };
  }
  if (result.error) {
    return { reply: `That didn't go through — ${result.error}. If it keeps happening, email support@tjbmanagementinc.com.`, ok: false };
  }
  return { reply: result.reply, ok: true, setCookies: result.setCookies ?? [], disconnected: result.disconnected === true };
}


// Runs every action in a confirmed batch. One failure does not skip the rest.
export async function executeConfirmedBatch(actions, tools = TOOLS) {
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > MAX_BATCH) {
    return { reply: "That batch isn't valid. Ask me again.", ok: false, results: [] };
  }
  const lines = [];
  const results = [];
  const setCookies = [];
  let connect = false;
  let adminLogin = false;
  let disconnected = false;
  let ok = true;
  for (const action of actions) {
    if (!action || typeof action.tool !== 'string') {
      ok = false;
      lines.push('Skipped one item that was not a real action.');
      results.push({ tool: '', args: {}, ok: false });
      continue;
    }
    const done = await executeConfirmedAction(action.tool, action.args ?? {}, tools);
    lines.push(done.reply);
    results.push({ tool: action.tool, args: action.args ?? {}, ok: done.ok === true });
    if (!done.ok) ok = false;
    setCookies.push(...(done.setCookies ?? []));
    if (done.connect) connect = true;
    if (done.adminLogin) adminLogin = true;
    if (done.disconnected) disconnected = true;
  }
  const reply = lines.length === 1 ? lines[0] : lines.map((line, i) => `${i + 1}. ${line}`).join('\n');
  return { reply, ok, results, setCookies, connect, adminLogin, disconnected };
}

// Visitor-facing text for a connection problem (used where no model is
// in the loop: the Confirm tap).
export function connectionReply(kind) {
  const lead = {
    not_connected: "Your TikTok account isn't connected anymore (the connection is missing or has expired), so I couldn't do that.",
    reconnect_required: 'TikTok rejected your saved connection, so I couldn\'t do that. Please reconnect your account.',
    read_only: 'Your TikTok connection is read-only, so TikTok rejected that change.',
  }[kind] ?? "I couldn't do that with your current TikTok connection.";
  return `${lead} Tap the button below to connect or reconnect — if it keeps happening, email support@tjbmanagementinc.com.`;
}
