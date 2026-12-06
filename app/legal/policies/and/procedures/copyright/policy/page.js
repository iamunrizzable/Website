'use client';

import './page.css';

import { useState, useEffect } from 'react';

export default function CopyrightPolicy() {
  const [menuOpen, setMenuOpen] = useState(false);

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

      <main>
        <a href="/legal/policies/and/procedures" className="back-link">← Back to Policies & Procedures</a>

        <h1>Content &amp; Copyright Policy</h1>

        <div className="section">
          <h2>1. Ownership</h2>
          <p>This policy covers the @imteejaybee, @tjbmanagementinc, @hallie and @iamunrizzable accounts on TikTok and on every other app or platform (the &ldquo;TJB Accounts&rdquo;). As a general rule, it applies the same way on every app. All LIVE streams, videos, audio, images and other content published on the TJB Accounts (together, &ldquo;TJB Content&rdquo;) are owned by TJB Management Inc. or its licensors and are protected by copyright and other laws. All rights not expressly granted in this policy are reserved.</p>
        </div>

        <div className="section">
          <h2>2. What&apos;s not allowed without written permission</h2>
          <p>You may not record, screen-capture, download, re-upload, stream, clip, edit, compile or otherwise post or share any TJB Content, in whole or in part, on any platform without the express written permission of TJB Management Inc. This includes reaction videos, highlight clips, compilations, duets, stitches and re-streams.</p>
        </div>

        <div className="section">
          <h2>3. The one exception: your gift reactions</h2>
          <p>If you send a gift during a LIVE on one of the TJB Accounts, on TikTok or any other platform, you may post a short clip of the on-stream reaction to <strong>your own gift</strong> without asking first, as long as:</p>
          <ul>
            <li>the clip shows only the reaction to the gift you sent;</li>
            <li>it is not edited to misrepresent TJB Management Inc., the creator, or what happened on stream;</li>
            <li>it is not used for advertising, sponsorship or any paid or commercial purpose;</li>
            <li>it does not include other viewers&apos; personal information or anyone under 18 beyond what appeared publicly on stream; and</li>
            <li>you remove it if TJB Management Inc. asks you to.</li>
          </ul>
          <p>This permission is personal to you, can&apos;t be transferred, and can be revoked at any time.</p>
        </div>

        <div className="section">
          <h2>4. Hallie&trade; TikTok Moderation System</h2>
          <p>You may post your own interactions with the Hallie&trade; TikTok Moderation System, such as screenshots or recordings of how you use it. You may not copy, reproduce or reuse the copyrighted material of TJB Management Inc. that makes up the system, including its code, design, text, graphics and the Hallie&trade; name and likeness.</p>
        </div>

        <div className="section">
          <h2>5. Asking for permission and reporting violations</h2>
          <p>To request permission for any other use, or to report content that breaks this policy, email <a href="mailto:Copyright@Tjbmanagementinc.com">Copyright@Tjbmanagementinc.com</a>. When requesting permission, describe what you want to post and where. Permission is valid only if it is given in writing by TJB Management Inc.</p>
        </div>

        <div className="section">
          <h2>6. Enforcement</h2>
          <p>TJB Management Inc. may file takedown requests (including under the DMCA or the intellectual property tools of TikTok or any other platform) and take any other action available to it against content that breaks this policy.</p>
        </div>

        <div className="section">
          <h2>7. Changes</h2>
          <p>We may update this policy at any time. The current version is always at this page.</p>
        </div>

        <footer>
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
        </footer>
      </main>
    </>
  );
}
