'use client';

import { useMemo, useState } from 'react';

const initialComments = [
  {
    id: 'demo-001',
    user: '@sample_account',
    age: '2h ago',
    text: 'You should be ashamed. People like you are disgusting.',
    category: 'Abusive language',
    score: 96,
    severity: 'high',
    reason: 'Personal attack and degrading language directed at the creator.',
  },
  {
    id: 'demo-002',
    user: '@promo_daily',
    age: '3h ago',
    text: 'Earn $500 a day from home. Click my bio now!!!',
    category: 'Spam / solicitation',
    score: 91,
    severity: 'high',
    reason: 'Unsolicited promotional claim and repeated call to action.',
  },
  {
    id: 'demo-003',
    user: '@viewer_one',
    age: '4h ago',
    text: 'I disagree with this take, but I appreciate the discussion.',
    category: 'Critical discussion',
    score: 8,
    severity: 'low',
    reason: 'Disagreement without a personal attack or apparent policy concern.',
  },
];

const styles = {
  page: { minHeight: '100vh', background: '#080b16', color: '#f8fafc', fontFamily: 'Inter, system-ui, sans-serif', padding: '36px 18px 64px' },
  wrap: { maxWidth: 940, margin: '0 auto' },
  panel: { background: 'linear-gradient(145deg,#15152b,#111827)', border: '1px solid rgba(192,132,252,.24)', borderRadius: 18, padding: 22, marginTop: 18, boxShadow: '0 18px 60px rgba(0,0,0,.22)' },
  muted: { color: '#9ca3af' },
  button: { background: 'linear-gradient(90deg,#9333ea,#c026d3)', color: 'white', border: 0, borderRadius: 10, padding: '11px 16px', fontWeight: 700, cursor: 'pointer' },
  smallButton: { background: '#25243c', color: '#e9d5ff', border: '1px solid #51406c', borderRadius: 8, padding: '8px 11px', cursor: 'pointer', fontWeight: 650 },
};

