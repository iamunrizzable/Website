'use client';

import './page.css';

import { useState, useEffect } from 'react';

export default function TjbAccountsPolicy() {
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

        <h1>TJB ACCOUNTS</h1>

        <div className="section">
          <p>You must be 18 years or older, or 13 and older with parent permission.</p>
          <p>We don&apos;t read your chats, though hallie does send internal alerts when you&apos;re trying to use her to harm someone so we don&apos;t read your guy&apos;s chats.</p>
          <p>We can reset your logins if you lose a piece of info, but you will need to verify account ownership.</p>
          <p>We may suspend, ban, terminate, or delete your TJB account only under the following circumstances</p>
          <ul>
            <li>you use tools or our ai to harm someone</li>
            <li>you are a minor and your parents requested that we delete your account.</li>
            <li>you request the deletion of your data.</li>
            <li>your use of our services constitutes a violation of law, and we receive a legal request to ban your TJB Account.</li>
            <li>Hallie may send us your chats and an alert if you try to use her to harm someone, otherwise we don&apos;t read your chats with hallie</li>
          </ul>
        </div>

        <footer>
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
        </footer>
      </main>
    </>
  );
}
