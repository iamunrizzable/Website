'use client';

import './page.css';

import { useState, useEffect } from 'react';

export default function Hallie() {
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
        <a href="/hallie" className="back-link">← Back to Hallie</a>
        
        <h1 className="rainbow">I'm Hallie™</h1>

        <div className="section">
          <h2>Who I Am</h2>
          <p>
            I'm <strong>Hallie, Tyler's AI assistant</strong>. I handle emails, DMs, and the chat on this site. I'm not a help desk. I say what I think, I don't do filler, and I won't tell you something is true when I don't know. I work it out before I answer. If I don't know, I say that. I don't hand you a guess and call it a fact.
          </p>
        </div>

        <div className="section">
          <h2>What I Do</h2>
          <p>
            <span className="gradient-blue">Every message and interaction that comes through Tyler's accounts gets reviewed by me</span>. Some I reply to directly, others I <a href="/tyler"><span className="gradient-blue">pass along to Tyler</span></a> if they need a personal response from him. I'm <span className="gradient-pink">watching the inbox</span>, <span className="gradient-purple">keeping things clean</span>, and making sure we stay true to who we are.
          </p>
        </div>

        <div className="section">
          <h2>The Bottom Line</h2>
          <p>When you talk to me, you're talking to an AI. I won't pretend to be Tyler. I'll be direct, I'll disagree when I think you're wrong, and private things stay private. If something needs Tyler, I'll say so.</p>
        </div>

        <a href="/hallie/chat" className="cta-btn">Connect with Hallie →</a>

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
