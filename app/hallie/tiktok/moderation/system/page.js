'use client';

import { themedConfirm } from '@/lib/themedDialog';
import './page.css';
import FollowerTrackingPanel from './FollowerTrackingPanel';

import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';

const ACTION_COLORS = { hide: '#ef4444', flag: '#f59e0b', review: '#3b82f6', allow: '#10b981' };

// The complete, valid business_category enum for /business/benchmark/,
// confirmed directly from TikTok's own validation error message (API
// error 40002 lists every allowed value when a bad one is sent).
const BUSINESS_CATEGORIES = [
  'PERSONAL_BLOG', 'MACHINERY_AND_EQUIPMENT', 'HEALTH_AND_WELLNESS', 'PETS',
  'AUTOMOTIVE_AND_TRANSPORTATION', 'EDUCATION_AND_TRAINING', 'FOOD_AND_BEVERAGE',
  'REAL_ESTATE', 'ELECTRONICS', 'SHOPPING_AND_RETAIL', 'PUBLIC_ADMINISTRATION',
  'ART_AND_CRAFTS', 'BABY', 'GAMING', 'RESTAURANTS_AND_BARS',
  'HOME_FURNITURE_AND_APPLIANCES', 'PROFESSIONAL_SERVICES', 'SOFTWARE_AND_APPS',
  'MEDIA_AND_ENTERTAINMENT', 'BEAUTY', 'SPORTS_FITNESS_AND_OUTDOORS',
  'CLOTHING_AND_ACCESSORIES', 'TRAVEL_AND_TOURISM', 'OTHERS', 'FINANCE_AND_INVESTING',
];
function categoryLabel(code) {
  return code.split('_').map(w => (w === 'AND' ? '&' : w[0] + w.slice(1).toLowerCase())).join(' ');
}

// True inside a LoginGate (page shown without a TikTok login). The tools that
// need the account never call TikTok then; they get a blank "Not connected".
const LOGIN_MARK = 'TOOL_NEEDS_LOGIN';
const LoggedOutContext = createContext(false);
function useApiFetch() {
  const loggedOut = useContext(LoggedOutContext);
  return (url, opts) => (loggedOut
    ? Promise.resolve(new Response(JSON.stringify({ code: -1, message: LOGIN_MARK, error: LOGIN_MARK }), { status: 401 }))
    : fetch(url, opts));
}

const s = {
  page: { minHeight: '100vh', background: 'transparent', color: '#f472b6', fontFamily: 'system-ui,sans-serif', padding: '32px 20px', position: 'relative', zIndex: 10 },
  card: { background: '#1e293b', borderRadius: 12, padding: 24, marginBottom: 20, border: '2px solid rgba(168,85,247,0.25)', animation: 'borderGlow 3s ease-in-out infinite' },
  h2: { fontSize: 16, fontWeight: 600, color: '#d946ef', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 },
  input: { background: '#0f172a', border: '1px solid #475569', borderRadius: 8, padding: '10px 14px', color: '#f472b6', fontSize: 14, width: '100%', boxSizing: 'border-box' },
  btn: { background: '#a855f7', color: '#a5f3fc', border: 'none', borderRadius: 8, padding: '10px 20px', cursor: 'pointer', fontWeight: 600, fontSize: 14 },
  btnSm: { background: '#334155', color: '#f472b6', border: 'none', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontSize: 12 },
  btnDanger: { background: 'transparent', border: '1px solid #ef4444', color: '#ef4444', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontSize: 12 },
  badge: (color) => ({ background: color + '22', color, border: `1px solid ${color}`, borderRadius: 4, padding: '2px 8px', fontSize: 11, fontWeight: 600 }),
  msg: { background: '#1e3a5f', border: '1px solid #3b82f6', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13 },
  inlineMsg: (ok) => ({ fontSize: 12, color: ok ? '#10b981' : '#f59e0b', marginBottom: 8, minHeight: 18 }),
  tab: (active) => ({
    padding: '6px 14px', borderRadius: 6, fontSize: 13, cursor: 'pointer', fontWeight: active ? 600 : 400,
    background: active ? '#a855f7' : 'transparent', color: active ? '#fff' : '#06b6d4', border: 'none',
  }),
  // Shared OK / Hidden pill — identical on /admin and /system. Keep in sync.
  statusBadge: (hidden) => ({
    fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999, whiteSpace: 'nowrap', flexShrink: 0,
    background: hidden ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.12)',
    color: hidden ? '#f59e0b' : '#10b981',
  }),
};

