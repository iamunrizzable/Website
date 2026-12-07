'use client';

import './page.css';
import { useEffect, useRef, useState } from 'react';

// Costa City for TJB account holders. The game runs in a sandboxed frame (no
// cookies, no access to this page); it hands its progress to this page, which
// saves it to the player's TJB account.
export default function CostaCityPlay() {
  const [state, setState] = useState('loading'); // loading | signin | play | error
  const frame = useRef(null);
  const saved = useRef(null);

  useEffect(() => {
    fetch('/api/costa-city/save', { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 401) return setState('signin');
        if (!r.ok) return setState('error');
        saved.current = (await r.json()).save;
        setState('play');
      })
      .catch(() => setState('error'));
  }, []);

  useEffect(() => {
    if (state !== 'play') return undefined;
    let timer = null, pending = null;
    const flush = () => {
      timer = null;
      if (!pending) return;
      const body = JSON.stringify({ save: pending });
      pending = null;
      fetch('/api/costa-city/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    };
    const onMessage = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return; // only the game frame
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'cc:hello') frame.current.contentWindow.postMessage({ type: 'cc:load', save: saved.current }, '*');
      if (m.type === 'cc:save' && m.save && typeof m.save === 'object') {
        pending = m.save;
        if (!timer) timer = setTimeout(flush, 2000); // at most one save every 2 s
      }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('pagehide', flush); if (timer) clearTimeout(timer); flush(); };
  }, [state]);

  if (state === 'play') {
    return <iframe ref={frame} className="ccp-frame" title="Costa City" src="/api/costa-city/game" sandbox="allow-scripts allow-pointer-lock" allow="fullscreen" />;
  }
  return (
    <div className="ccp-gate">
      <h1>COSTA CITY</h1>
      {state === 'loading' && <p>Loading…</p>}
      {state === 'signin' && (<>
        <p>Sign in with your TJB account to play. Your progress saves to your account.</p>
        <a href="/hallie/account?next=/costa-city">Sign in</a>
      </>)}
      {state === 'error' && <p>Costa City couldn&apos;t load. Try again in a moment.</p>}
    </div>
  );
}
