'use client';

import './page.css';

import { useState } from 'react';

const TOOLS = [
  {
    href: '/hallie/writer',
    title: 'Hallie™ Writer',
    desc: 'Draft emails and DMs — as Hallie speaking on your behalf, or as yourself in your own voice.',
  },
  {
    href: '/admin/internal/hallie/app',
    title: 'Hallie App',
    desc: 'The native iPhone and iPad app. Admin sign-in only. Status, what it includes, and what is still to come.',
  },
  {
    href: '/admin/security',
    title: 'Security',
    desc: 'Permanently ban devices from the site by Fingerprint ID.',
  },
  {
    href: '/admin/security/passkeys',
    title: 'Passkeys',
    desc: 'Add or remove the passkeys (Face ID / Touch ID) required at admin sign-in, as the last step, after the password, emailed code and authenticator code.',
  },
  {
    href: '/admin/security/storage',
    title: 'Storage',
    desc: 'How full the database is and which data uses the most space.',
  },
  {
    href: '/admin/security/accounts',
    title: 'TJB Accounts',
    desc: 'Every verified TJB account, with the devices it signed in from. Ban an account and all its devices at once.',
  },
  {
    href: '/admin/visitor/list',
    title: 'Site Visitors',
    desc: 'Every visitor the site has identified, banned or not — first seen, last seen, visit count, IP, and location.',
  },
  {
    href: '/api/admin/backup-download',
    title: 'Backup Download',
    desc: 'Download the Hallie VM migration backup (zip). Temporary — contains credentials.',
  },
  {
    href: '/api/admin/backup-download?link=1',
    title: 'Backup Download Link',
    desc: 'Show the 10-minute download link for the backup as text, to copy instead of downloading.',
  },
  {
    href: '/admin/internal/hallie/memory',
    title: 'Hallie Memory',
    desc: "Hallie's long-term memory, daily log and security log. Add, edit, delete, or import from her backup. Only visible to you.",
  },
  {
    href: '/admin/security/kill/switches',
    title: 'Kill Switches',
    desc: 'Shut off the TikTok Agency, the C2 Agency, or the entire site, instantly.',
  },
];

export default function AdminTools() {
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
        <a href="/admin" onClick={() => setMenuOpen(false)}>Admin Panel</a>
      </div>

      <div className="admin-page">
        <div className="admin-content">
          <h1 className="admin-h1">
            Your Tools
          </h1>
          <p className="admin-subtitle">
            Everything you're signed in for, in one place.
          </p>

          {TOOLS.map(tool => (
            <a
              key={tool.href}
              href={tool.href}
              className="tool-card"
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#a855f7'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(168,85,247,0.25)'; }}
            >
              <div className="tool-title">{tool.title}</div>
              <div className="tool-desc">{tool.desc}</div>
            </a>
          ))}
          <a
            href="/admin/login"
            className="tool-card"
            onClick={async (e) => {
              e.preventDefault();
              await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
              window.location.href = '/admin/login';
            }}
          >
            <div className="tool-title">Log out</div>
            <div className="tool-desc">End this admin session on this device.</div>
          </a>
        </div>
      </div>
    </>
  );
}
