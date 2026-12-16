'use client';

import './page.css';

import { useState, useEffect } from 'react';
import SiteMenu from '@/app/SiteMenu';

export default function Home() {
  const [notice, setNotice] = useState('');

  // Fixed messages only: the page never prints text taken from the URL.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('notice') === 'redirect-blocked') {
      setNotice('We sent you home because the page you were being redirected to was not on this site, so it was blocked for your safety.');
    }
  }, []);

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

      {notice && (
        <div role="alert" style={{ position: 'relative', zIndex: 50, margin: '70px 16px 0', padding: '12px 16px', borderRadius: 12, border: '1px solid #a855f7', background: '#1a0b2e', color: '#c4b5fd', fontSize: 14, textAlign: 'center' }}>
          {notice}
        </div>
      )}

      <SiteMenu />

      <main>
        <div className="logo-section section">
          <div className="logo-backdrop">
            <div className="logo-img-band">
              <img src="/logo-tjb.jpeg" alt="TJB Management" className="logo-img" />
            </div>
            <span className="badge">⚡ Straight to the point.</span>
          </div>
        </div>

        <div className="nav-buttons section">
          <a href="/tyler" className="nav-button"><span>Tyler</span></a>
          <a href="/hallie" className="nav-button"><span>Hallie</span></a>
          <a href="/legal" className="nav-button"><span>Legal</span></a>
        </div>

        <div className="section" style={{ padding: '40px 20px', textAlign: 'center', maxWidth: 800, margin: '0 auto' }}>
          <h2 style={{ fontSize: '1.8rem', marginBottom: 12 }}>Meet Hallie™</h2>
          <p style={{ fontSize: '1.1rem', lineHeight: 1.6, color: '#cbd5e1' }}>
            Hallie™ is TJB Management Inc.'s official AI-powered creator support assistant. 
            She helps manage emails, DMs, responses, and provides automated support across platforms — including TikTok Business Messaging — so creators can focus on growing without losing control of their voice.
          </p>
          <p style={{ marginTop: 16 }}>
            <a href="/hallie" className="nav-button" style={{ display: 'inline-block', padding: '12px 24px' }}>Learn more about Hallie™</a>
          </p>
        </div>

        <div className="footer section">
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>
            <a href="/legal">Terms of Service & Legal</a> · 
            <a href="/legal/privacy/policy">Privacy Policy</a> · 
            <a href="mailto:support@tjbmanagementinc.com">Support@tjbmanagementinc.com</a>
          </p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
          <p>All other logos and trademarks are the property of their respective owners and are not affiliated with or endorsed by TJB Management Inc.</p>
          <p>All rights not expressly granted herein are reserved by TJB Management Inc.</p>
        </div>
      </main>
    </>
  );
}
