'use client';

import './page.css';

import { useEffect } from 'react';
import SiteMenu from '@/app/SiteMenu';

// Newest first — new entries get added to the top of this array so older
// letters naturally sink toward the bottom of the page.
const NEWSLETTERS = [
  {
    date: 'September 26, 2026',
    title: 'Email Services Have Been Restored.',
    desc: "Some inbound email to the tjbmanagementinc.com domain was briefly rejected by Apple's iCloud mail servers. It's resolved as of September 27, 2026.",
    href: '/news/email/services/unavailable/announced/9/26/2026',
  },
  {
    date: 'September 24, 2026',
    title: 'Closed for Grand Theft Auto VI.',
    desc: 'TJB Management Inc. will close November 19–30 for the release of Grand Theft Auto VI. We return December 1.',
    href: '/news/closed/for/grand/theft/auto/vi',
  },
  {
    date: 'September 10, 2026',
    title: 'Notice of Suspension of TikTok Services Withdrawn',
    desc: 'TikTok paid what they owe us — the proposed suspension of our TikTok servers, agency, and support is withdrawn.',
    href: '/news/notice/of/tiktok/services/suspension/published/on/9/10/2026/withdrawn',
  },
  {
    date: 'September 10, 2026',
    title: 'Notice of suspension of TJB Management inc\'s Tiktok Services to take effect 9/11/2026 at 12 PM ET.',
    desc: 'Notice of a suspension of our TikTok Services, effective September 11, 2026 at 12 PM ET, if TikTok does not pay what it owes.',
    href: '/news/notice/of/tiktok/suspension/on/9/10/2026',
  },
];

export default function News() {

  useEffect(() => {
    const sections = document.querySelectorAll('.section');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
        } else {
          entry.target.classList.remove('visible');
        }
      });
    }, { threshold: 0.1 });
    sections.forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <>

      <div className="fade-top"></div>

      <SiteMenu />

      <main>
        <div className="header section">
          <h1>Newsletters</h1>
          <p className="subtitle">TJB Management Inc. · Public Letters & Statements</p>
          <span className="badge">📰 Letters and Statements</span>
        </div>

        <div className="list">
          {NEWSLETTERS.map(letter => (
            <a key={letter.href} href={letter.href} className="card section">
              <span className="card-date">{letter.date}</span>
              <span className="card-title">{letter.title}</span>
              <span className="card-desc">{letter.desc}</span>
              <span className="card-link">READ LETTER →</span>
            </a>
          ))}
        </div>

        <footer>
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
          <p>All other logos and trademarks are the property of their respective owners and are not affiliated with or endorsed by TJB Management Inc.</p>
          <p>All rights not expressly granted herein are reserved by TJB Management Inc.</p>
        </footer>
      </main>
    </>
  );
}
