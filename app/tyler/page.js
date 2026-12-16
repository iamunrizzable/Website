'use client';

import './page.css';

import { useEffect } from 'react';
import SiteMenu from '@/app/SiteMenu';

export default function TylerHub() {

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
          <h1>Tyler</h1>
          <p className="subtitle">Tyler @ TJB Mgmt</p>
          <span className="badge">⚡ Creator Manager & Agency Founder</span>
        </div>

        <div className="grid">
          <a href="/tyler/about/tyler" className="card section">
            <span className="card-icon">👤</span>
            <span className="card-title">About Tyler</span>
            <span className="card-desc">Five years managing TikTok LIVE creators — his experience, what he handles, and how he works.</span>
            <span className="card-link">MEET TYLER →</span>
          </a>

          <a href="/tyler/contact/tyler" className="card section">
            <span className="card-icon">🔗</span>
            <span className="card-title">Connect with Tyler</span>
            <span className="card-desc">Phone, email, TikTok, Discord, Instagram, Snapchat, X, PlayStation, playlists, and more.</span>
            <span className="card-link">CONNECT →</span>
          </a>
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