export default function HalliePressDemo() {
  const [comments, setComments] = useState(initialComments);
  const [analyzed, setAnalyzed] = useState(false);
  const [filter, setFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [videoUrl, setVideoUrl] = useState('https://www.tiktok.com/@creator/video/example');

  const visible = useMemo(() => comments.filter((comment) => {
    if (filter === 'flagged') return comment.severity === 'high';
    if (filter === 'hidden') return comment.hidden;
    return !comment.hidden;
  }), [comments, filter]);

  function analyze() {
    setAnalyzed(true);
    setNotice('Analysis complete. Review the sample findings below before taking any moderation action.');
  }

  function hideComment(id) {
    setComments((current) => current.map((comment) => comment.id === id ? { ...comment, hidden: true } : comment));
    setNotice('Demo action complete: this sample comment is now marked hidden in the walkthrough. No TikTok account or live comment was changed.');
  }

  const hiddenCount = comments.filter((comment) => comment.hidden).length;

  return (
    <main style={styles.page}>
      <div style={styles.wrap}>
        <a href="/hallie" style={{ color: '#c4b5fd', textDecoration: 'none', fontSize: 13 }}>← Hallie</a>
        <div style={{ marginTop: 28, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: 52, height: 52, borderRadius: 15, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg,#9333ea,#db2777)', fontSize: 25, fontWeight: 900 }}>H</div>
          <div>
            <div style={{ color: '#c4b5fd', fontSize: 12, fontWeight: 800, letterSpacing: 2 }}>TJB MANAGEMENT INC.</div>
            <h1 style={{ margin: '3px 0 0', fontSize: 32, letterSpacing: '-1px' }}>Hallie™ TikTok Moderation</h1>
          </div>
        </div>
        <p style={{ color: '#cbd5e1', lineHeight: 1.65, maxWidth: 760, marginTop: 16 }}>
          An interactive walkthrough of reviewing comments on a video that has already been published,
          identifying potentially harmful or promotional comments, and applying a moderation action.
        </p>

        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', marginTop: 16 }}>
          <span style={{ background: '#3b1d57', color: '#e9d5ff', padding: '6px 10px', borderRadius: 99, fontSize: 12, fontWeight: 800 }}>INTERACTIVE DEMO</span>
          <span style={{ background: '#172554', color: '#bfdbfe', padding: '6px 10px', borderRadius: 99, fontSize: 12, fontWeight: 700 }}>SAMPLE DATA ONLY</span>
        </div>

        <section style={styles.panel}>
          <h2 style={{ margin: 0, fontSize: 17 }}>1. Select an existing post</h2>
          <p style={{ ...styles.muted, fontSize: 13, lineHeight: 1.6 }}>In the live product, an authorized creator can load comments from an already-published TikTok video. This walkthrough uses a fictional post and sample comments.</p>
          <label htmlFor="video-url" style={{ display: 'block', color: '#c4b5fd', fontSize: 12, fontWeight: 700, marginBottom: 7 }}>EXAMPLE VIDEO URL</label>
          <input id="video-url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', background: '#080b16', color: '#e5e7eb', border: '1px solid #4b4564', borderRadius: 9, padding: 12 }} />
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 }}>
            <button style={styles.button} onClick={analyze}>Analyze sample comments</button>
            <span style={{ ...styles.muted, fontSize: 12 }}>No external account connection is made.</span>
          </div>
        </section>

        <section style={styles.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 17 }}>2. Review comment findings</h2>
              <p style={{ ...styles.muted, fontSize: 13, marginBottom: 0 }}> {analyzed ? 'Sample analysis results' : 'Run the sample analysis to view the walkthrough results'} </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ background: '#3f1d2e', color: '#fda4af', borderRadius: 8, padding: '7px 10px', fontSize: 12 }}>Flagged: {comments.filter((c) => c.severity === 'high' && !c.hidden).length}</span>
              <span style={{ background: '#12352c', color: '#86efac', borderRadius: 8, padding: '7px 10px', fontSize: 12 }}>Hidden in demo: {hiddenCount}</span>
            </div>
          </div>
          {analyzed && (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '18px 0' }}>
                {[
                  ['all', 'Visible comments'],
                  ['flagged', 'Flagged for review'],
                  ['hidden', 'Hidden in demo'],
                ].map(([key, label]) => (
                  <button key={key} onClick={() => setFilter(key)} style={{ ...styles.smallButton, background: filter === key ? '#63309a' : '#25243c' }}>{label}</button>
                ))}
              </div>
              {visible.length === 0 ? <p style={styles.muted}>No comments in this view.</p> : visible.map((comment) => (
                <article key={comment.id} style={{ borderTop: '1px solid #343047', padding: '16px 0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <strong style={{ color: '#e9d5ff' }}>{comment.user} <span style={{ color: '#81879a', fontWeight: 400 }}>· {comment.age}</span></strong>
                    <span style={{ color: comment.severity === 'high' ? '#fda4af' : '#86efac', fontSize: 12, fontWeight: 800 }}>{comment.score}/100 risk indicator</span>
                  </div>
                  <p style={{ color: '#f8fafc', lineHeight: 1.55, margin: '10px 0' }}>{comment.text}</p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ background: comment.severity === 'high' ? '#4a1f31' : '#18372d', color: comment.severity === 'high' ? '#fda4af' : '#86efac', borderRadius: 6, padding: '5px 8px', fontSize: 11, fontWeight: 750 }}>{comment.category}</span>
                    {comment.hidden && <span style={{ color: '#86efac', fontSize: 12, fontWeight: 800 }}>HIDDEN IN DEMO</span>}
                  </div>
                  <p style={{ ...styles.muted, fontSize: 12, lineHeight: 1.55, margin: '9px 0' }}>Why it was scored: {comment.reason}</p>
                  {!comment.hidden && comment.severity === 'high' && (
                    <button style={styles.smallButton} onClick={() => hideComment(comment.id)}>Simulate TikTok Hide Comment</button>
                  )}
                </article>
              ))}
            </>
          )}
        </section>

        {notice && <div role="status" style={{ ...styles.panel, borderColor: '#7c3aed', color: '#ddd6fe', fontSize: 13 }}>{notice}</div>}

        <section style={styles.panel}>
          <h2 style={{ margin: 0, fontSize: 17 }}>3. What this demonstration proves—and what it doesn’t</h2>
          <ul style={{ color: '#cbd5e1', lineHeight: 1.8, paddingLeft: 20, fontSize: 13 }}>
            <li>Shows the review flow for comments associated with an already-published video.</li>
            <li>Shows sample risk indicators and plain-language reasons for review.</li>
            <li>Lets you simulate a Hide Comment action on sample data.</li>
            <li>Does not connect to TikTok, retrieve real comments, or change a real account.</li>
            <li>Risk scores and comments on this page are illustrative, not live model output.</li>
          </ul>
          <p style={{ color: '#a5b4fc', fontSize: 12, lineHeight: 1.6, marginBottom: 0 }}>
            In the connected product, moderation actions use the platform’s available controls and account authorization. This page is a self-contained press demonstration only.
          </p>
        </section>

        <footer style={{ color: '#81879a', fontSize: 12, marginTop: 24, textAlign: 'center' }}>
          Hallie™ · TJB Management Inc. · <a href="https://www.tjbmanagementinc.com" style={{ color: '#c4b5fd' }}>Company website</a>
        </footer>
      </div>
    </main>
  );
}
