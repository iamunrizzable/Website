'use client';

import './page.css';

import { useEffect } from 'react';
import SiteMenu from '@/app/SiteMenu';

export default function HallieHub() {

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
          <h1>Hallie™</h1>
          <p className="subtitle">Hallie™ · TJB Management Inc.</p>
          <span className="badge">⚡ TJB Management's AI Assistant</span>
        </div>

        <div className="grid">
          <a href="/hallie/about/hallie" className="card section">
            <span className="card-icon">🤖</span>
            <span className="card-title">About Hallie™</span>
            <span className="card-desc">Tyler's AI assistant — managing emails, DMs, and responses across all platforms.</span>
            <span className="card-link">MEET HALLIE →</span>
          </a>

          <a href="/hallie/chat" className="card section">
            <span className="card-icon">✉️</span>
            <span className="card-title">Chat with Hallie</span>
            <span className="card-desc">Chat with Hallie directly.</span>
            <span className="card-link">CHAT →</span>
          </a>

          <a href="/hallie/tiktok/moderation/system" className="card section">
            <span className="card-icon">🛡️</span>
            <span className="card-title">Hallie™ TikTok Moderation System</span>
            <span className="card-desc">Hallie's live comment moderation tool for your TikTok account — review, hide, and manage comments automatically.</span>
            <span className="card-link">OPEN SYSTEM →</span>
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
