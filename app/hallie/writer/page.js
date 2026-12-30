'use client';

import './page.css';

import { useState } from 'react';

const s = {
  page: { minHeight: '100vh', background: 'transparent', color: '#f472b6', fontFamily: 'system-ui,sans-serif', padding: '32px 20px', position: 'relative', zIndex: 10 },
  card: { background: '#1e293b', borderRadius: 12, padding: 24, marginBottom: 20, border: '2px solid rgba(168,85,247,0.25)', animation: 'borderGlow 3s ease-in-out infinite' },
};

export default function HallieWriter() {
  const [menuOpen, setMenuOpen] = useState(false);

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
        <a href="/hallie/account" onClick={() => setMenuOpen(false)}>TJB ACCOUNT USER LOGIN</a>
        <a href="/admin/login" onClick={() => setMenuOpen(false)}>Log in as a TJB Administrator</a>
      </div>

      <div style={s.page}>
        <div style={{ maxWidth: 700, margin: '0 auto' }}>
          <a href="/admin" style={{ color: '#a855f7', fontSize: 13, textDecoration: 'none', display: 'inline-block', marginBottom: 8 }}>← All Tools</a>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#d4a5ff', marginBottom: 4, animation: 'glowPulse 3s ease-in-out infinite' }}>
            Writer
          </h1>
          <div style={s.card}>
            <p style={{ color: '#a5f3fc', fontSize: 15, lineHeight: 1.6, margin: 0 }}>
              The Writer is in the TJB app now, in its admin tools. It writes on your own device, as you or as Hallie.
              Nothing you paste goes to an AI company, and nothing is sent for you.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
