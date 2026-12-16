'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';

import './site-menu.css';

// The one site-wide menu. Every page renders <SiteMenu /> instead of its own
// copy, so the items, order and look can't drift apart between pages.
const MAIN_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/tyler', label: 'Tyler' },
  { href: '/hallie', label: 'Hallie™' },
  { href: '/news', label: 'Newsletters' },
  { href: '/agencies', label: 'Creator Networks' },
  { href: '/system/status', label: 'System Status' },
  { href: '/legal', label: 'Legal' },
];

const VISITOR_LINKS = [
  { href: '/hallie/account', label: 'TJB ACCOUNT USER LOGIN' },
  { href: '/admin/login', label: 'Log in as a TJB Administrator' },
];

// Admin pages are already signed in, so they get the panel link instead of the logins.
const ADMIN_LINKS = [{ href: '/admin', label: 'Admin Panel' }];
const ADMIN_AREAS = ['/admin', '/hallie/tiktok/moderation/system'];

export default function SiteMenu() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() || '';
  const isAdminArea = ADMIN_AREAS.some((p) => pathname === p || pathname.startsWith(p + '/'));
  const links = [...MAIN_LINKS, ...(isAdminArea ? ADMIN_LINKS : VISITOR_LINKS)];

  return (
    <>
      <button
        type="button"
        className="site-menu-button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ☰ Menu
      </button>
      <div className={`site-menu-dropdown${open ? ' active' : ''}`}>
        {links.map((link) => (
          <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
            {link.label}
          </a>
        ))}
      </div>
    </>
  );
}
