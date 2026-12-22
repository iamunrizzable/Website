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
          <p>This policy covers the @imteejaybee, @tjbmanagementinc, @hallie and @iamunrizzable accounts on TikTok and on every other app or platform (the &ldquo;TJB Accounts&rdquo;). As a general rule, it applies the same way on every app. All LIVE streams, videos, audio, images and other content published on the TJB Accounts (together, &ldquo;TJB Content&rdquo;) are owned by TJB Management Inc. or its licensors and are protected by copyright and other laws. Those rights do not prevent people from identifying TJB Management Inc., discussing our work, asking questions, conducting interviews, or publishing genuine reporting, reviews, criticism, or commentary. This policy is intended to protect against misuse of our content and brand, not to discourage legitimate public discussion. All rights not expressly granted in this policy or by applicable law are reserved.</p>
        </div>

        <div className="section">
          <h2>2. What&apos;s not allowed without written permission</h2>
          <p>Except as permitted by applicable law or expressly allowed below, you may not reproduce or redistribute entire TJB videos, LIVE streams, audio, or other substantial portions of TJB Content, or present our content as your own, without permission. This restriction is not a blanket ban on discussing TJB Management Inc. or using limited material where legally permitted for genuine news reporting, criticism, commentary, review, education, or other lawful editorial purposes. Nothing in this policy is intended to limit rights provided by fair use or other applicable law.</p>
        </div>

        <div className="section">
          <h2>3. Genuine reporting, commentary, reviews &amp; interviews</h2>
          <p>We welcome journalists, creators, reviewers, researchers, and members of the public who want to publish genuine content about TJB Management Inc., Tyler Beasley, or products we build. You may identify our company, products, and public-facing accounts by name and may link to our public website or profiles. You may also contact us with questions, request an interview, ask Tyler for comment, or share your thoughts about our products.</p>
          <p>We do not require advance permission merely to ask questions, request an interview, publish an independently produced article, provide an honest review, or offer good-faith commentary. Where you want to reproduce substantial TJB-owned material beyond what applicable law permits, contact us first. Please do not imply that TJB Management Inc. has sponsored, approved, or endorsed your content unless we have expressly agreed in writing.</p>
          <p>We ask that coverage be presented honestly and not materially edited to misrepresent what happened. We distinguish verifiable factual claims from opinion, interpretation, satire, and good-faith criticism. We will not seek removal simply because we disagree with an opinion, an unfavorable review, or fair criticism.</p>
          <p>If an article or other publication contains a materially false or misleading statement presented as fact, we may request a correction or retraction and, where appropriate, seek removal. We will take that step only when we have reliable, documented evidence demonstrating that the specific factual statement is false or materially misleading. Disagreement, speculation, an unflattering characterization, or an unsupported allegation by itself is not proof. We will identify the specific statement and the evidence supporting our position when making a request. Nothing here is intended to restrict lawful reporting, opinion, or commentary.</p>
          <p>Use of our name, logo, or likeness to impersonate TJB Management Inc. or falsely imply sponsorship, approval, or affiliation is different from identifying us in genuine reporting or commentary. We welcome the latter.</p>
          <h2>4. The one exception: your gift reactions</h2>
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
          <h2>5. Hallie&trade; TikTok Moderation System</h2>
          <p>You may post your own interactions with the Hallie&trade; TikTok Moderation System, such as screenshots or recordings of how you use it. You may not copy, reproduce or reuse the copyrighted material of TJB Management Inc. that makes up the system, including its code, design, text, graphics and the Hallie&trade; name and likeness.</p>
        </div>

        <div className="section">
          <h2>6. Asking for permission and reporting violations</h2>
          <p>For permission to reproduce substantial TJB-owned material, or to report a specific misuse, email <a href="mailto:Copyright@Tjbmanagementinc.com">Copyright@Tjbmanagementinc.com</a>. For general questions, product feedback, interview requests, or media inquiries, email <a href="mailto:tyler@tjbmanagementinc.com">tyler@tjbmanagementinc.com</a> or use our <a href="/tyler/contact/tyler">Connect with Tyler</a> page. When requesting a license, describe the material, intended use, and where it will appear. Any additional license must be confirmed in writing by TJB Management Inc.</p>
        </div>

        <div className="section">
          <h2>7. Enforcement</h2>
          <p>For alleged false or misleading reporting, TJB Management Inc. will seek a takedown or removal only when reliable, documented evidence demonstrates that a material factual statement is false or materially misleading. We will not use takedown procedures to suppress opinions, lawful criticism, unfavorable reviews, genuine questions, or good-faith reporting. Where appropriate, we may first request a correction, clarification, or retraction and provide the evidence supporting that request. Any intellectual-property complaint, including a DMCA notice, will be limited to a genuine, good-faith claim concerning rights we own or are authorized to enforce; it will not be used as a substitute for disputing an article's viewpoint.</p>
        </div>

        <div className="section">
          <h2>8. Changes</h2>
          <p>We may update this policy at any time. The current version is always at this page.</p>
        </div>

        <footer>
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are protected by applicable intellectual-property laws. This does not prohibit fair or otherwise lawful use to identify the company or its products in genuine news reporting, reviews, commentary, criticism, or other editorial content, or uses permitted by applicable law. Do not use these marks to impersonate us or falsely imply endorsement or affiliation.</p>
        </footer>
      </main>
    </>
  );
}
