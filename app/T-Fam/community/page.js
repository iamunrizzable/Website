'use client';

import './page.css';

export default function CommunityHome() {
  return (
    <main>
      <a href="/" className="back-link">← Back to Home</a>
      <h1>T-FAM Community</h1>
      <div className="contact-grid section">
        <a className="contact-card" href="/T-Fam/community/contact-">
          <span className="contact-icon">🔗</span>
          <span className="contact-name">T-FAM Community Links</span>
        </a>
        <a className="contact-card" href="https://tiktok.me/group/ZP8fYhHqc/" target="_blank" rel="noopener noreferrer">
          <span className="contact-icon">💬</span>
          <span className="contact-name">Join The T-Fam TikTok Group Chat</span>
        </a>
        <a className="contact-card" href="https://discord.gg/28JsJ5cbqx" target="_blank" rel="noopener noreferrer">
          <span className="contact-icon">💬</span>
          <span className="contact-name">Join the T-Fam Discord</span>
        </a>
      </div>
      <div className="footer">
        <p>© 2026 TJB Management Inc. All rights reserved.</p>
      </div>
    </main>
  );
}
