'use client';

import { useCallback, useEffect, useState } from 'react';

const card = {
  background: '#1e293b',
  borderRadius: 12,
  padding: 24,
  marginBottom: 20,
  border: '2px solid rgba(168,85,247,0.25)',
  color: '#f472b6',
};
const muted = { color: '#06b6d4', fontSize: 12 };
const numberStyle = { color: '#f0abfc', fontSize: 23, fontWeight: 700, fontVariantNumeric: 'tabular-nums' };

function formatNumber(value) {
  return value == null ? '—' : Number(value).toLocaleString();
}

function formatDate(value) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export default function FollowerTrackingPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/system/followers', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not load follower analytics.');
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const metrics = data?.metrics ?? [];
  const latest = metrics[metrics.length - 1];
  const totals = metrics.reduce((sum, row) => ({
    gained: sum.gained + (row.daily_new_followers ?? 0),
    lost: sum.lost + (row.daily_lost_followers ?? 0),
    net: sum.net + (row.daily_total_followers ?? 0),
  }), { gained: 0, lost: 0, net: 0 });

  return (
    <section style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <h2 style={{ color: '#d946ef', fontSize: 16, fontWeight: 600, margin: 0, letterSpacing: 1, textTransform: 'uppercase' }}>
          Follower Tracking
        </h2>
        <button onClick={refresh} disabled={loading} style={{
          background: '#334155', color: '#f472b6', border: 0, borderRadius: 6,
          padding: '7px 12px', cursor: loading ? 'wait' : 'pointer', fontSize: 12,
        }}>{loading ? 'Refreshing…' : 'Refresh data'}</button>
      </div>
      <p style={{ ...muted, margin: '0 0 18px' }}>
        {data?.username ? `@${data.username} · ` : ''}TikTok Business Analytics · daily figures may be delayed 24–48 hours.
      </p>

      {loading && !data ? (
        <p style={muted}>Loading follower analytics…</p>
      ) : error ? (
        <p role="alert" style={{ color: '#f59e0b', fontSize: 13 }}>{error}</p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: 12, marginBottom: 18 }}>
            <div style={{ background: '#0f172a', borderRadius: 8, padding: 14 }}>
              <div style={muted}>Current followers</div>
              <div style={numberStyle}>{formatNumber(data?.followers_count)}</div>
            </div>
            <div style={{ background: '#0f172a', borderRadius: 8, padding: 14 }}>
              <div style={muted}>Lost · 60 days</div>
              <div style={{ ...numberStyle, color: '#f87171' }}>{formatNumber(totals.lost)}</div>
            </div>
            <div style={{ background: '#0f172a', borderRadius: 8, padding: 14 }}>
              <div style={muted}>Gained · 60 days</div>
              <div style={{ ...numberStyle, color: '#34d399' }}>{formatNumber(totals.gained)}</div>
            </div>
            <div style={{ background: '#0f172a', borderRadius: 8, padding: 14 }}>
              <div style={muted}>Net change · 60 days</div>
              <div style={numberStyle}>{totals.net > 0 ? '+' : ''}{formatNumber(totals.net)}</div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #334155', paddingTop: 14 }}>
            <div style={{ color: '#d946ef', fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Daily follower activity</div>
            {metrics.length === 0 ? (
              <p style={muted}>TikTok has not returned daily follower metrics for this account yet.</p>
            ) : (
              <div style={{ maxHeight: 300, overflowY: 'auto' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr repeat(3, minmax(66px, auto))', gap: 8, padding: '7px 4px', color: '#94a3b8', fontSize: 11, borderBottom: '1px solid #334155' }}>
                  <span>Date (UTC)</span><span style={{ textAlign: 'right' }}>Gained</span><span style={{ textAlign: 'right' }}>Lost</span><span style={{ textAlign: 'right' }}>Net</span>
                </div>
                {[...metrics].reverse().map(row => (
                  <div key={row.date} style={{ display: 'grid', gridTemplateColumns: '1fr repeat(3, minmax(66px, auto))', gap: 8, padding: '8px 4px', fontSize: 12, borderBottom: '1px solid rgba(51,65,85,0.55)' }}>
                    <span style={{ color: '#cbd5e1' }}>{formatDate(row.date)}</span>
                    <span style={{ color: '#34d399', textAlign: 'right' }}>{formatNumber(row.daily_new_followers)}</span>
                    <span style={{ color: '#f87171', textAlign: 'right' }}>{formatNumber(row.daily_lost_followers)}</span>
                    <span style={{ color: '#f0abfc', textAlign: 'right' }}>{row.daily_total_followers == null ? '—' : `${row.daily_total_followers > 0 ? '+' : ''}${formatNumber(row.daily_total_followers)}`}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p style={{ ...muted, margin: '14px 0 0', lineHeight: 1.5 }}>
            TikTok's Business API returns daily follower totals and gains/losses, not the usernames of individual unfollowers. This panel reports the exact aggregate loss count; individual identity tracking requires a separate approved follower-list data source.
          </p>
          {data?.refreshed_at && <p style={{ ...muted, margin: '8px 0 0', opacity: 0.7 }}>Last refreshed {new Date(data.refreshed_at).toLocaleString()}</p>}
        </>
      )}
    </section>
  );
}