export default function SystemPage() {
  const [connected, setConnected] = useState(null);
  const [msg, setMsg] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const checkStatus = useCallback(async () => {
    const res = await fetch('/api/system/status');
    const data = await res.json();
    setConnected(data.connected);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('error')) setMsg('Error: ' + params.get('error'));
    checkStatus();
    // Hallie connected or disconnected the account from the chat.
    window.addEventListener('hallie:connection-changed', checkStatus);
    return () => window.removeEventListener('hallie:connection-changed', checkStatus);
  }, [checkStatus]);

  return (
    <>
      <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)}>☰ Menu</button>
      <div className={`menu-dropdown${menuOpen ? ' active' : ''}`}>
        <a href="/" onClick={() => setMenuOpen(false)}>Home</a>
        <a href="/tyler" onClick={() => setMenuOpen(false)}>Tyler</a>
        <a href="/hallie" onClick={() => setMenuOpen(false)}>Hallie™</a>
        <a href="/news" onClick={() => setMenuOpen(false)}>Newsletters</a>
        <a href="/agencies" onClick={() => setMenuOpen(false)}>Creator Networks</a>
        <a href="/system/status" onClick={() => setMenuOpen(false)}>System Status</a>
        <a href="/legal" onClick={() => setMenuOpen(false)}>Legal</a>
        <a href="/admin" onClick={() => setMenuOpen(false)}>Admin Panel</a>
      </div>

      <div style={s.page}>
        <div style={{ maxWidth: 800, margin: '0 auto' }}>

          <div style={{ marginBottom: 24 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: '#d4a5ff', marginBottom: 4, animation: 'glowPulse 3s ease-in-out infinite' }}>
              Hallie™
            </h1>
            <p style={{ color: '#06b6d4', fontSize: 13, margin: 0 }}>TikTok Account Automation · Powered by TJB Management Inc.</p>
          </div>

          {msg && <div style={s.msg}>{msg}</div>}

          {connected === null ? (
            <div style={{ ...s.card, textAlign: 'center', padding: 40 }}>
              <p style={{ color: '#06b6d4', fontSize: 14 }}>Loading…</p>
            </div>
          ) : !connected ? (
            <>
              <ConnectPrompt />
              <LoginGate><AccountPanel /></LoginGate>
              <LoginGate><VideosPanel /></LoginGate>
              <CommentFiltersPanel />
              <AutomatedRulesPanel />
              <LoginGate><SyncPanel /></LoginGate>
              <LoginGate><CommentsPanel /></LoginGate>
              <TestPanel />
              <LoginGate><MentionsPanel /></LoginGate>
              <LoginGate><TrendingPanel /></LoginGate>
            </>
          ) : (
            <>
              <AccountPanel />
              <FollowerTrackingPanel />
              <VideosPanel />
              <CommentFiltersPanel />
              <AutomatedRulesPanel />
              <SyncPanel />
              <CommentsPanel />
              <TestPanel />
              <MentionsPanel />
              <TrendingPanel />
            </>
          )}

        </div>
      </div>
    </>
  );
}

// ── Connect Prompt ────────────────────────────────────────────────────────────

function ConnectPrompt() {
  return (
    <div style={{ ...s.card, textAlign: 'center', padding: '48px 24px' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>🎵</div>
      <h2 style={{ color: '#d4a5ff', fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Connect Your TikTok Account</h2>
      <p style={{ color: '#06b6d4', fontSize: 14, marginBottom: 28, maxWidth: 400, margin: '0 auto 28px' }}>
        Sign in with TikTok to use every tool — your account, videos, comments, sync, mentions and trending. Or use the tools below that don't need it.
      </p>
      <a
        href="/auth/tiktok/system-login?from=/hallie/tiktok/moderation/system"
        style={{ ...s.btn, display: 'inline-block', textDecoration: 'none', padding: '14px 32px', fontSize: 15 }}
      >
        Connect with TikTok
      </a>
    </div>
  );
}

// A tool that needs the TikTok account, shown while logged out: it looks the
// same, but it never calls TikTok. Where its API error would appear, it shows
// a log-in prompt instead (see ApiError).
function LoginGate({ children }) {
  return <LoggedOutContext.Provider value={true}>{children}</LoggedOutContext.Provider>;
}

// Where a tool shows an API error. While logged out, that spot is the log-in prompt.
function ApiError({ text }) {
  if (String(text).includes(LOGIN_MARK)) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, color: '#06b6d4' }}>Tool is unavailable until you log in.</span>
        <a
          href="/auth/tiktok/system-login?from=/hallie/tiktok/moderation/system"
          style={{ ...s.btn, display: 'inline-block', textDecoration: 'none', padding: '8px 16px', fontSize: 13 }}
        >
          Log in with TikTok
        </a>
      </div>
    );
  }
  return <p style={{ fontSize: 13, color: '#f59e0b' }}>{text}</p>;
}

// ── Account Info ──────────────────────────────────────────────────────────────

