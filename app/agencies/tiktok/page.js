'use client';

import './page.css';

import { useEffect } from 'react';
import SiteMenu from '@/app/SiteMenu';

export default function AgencyHub() {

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
          <h1>TikTok Agency</h1>
          <p className="subtitle">TJB Management Inc. · Agency, Guidelines, Streaming Resources & TikTok Tools</p>
          <span className="badge">⚡ Free to Join</span>
        </div>

        <div className="grid">
          <a href="/agencies/tiktok/about" className="card section">
            <span className="card-icon">🏢</span>
            <span className="card-title">About the TikTok Agency</span>
            <span className="card-desc">Who TJB Management is, what we offer creators, and how to join — free, with real support from Tyler and Hallie.</span>
            <span className="card-link">VIEW TIKTOK AGENCY →</span>
          </a>

          <a href="/agencies/tiktok/streaming/basics" className="card section">
            <span className="card-icon">📺</span>
            <span className="card-title">Streaming Basics & FAQs</span>
            <span className="card-desc">Going LIVE, gifts and diamonds, Super Fan and Fan Club, Co-Host and Match, visual setup, stream tips, and frequently asked questions.</span>
            <span className="card-link">VIEW GUIDE →</span>
          </a>

          <a href="/agencies/tiktok/tiktok/community/guidelines" className="card section">
            <span className="card-icon">📜</span>
            <span className="card-title">TikTok Community Guidelines</span>
            <span className="card-desc">The 6 main Community Guidelines policies, what's not allowed on LIVE, and gift-baiting rules — with best practices and quick self-checks.</span>
            <span className="card-link">VIEW GUIDELINES →</span>
          </a>

          <a href="/legal/policies/and/procedures/tiktok/agency" className="card section">
            <span className="card-icon">📋</span>
            <span className="card-title">TikTok Agency Guidelines</span>
            <span className="card-desc">Creator eligibility, representation terms, non-compete policy, ban appeals, and legal terms for TJB Management agency clients.</span>
            <span className="card-link">VIEW GUIDELINES →</span>
          </a>

          <a href="/agencies/tiktok/merch" className="card section">
            <span className="card-icon">👕</span>
            <span className="card-title">Merch</span>
            <span className="card-desc">Official TJB Management merchandise.</span>
            <span className="card-link">SHOP MERCH →</span>
          </a>

          <a href="/agencies/tiktok/connect" className="card section">
            <span className="card-icon">🤝</span>
            <span className="card-title">Connect with TikTok Agency</span>
            <span className="card-desc">Reach TJB Management on TikTok, Instagram, Discord, or email — and apply to join.</span>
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
