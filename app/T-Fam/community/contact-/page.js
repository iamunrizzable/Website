'use client';

import './page.css';

export default function CommunityContact() {
  return (
    <main>
      <a href="/T-Fam/community/" className="back-link">← Back to T-FAM Community</a>
      <h1>T-FAM Community Links</h1>
      <div className="contact-grid section">
        <a className="contact-card" href="https://www.tiktok.com/@t_fam_clips?_r=1&_t=ZP-9CH2txwplKI" target="_blank" rel="noopener noreferrer">
          <span className="contact-icon">🎬</span>
          <span className="contact-name">Follow T-Fam Clips on TikTok</span>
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