function AccountPanel() {
  const apiFetch = useApiFetch();
  const [account, setAccount] = useState(undefined);
  const [error, setError] = useState('');
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    apiFetch('/api/system/account')
      .then(r => r.json())
      .then(d => {
        const errCode = d.error?.code;
        const hasError = (d.code && d.code !== 0) || (errCode && errCode !== 'ok' && errCode !== 'success');
        if (hasError) { setError(`API error ${d.code ?? errCode}: ${d.message ?? d.error?.message ?? 'unknown'}`); setAccount(null); }
        else setAccount(d.data ?? d);
      })
      .catch(e => { setError(e.message); setAccount(null); });
  }, []);

  async function disconnect() {
    if (!await themedConfirm('Disconnect your TikTok account and delete all session data? You can reconnect at any time.')) return;
    setDisconnecting(true);
    await fetch('/api/system/disconnect', { method: 'POST' });
    try { localStorage.removeItem('hallie:chat:v1'); } catch { /* ignore */ }  // this browser only; the account copy stays until they delete it
    window.location.href = '/hallie/tiktok/moderation/system';
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Account</h2>
      {account === undefined ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading…</p>
      ) : error ? (
        <ApiError text={error} />
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          {account?.profile_image && <img src={account.profile_image} alt="" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />}
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#f472b6' }}>{account?.display_name ?? '—'}</div>
            <div style={{ fontSize: 13, color: '#06b6d4', marginTop: 4, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              {account?.username && <span>@{account.username}</span>}
              {account?.followers_count != null && <span>{account.followers_count.toLocaleString()} followers</span>}
              {account?.likes != null && <span>{account.likes.toLocaleString()} likes</span>}
              {account?.videos_count != null && <span>{account.videos_count.toLocaleString()} videos</span>}
            </div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexShrink: 0 }}>
            <a href="/auth/tiktok/system-login?from=/hallie/tiktok/moderation/system" style={{ ...s.btnSm, textDecoration: 'none', display: 'inline-block' }}>Reconnect</a>
            <button onClick={disconnect} disabled={disconnecting} style={{ ...s.btnDanger, fontSize: 11 }}>
              {disconnecting ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Videos ────────────────────────────────────────────────────────────────────

function VideosPanel() {
  const apiFetch = useApiFetch();
  const [videos, setVideos] = useState(undefined);
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    apiFetch('/api/system/videos')
      .then(r => r.json())
      .then(d => {
        const errCode = d.error?.code;
        const hasError = (d.code && d.code !== 0) || (errCode && errCode !== 'ok' && errCode !== 'success');
        if (hasError) { setError(`API error ${d.code ?? errCode}: ${d.message ?? d.error?.message ?? 'unknown'}`); setVideos([]); }
        else setVideos(d.data?.videos ?? d.videos ?? []);
      })
      .catch(e => { setError(e.message); setVideos([]); });
  }, []);

  return (
    <div style={s.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ ...s.h2, marginBottom: 0 }}>Videos</h2>
        <button onClick={() => setCollapsed(c => !c)} style={{ background: 'rgba(168,85,247,0.3)', border: '1.5px solid rgba(168,85,247,0.8)', borderRadius: 10, minHeight: 44, color: '#d4a5ff', fontWeight: 600, fontSize: 15, cursor: 'pointer', padding: '8px 14px' }}>
          {collapsed ? 'Show' : 'Hide'}
        </button>
      </div>
      {!collapsed && (videos === undefined ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading…</p>
      ) : error ? (
        <ApiError text={error} />
      ) : videos.length === 0 ? (
        <p style={{ fontSize: 13, color: '#475569' }}>No videos found.</p>
      ) : (
        videos.map((v, i) => (
          <div key={v.item_id ?? i} style={{ display: 'flex', gap: 12, alignItems: 'center', borderBottom: '1px solid #334155', paddingBottom: 12, marginBottom: 12 }}>
            {v.thumbnail_url && <img src={v.thumbnail_url} alt="" style={{ width: 60, height: 80, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, color: '#f472b6', fontWeight: 600, marginBottom: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {v.caption || <span style={{ color: '#475569', fontStyle: 'italic' }}>Untitled</span>}
              </div>
              <div style={{ fontSize: 12, color: '#06b6d4' }}>
                {v.create_time ? new Date(v.create_time * 1000).toLocaleDateString() : ''}
                {v.video_views != null && ` · ${v.video_views.toLocaleString()} views`}
                {v.likes != null && ` · ${v.likes.toLocaleString()} likes`}
                {v.comments != null && ` · ${v.comments.toLocaleString()} comments`}
              </div>
            </div>
          </div>
        ))
      ))}
    </div>
  );
}

// ── Comment Management ────────────────────────────────────────────────────────

function CommentsPanel() {
  const apiFetch = useApiFetch();
  const [videoId, setVideoId] = useState('');
  const [activeVideoId, setActiveVideoId] = useState('');
  const [comments, setComments] = useState(null);
  const [commentsError, setCommentsError] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [replyText, setReplyText] = useState('');

  function extractVideoId(input) {
    const trimmed = input.trim();
    const match = trimmed.match(/\/(?:video|photo)\/(\d+)/);
    if (match) return match[1];
    if (/^\d+$/.test(trimmed)) return trimmed;
    return null;
  }

  function isShortUrl(input) {
    return /tiktok\.com\/t\//i.test(input.trim());
  }

  async function loadComments(vid) {
    const raw = vid || videoId;
    let id = extractVideoId(raw);

    if (!id && isShortUrl(raw)) {
      setCommentsLoading(true);
      setComments(null);
      setCommentsError('');
      try {
        const r = await apiFetch(`/api/system/resolve-video?url=${encodeURIComponent(raw.trim())}`);
        const d = await r.json();
        if (d.error) { setCommentsError(`Could not resolve link: ${d.error}`); setCommentsLoading(false); return; }
        id = d.video_id;
      } catch (e) {
        setCommentsError(`Could not resolve link: ${e.message}`);
        setCommentsLoading(false);
        return;
      }
    }

    if (!id) { setCommentsError('Paste a TikTok video URL, a short share link (tiktok.com/t/…), or a numeric video ID.'); return; }

    setActiveVideoId(id);
    setComments(null);
    setCommentsError('');
    setActionMsg('');
    setReplyTo(null);
    setReplyText('');
    setCommentsLoading(true);

    apiFetch(`/api/system/comments?video_id=${encodeURIComponent(id)}`)
      .then(r => r.json())
      .then(d => {
        if (d.code && d.code !== 0) { setCommentsError(`API error ${d.code}: ${d.message ?? 'unknown'}`); setComments([]); }
        else setComments(d.data?.comments ?? d.comments ?? []);
      })
      .catch(e => { setCommentsError(e.message); setComments([]); })
      .finally(() => setCommentsLoading(false));
  }

  async function doAction(action, extra = {}) {
    setActionMsg('');
    try {
      const res = await apiFetch('/api/system/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, video_id: activeVideoId, ...extra }),
      });
      const data = await res.json();
      if (data.code && data.code !== 0) setActionMsg('Error: ' + (data.message ?? JSON.stringify(data)));
      else { setActionMsg('Done.'); loadComments(activeVideoId); }
    } catch (e) { setActionMsg('Error: ' + e.message); }
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Comment Management</h2>
      <p style={{ fontSize: 12, color: '#06b6d4', marginBottom: 10 }}>Paste a TikTok video or photo link, a share link (tiktok.com/t/…), or a numeric ID to load its comments.</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          style={{ ...s.input, flex: 1 }}
          placeholder="Video ID or TikTok URL…"
          value={videoId}
          onChange={e => setVideoId(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && loadComments()}
        />
        <button style={{ ...s.btn, whiteSpace: 'nowrap' }} onClick={() => loadComments()} disabled={!videoId.trim() || commentsLoading}>
          {commentsLoading ? 'Loading…' : 'Load'}
        </button>
      </div>
      {actionMsg && <div style={s.inlineMsg(!actionMsg.startsWith('Error'))}>{actionMsg}</div>}
      {commentsError ? (
        <ApiError text={commentsError} />
      ) : comments === null ? null : comments.length === 0 ? (
        <p style={{ fontSize: 13, color: '#475569' }}>No comments found.</p>
      ) : (
        comments.map(c => (
          <div key={c.comment_id} style={{ borderBottom: '1px solid #0f172a', paddingBottom: 12, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#f472b6' }}>@{c.username}</span>
                <span style={{ fontSize: 11, color: '#475569', whiteSpace: 'nowrap' }}>
                  {c.create_time ? new Date(c.create_time * 1000).toLocaleDateString() : ''}
                  {c.like_count ? ` · ♥ ${c.like_count}` : ''}
                </span>
              </div>
              <span style={s.statusBadge(c.status === 'HIDDEN')}>
                {c.status === 'HIDDEN' ? 'Hidden' : 'OK'}
              </span>
            </div>
            <p style={{ fontSize: 13, color: '#c4b5fd', margin: '0 0 8px' }}>{c.text}</p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button style={s.btnSm} onClick={() => doAction(c.status === 'HIDDEN' ? 'show' : 'hide', { comment_id: c.comment_id })}>
                {c.status === 'HIDDEN' ? 'Show' : 'Hide'}
              </button>
              <button
                style={{ ...s.btnSm, background: replyTo === c.comment_id ? '#475569' : '#334155' }}
                onClick={() => { setReplyTo(replyTo === c.comment_id ? null : c.comment_id); setReplyText(''); }}
              >
                {replyTo === c.comment_id ? 'Cancel' : '↩ Reply'}
              </button>
            </div>
            {replyTo === c.comment_id && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                <input
                  style={{ ...s.input, flex: 1, padding: '8px 12px', fontSize: 13 }}
                  placeholder="Write a reply…"
                  value={replyText}
                  onChange={e => setReplyText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && replyText.trim()) {
                      doAction('reply', { comment_id: c.comment_id, content: replyText });
                      setReplyText(''); setReplyTo(null);
                    }
                  }}
                />
                <button style={{ ...s.btn, padding: '8px 14px', fontSize: 13 }} onClick={() => {
                  if (!replyText.trim()) return;
                  doAction('reply', { comment_id: c.comment_id, content: replyText });
                  setReplyText(''); setReplyTo(null);
                }}>Send</button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

// ── Comment Sync ──────────────────────────────────────────────────────────────

function VideoLine({ comment }) {
  const label = comment.video_caption || (comment.video_id ? `Video ${comment.video_id}` : '');
  if (!label && !comment.video_url) return null;
  return (
    <div style={{ color: '#06b6d4', fontSize: 12, marginBottom: 4, wordBreak: 'break-word' }}>
      On{' '}
      {comment.video_url ? (
        <a href={comment.video_url} target="_blank" rel="noopener noreferrer" style={{ color: '#67e8f9' }}>
          {label || 'this video'}
        </a>
      ) : (
        <span>{label}</span>
      )}
    </div>
  );
}

function SyncPanel() {
  const apiFetch = useApiFetch();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [mode, setMode] = useState('all');
  const [count, setCount] = useState('20');

  const tabStyle = (active) => ({
    padding: '6px 14px', borderRadius: 6, fontSize: 13, cursor: 'pointer', fontWeight: active ? 600 : 400,
    background: active ? '#334155' : 'transparent', color: active ? '#e2e8f0' : '#06b6d4', border: 'none',
  });

  async function runSync() {
    setLoading(true);
    setResult(null);
    const maxVideos = mode === 'custom' ? parseInt(count, 10) || 20 : null;
    try {
      const res = await apiFetch('/api/system/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxVideos }),
      });
      setResult(await res.json());
    } catch (e) { setResult({ error: e.message }); }
    finally { setLoading(false); }
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Comment Scanner</h2>
      <p style={{ fontSize: 13, color: '#06b6d4', marginBottom: 12 }}>
        Scores all new comments and auto-hides anything that triggers the filter.
      </p>
      <div style={{ display: 'flex', gap: 4, marginBottom: 12 }}>
        <button style={tabStyle(mode === 'all')} onClick={() => setMode('all')}>All videos</button>
        <button style={tabStyle(mode === 'custom')} onClick={() => setMode('custom')}>Last N videos</button>
      </div>
      {mode === 'custom' && (
        <input
          style={{ ...s.input, marginBottom: 12, width: 120 }}
          type="number" min="1"
          value={count}
          onChange={e => setCount(e.target.value)}
          placeholder="# of videos"
        />
      )}
      <button style={{ ...s.btn, opacity: loading ? 0.6 : 1 }} onClick={runSync} disabled={loading}>
        {loading ? 'Syncing…' : 'Auto Moderate Your Comments'}
      </button>
      {result && (
        <div style={{ marginTop: 12, fontSize: 13 }}>
          {result.error ? (
            <ApiError text={`Error: ${result.error}`} />
          ) : (
            <span style={{ color: '#10b981' }}>
              Done — {result.synced} comment{result.synced !== 1 ? 's' : ''} processed
              {result.hidden > 0 ? `, ${result.hidden} hidden` : ''}
              {typeof result.videos === 'number' ? ` across ${result.videos} video${result.videos !== 1 ? 's' : ''}` : ''}
            </span>
          )}
        </div>
      )}
      {result?.stoppedEarly && <ApiError text={`Stopped early, TikTok said: ${result.stoppedEarly}`} />}
      {result?.commentErrors > 0 && <ApiError text={`Couldn't read comments on ${result.commentErrors} video${result.commentErrors !== 1 ? 's' : ''}. TikTok said: ${result.commentError}`} />}
      {result?.comments?.length > 0 && (
        <div style={{ marginTop: 12, maxHeight: 320, overflowY: 'auto', border: '1px solid #334155', borderRadius: 8 }}>
          {[...result.comments].sort((a, b) => (a.action === 'hidden' ? -1 : 0) - (b.action === 'hidden' ? -1 : 0)).map(c => (
            <div key={c.comment_id} style={{ padding: '10px 12px', borderBottom: '1px solid #1e293b', fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ color: '#d946ef', fontWeight: 600 }}>@{c.username ?? 'unknown'}</span>
                <span style={s.statusBadge(c.action === 'hidden')}>
                  {c.action === 'hidden' ? 'Hidden' : 'OK'}
                </span>
              </div>
              <VideoLine comment={c} />
              <div style={{ color: '#f472b6', wordBreak: 'break-word' }}>{c.text || <em style={{ color: '#06b6d4' }}>(no text)</em>}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Automated Rules (keyword → auto-hide, applied during Comment Sync) ────────

function AutomatedRulesPanel() {
  const [rules, setRules] = useState(null);
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  function loadRules() {
    fetch('/api/system/rules')
      .then(r => r.json())
      .then(d => setRules(d.rules ?? []))
      .catch(() => setRules([]));
  }

  useEffect(() => { loadRules(); }, []);

  async function handleCreate(e) {
    e.preventDefault();
    if (!name.trim() || !keywords.trim()) return;
    setSaving(true); setMsg('');
    try {
      const kws = keywords.split(',').map(k => k.trim()).filter(Boolean);
      const res = await fetch('/api/system/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, keywords: kws }),
      });
      const data = await res.json();
      if (!data.ok) setMsg('Error: ' + (data.error ?? JSON.stringify(data)));
      else { setMsg('Rule created.'); setName(''); setKeywords(''); setRules(data.rules); }
    } catch (err) { setMsg('Error: ' + err.message); }
    finally { setSaving(false); }
  }

  async function handleDelete(ruleId) {
    const res = await fetch('/api/system/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', rule_id: ruleId }),
    });
    const data = await res.json();
    if (data.ok) setRules(data.rules);
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Automated Comment Rules</h2>
      <p style={{ fontSize: 12, color: '#06b6d4', marginBottom: 12 }}>
        Comments matching any rule's keywords are automatically hidden the next time Comment Sync runs — not in real time.
      </p>
      {msg && <div style={s.inlineMsg(!msg.startsWith('Error'))}>{msg}</div>}
      <form onSubmit={handleCreate} style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <input style={{ ...s.input, flex: 1 }} placeholder="Rule name" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={{ ...s.input, flex: 1 }} placeholder="Keywords, comma separated" value={keywords} onChange={e => setKeywords(e.target.value)} />
          <button type="submit" style={{ ...s.btn, opacity: saving ? 0.6 : 1 }} disabled={saving}>{saving ? 'Saving…' : 'Add Rule'}</button>
        </div>
      </form>
      {rules === null ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading rules…</p>
      ) : rules.length === 0 ? (
        <p style={{ fontSize: 13, color: '#475569' }}>No rules yet.</p>
      ) : (
        rules.map((rule, i) => (
          <div key={rule.id ?? i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #334155', paddingBottom: 10, marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 14, color: '#f472b6', fontWeight: 600 }}>{rule.name}</div>
              <div style={{ fontSize: 12, color: '#06b6d4', marginTop: 2 }}>{(rule.keywords ?? []).join(', ')}</div>
            </div>
            <button onClick={() => handleDelete(rule.id)} style={s.btnDanger}>Delete</button>
          </div>
        ))
      )}
    </div>
  );
}

// ── Comment Filters (which built-in scorer categories to apply) ──────────────

function CommentFiltersPanel() {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/system/category-filters')
      .then(r => r.json())
      .then(d => { setData(d); setSelected(new Set(d.enabled ?? [])); })
      .catch(() => {});
  }, []);

  function toggle(key) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  async function save() {
    setSaving(true); setMsg('');
    try {
      const res = await fetch('/api/system/category-filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: Array.from(selected) }),
      });
      const d = await res.json();
      if (!d.ok) setMsg('Error: ' + (d.error ?? JSON.stringify(d)));
      else { setMsg('Filters saved.'); setSelected(new Set(d.enabled)); }
    } catch (err) { setMsg('Error: ' + err.message); }
    finally { setSaving(false); }
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Comment Filters</h2>
      {!data || !selected ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading filters…</p>
      ) : (
        <>
          <p style={{ fontSize: 12, color: '#06b6d4', marginBottom: 12 }}>
            Choose which kinds of comments get automatically hidden during Comment Sync. Unchecked categories are left alone even if they'd otherwise score high enough to hide.
          </p>
          {msg && <div style={s.inlineMsg(!msg.startsWith('Error'))}>{msg}</div>}
          {data.categories.map(cat => (
            <label key={cat.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', borderBottom: '1px solid #334155', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={selected.has(cat.key)}
                onChange={() => toggle(cat.key)}
                style={{ marginTop: 3 }}
              />
              <div>
                <div style={{ fontSize: 14, color: '#f472b6', fontWeight: 600 }}>{cat.label}</div>
                <div style={{ fontSize: 12, color: '#06b6d4', marginTop: 2 }}>{cat.description}</div>
              </div>
            </label>
          ))}
          <button style={{ ...s.btn, marginTop: 16, opacity: saving ? 0.6 : 1 }} onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save Filters'}
          </button>
        </>
      )}
    </div>
  );
}

// ── Mentions ──────────────────────────────────────────────────────────────────

// Fixed same-origin endpoint: the path is a literal, so the host can never change.
// Only the type (lowercase letters and underscores) and an encoded username go in the query.
function buildMentionsUrl(type, username) {
  const params = new URLSearchParams();
  params.set('type', /^[a-z_]{1,40}$/.test(type) ? type : 'videos');
  if (username) params.set('username', String(username).slice(0, 100));
  return '/api/system/mentions?' + params.toString();
}

function MentionsPanel() {
  const apiFetch = useApiFetch();
  const [tab, setTab] = useState('videos');
  const [data, setData] = useState(undefined);
  const [error, setError] = useState('');
  const [hashtag, setHashtag] = useState('');
  const [username, setUsername] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  // Pull the connected account's own username from account info instead of
  // asking the operator to type it — hashtag/manage/list requires it as a
  // param but there's no reason to make a human supply data we already have.
  useEffect(() => {
    apiFetch('/api/system/account')
      .then(r => r.json())
      .then(d => {
        const u = (d.data ?? d)?.username;
        if (u) setUsername(u);
      })
      .catch(() => {});
  }, []);

  function extractList(type, d) {
    const dd = d.data ?? {};
    const known = {
      videos: dd.videos,
      comments: dd.comments,
      top_words: dd.words ?? dd.top_words,
      top_hashtags: dd.hashtags ?? dd.top_hashtags,
      tracked_hashtags: dd.hashtags,
    }[type];
    if (Array.isArray(known)) return known;
    // Field names vary per endpoint — fall back to the first array in data
    for (const v of Object.values(dd)) if (Array.isArray(v)) return v;
    return [];
  }

  function load(type) {
    setData(undefined);
    setError('');
    const mentionsUsername = type === 'tracked_hashtags' && username.trim() ? username.trim() : undefined;
    apiFetch(buildMentionsUrl(type, mentionsUsername))
      .then(r => r.json())
      .then(d => {
        if (d.code && d.code !== 0) { setError(`API error ${d.code}: ${d.message ?? 'unknown'}`); setData([]); }
        else setData(extractList(type, d));
      })
      .catch(e => { setError(e.message); setData([]); });
  }

  useEffect(() => {
    // Tracked Hashtags requires a TikTok username. It's usually already
    // known by the time this tab is opened (see the account-info effect
    // above); if not yet, wait rather than fire an error.
    if (tab === 'tracked_hashtags' && !username.trim()) { setData(null); setError(''); return; }
    load(tab);
  }, [tab]);

  // If the account-info fetch resolves after the operator has already
  // switched to this tab, load as soon as the username arrives.
  useEffect(() => {
    if (tab === 'tracked_hashtags' && username.trim() && data === null) load('tracked_hashtags');
  }, [username]);

  async function addHashtag() {
    if (!hashtag.trim()) return;
    setActionMsg('');
    try {
      const res = await apiFetch('/api/system/mentions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add_hashtag', hashtag: hashtag.trim(), username }),
      });
      const d = await res.json();
      if (d.code && d.code !== 0) setActionMsg(`Error: ${d.message ?? 'unknown'}`);
      else { setActionMsg('Hashtag added.'); setHashtag(''); load('tracked_hashtags'); }
    } catch (e) { setActionMsg('Error: ' + e.message); }
  }

  async function removeHashtag(tag) {
    setActionMsg('');
    try {
      const res = await apiFetch('/api/system/mentions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_hashtag', hashtag: tag, username }),
      });
      const d = await res.json();
      if (d.code && d.code !== 0) setActionMsg(`Error: ${d.message ?? 'unknown'}`);
      else if (d.error) setActionMsg(`Error: ${d.error}`);
      else { setActionMsg('Hashtag removed.'); load('tracked_hashtags'); }
    } catch (e) { setActionMsg('Error: ' + e.message); }
  }

  const TABS = [
    ['videos', 'Videos'],
    ['comments', 'Comments'],
    ['top_words', 'Top Words'],
    ['top_hashtags', 'Top Hashtags'],
    ['tracked_hashtags', 'Tracked Hashtags'],
  ];

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Mentions</h2>
      <div style={{ display: 'flex', gap: 4, marginBottom: 12, flexWrap: 'wrap' }}>
        {TABS.map(([key, label]) => (
          <button key={key} style={s.tab(tab === key)} onClick={() => { setTab(key); setActionMsg(''); }}>{label}</button>
        ))}
      </div>

      {tab === 'tracked_hashtags' && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input
            style={{ ...s.input, flex: 1 }}
            placeholder="Add hashtag to track (without #)…"
            value={hashtag}
            onChange={e => setHashtag(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addHashtag()}
          />
          <button style={{ ...s.btn, whiteSpace: 'nowrap' }} onClick={addHashtag}>Add</button>
        </div>
      )}
      {actionMsg && <div style={s.inlineMsg(!actionMsg.startsWith('Error'))}>{actionMsg}</div>}

      {data === null ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading your account info…</p>
      ) : data === undefined ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading…</p>
      ) : error ? (
        <ApiError text={error} />
      ) : data.length === 0 ? (
        <p style={{ fontSize: 13, color: '#475569' }}>No data found.</p>
      ) : (
        data.map((item, i) => (
          <div key={item.item_id ?? item.video_id ?? item.comment_id ?? item.hashtag ?? item.word ?? i} style={{ borderBottom: '1px solid #0f172a', paddingBottom: 10, marginBottom: 10, fontSize: 13, color: '#c4b5fd' }}>
            {typeof item === 'string' && tab !== 'tracked_hashtags' && item}
            {tab === 'videos' && typeof item !== 'string' && <>{item.caption ?? item.title ?? item.item_id ?? item.video_id} <span style={{ color: '#06b6d4' }}>{item.create_time ? new Date(item.create_time * 1000).toLocaleDateString() : ''}</span></>}
            {tab === 'comments' && typeof item !== 'string' && <>@{item.username ?? 'unknown'}: {item.text}</>}
            {tab === 'top_words' && typeof item !== 'string' && (item.word ? <>{item.word}{item.count != null && ` · ${item.count}`}</> : JSON.stringify(item))}
            {tab === 'top_hashtags' && typeof item !== 'string' && (item.hashtag ? <>#{item.hashtag}{item.count != null && ` · ${item.count}`}</> : JSON.stringify(item))}
            {tab === 'tracked_hashtags' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>#{typeof item === 'string' ? item : (item.hashtag ?? JSON.stringify(item))}</span>
                <button style={s.btnDanger} onClick={() => removeHashtag(typeof item === 'string' ? item : item.hashtag)}>Remove</button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

// ── Trending & Discovery ──────────────────────────────────────────────────────

function TrendingPanel() {
  const apiFetch = useApiFetch();
  const [tab, setTab] = useState('trending');
  const [keyword, setKeyword] = useState('');
  const [businessCategory, setBusinessCategory] = useState('');
  const [data, setData] = useState(undefined);
  const [error, setError] = useState('');

  function extractList(type, d) {
    const dd = d.data ?? {};
    const known = {
      trending: dd.list ?? dd.trending_list ?? dd.videos,
      keywords: dd.search_keywords ?? dd.keywords, // TikTok returns search_keywords: string[]
      hashtags: dd.hashtags,
      benchmark: dd.benchmark ? [dd.benchmark] : undefined,
    }[type];
    if (Array.isArray(known)) return known;
    // Field names vary per endpoint — fall back to the first array in data
    for (const v of Object.values(dd)) if (Array.isArray(v)) return v;
    return [];
  }

  function load() {
    setData(undefined);
    setError('');
    const params = new URLSearchParams({ type: tab });
    if (keyword.trim()) params.set('keyword', keyword.trim());
    if (businessCategory.trim()) params.set('business_category', businessCategory.trim());
    apiFetch(`/api/system/trending?${params}`)
      .then(r => r.json())
      .then(d => {
        if (d.code && d.code !== 0) { setError(`API error ${d.code}: ${d.message ?? 'unknown'}`); setData([]); }
        else setData(extractList(tab, d));
      })
      .catch(e => { setError(e.message); setData([]); });
  }

  useEffect(() => {
    // Keywords, Hashtag Suggestions, and Benchmark all require non-empty
    // input — don't auto-fire on tab switch and throw an error before the
    // user has typed anything.
    if ((tab === 'keywords' || tab === 'hashtags') && !keyword.trim()) { setData(null); setError(''); return; }
    if (tab === 'benchmark' && !businessCategory.trim()) { setData(null); setError(''); return; }
    load();
  }, [tab]);

  // Selecting a category should search immediately, not wait for a click.
  useEffect(() => {
    if (tab === 'benchmark' && businessCategory.trim()) load();
  }, [businessCategory]);

  const TABS = [
    ['trending', 'Trending'],
    ['keywords', 'Keywords'],
    ['hashtags', 'Hashtag Suggestions'],
    ['benchmark', 'Benchmark'],
  ];

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Trending & Discovery</h2>
      <div style={{ display: 'flex', gap: 4, marginBottom: 12, flexWrap: 'wrap' }}>
        {TABS.map(([key, label]) => (
          <button key={key} style={s.tab(tab === key)} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === 'benchmark' ? (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <select
            style={{ ...s.input, flex: 1 }}
            value={businessCategory}
            onChange={e => setBusinessCategory(e.target.value)}
          >
            <option value="">Select a business category…</option>
            {BUSINESS_CATEGORIES.map(c => (
              <option key={c} value={c}>{categoryLabel(c)}</option>
            ))}
          </select>
          <button style={{ ...s.btn, whiteSpace: 'nowrap' }} onClick={load}>Search</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input
            style={{ ...s.input, flex: 1 }}
            placeholder={tab === 'keywords' || tab === 'hashtags' ? 'Keyword (required)…' : 'Keyword (optional)…'}
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && load()}
          />
          <button style={{ ...s.btn, whiteSpace: 'nowrap' }} onClick={load}>Search</button>
        </div>
      )}

      {data === null ? (
        <p style={{ fontSize: 13, color: '#475569' }}>{tab === 'benchmark' ? 'Enter a business category and hit Search.' : 'Type a keyword and hit Search.'}</p>
      ) : data === undefined ? (
        <p style={{ fontSize: 13, color: '#475569' }}>Loading…</p>
      ) : error ? (
        <ApiError text={error} />
      ) : data.length === 0 ? (
        <p style={{ fontSize: 13, color: '#475569' }}>No data found.</p>
      ) : (
        data.map((item, i) => (
          <div key={typeof item === 'string' ? item : (item.id ?? item.keyword ?? item.hashtag ?? item.name ?? i)} style={{ borderBottom: '1px solid #0f172a', paddingBottom: 10, marginBottom: 10, fontSize: 13, color: '#c4b5fd' }}>
            {typeof item === 'string' ? (
              item
            ) : tab === 'hashtags' && item.name ? (
              <>#{item.name}{item.view_count != null && <span style={{ color: '#06b6d4' }}> · {item.view_count.toLocaleString()} views</span>}</>
            ) : (
              JSON.stringify(item)
            )}
          </div>
        ))
      )}
    </div>
  );
}

// ── Test Moderation ───────────────────────────────────────────────────────────

function TestPanel() {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);

  async function test() {
    const res = await fetch('/api/moderate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, type: 'test', send_alert: false }),
    });
    setResult(await res.json());
  }

  return (
    <div style={s.card}>
      <h2 style={s.h2}>Test Moderation</h2>
      <textarea
        style={{ background: '#0f172a', border: '1px solid #475569', borderRadius: 8, padding: '10px 14px', color: '#f472b6', fontSize: 14, width: '100%', boxSizing: 'border-box', minHeight: 80, resize: 'vertical' }}
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Paste a comment to score it…"
      />
      <button style={{ ...s.btn, marginTop: 10 }} onClick={test} disabled={!text.trim()}>Score It</button>
      {result && (
        <pre style={{ marginTop: 12, background: '#0f172a', padding: 12, borderRadius: 8, fontSize: 12, color: '#d946ef', overflowX: 'auto' }}>
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </div>
  );
}
