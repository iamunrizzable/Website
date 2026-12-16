'use client';

import './page.css';

import { useState, useEffect } from 'react';

export default function Contact() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [phoneDialogOpen, setPhoneDialogOpen] = useState(false);

  const contacts = [
    { name: 'Call / Text Tyler', href: '#phone-options', icon: '📱', action: 'phone' },
    { name: 'Email', href: 'mailto:tyler@tjbmanagementinc.com', icon: '✉️' },
    { name: 'Follow Tyler’s Main TikTok Account', href: 'https://www.tiktok.com/@iamunrizzable?_r=1&_t=ZP-96V2zRaz8BS', icon: '🎵' },
    { name: 'Follow Tyler’s Random Thoughts TikTok Account', href: 'https://www.tiktok.com/@imteejaybee?_r=1&_t=ZP-9CH2j3aQkjm', icon: '💭' },
    { name: 'Follow the T-Fam Clips Account', href: 'https://www.tiktok.com/@t_fam_clips?_r=1&_t=ZP-9CH2txwplKI', icon: '🎬' },
    { name: 'Join the T-Fam group chat on TikTok', href: 'https://tiktok.me/group/ZP8fYhHqc/', icon: '💬' },
    { name: 'Discord', href: 'https://discord.com/users/1258165634294878208', icon: '💬' },
    { name: 'Instagram', href: 'https://instagram.com/iamunrizzable', icon: '📷' },
    { name: 'Snapchat', href: 'https://snapchat.com/add/iamunrizzabl3', icon: '👻' },
    { name: 'X', href: 'https://x.com/iamunrizzable', icon: '𝕏' },
    { name: 'Buy TikTok Coins (Cheaper)', href: 'https://www.tiktok.com/coin/', icon: '🪙' },
    { name: 'Add me on PlayStation', href: 'https://profile.playstation.com/iamunrizzable', icon: '🎮' },
    { name: 'Hip Hop & R&B Apple Music Playlist', href: 'https://music.apple.com/us/playlist/hip-hop-r-b/pl.u-EdAVzMesDKZopjV', icon: '🎵' },
    { name: 'Club Music Playlist', href: 'https://music.apple.com/us/playlist/club-music/pl.u-r2yB1JGTRG6W3ly', icon: '🎵' },
    { name: 'Rock Playlist', href: 'https://music.apple.com/us/playlist/rock/pl.u-r2yB16YFRG6W3ly', icon: '🎵' },
    { name: 'Pop Playlist', href: 'https://music.apple.com/us/playlist/pop/pl.u-r2yB1a4TRG6W3ly', icon: '🎵' },
    { name: 'Country Playlist', href: 'https://music.apple.com/us/playlist/country/pl.u-qxylEYlt35ZbepN', icon: '🎵' },
    { name: 'Social Battery Recharge Playlist', href: 'https://music.apple.com/us/playlist/social-battery-recharge/pl.u-MDAWv8qTAK57EBN', icon: '🎵' },
  ];

  const internalLinks = ['Email', 'Buy TikTok Coins (Cheaper)'];

  useEffect(() => {

    const cards = Array.from(document.querySelectorAll('.contact-card'));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const idx = cards.indexOf(entry.target);
        if (entry.isIntersecting) {
          entry.target.style.transitionDelay = `${idx * 0.05}s`;
          entry.target.classList.add('visible');
        } else {
          entry.target.style.transitionDelay = '0s';
          entry.target.classList.remove('visible');
        }
      });
    }, { threshold: 0.1 });
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, []);

  return (
    <>

      <div className="fade-top"></div>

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
        <a href="/" className="back-link">← Back to Home</a>
        <h1>Connect with Tyler</h1>

        <div className="contact-grid">
          {contacts.map((contact) => (
            contact.action === 'phone' ? (
              <button
                key={contact.name}
                type="button"
                className={`contact-card ${contact.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => setPhoneDialogOpen(true)}
                aria-haspopup="dialog"
              >
                <span className="contact-icon">{contact.icon}</span>
                <span className="contact-name">{contact.name}</span>
              </button>
            ) : (
              <a
                key={contact.name}
                href={contact.href}
                target={!internalLinks.includes(contact.name) ? '_blank' : undefined}
                rel={!internalLinks.includes(contact.name) ? 'noopener noreferrer' : undefined}
                className={`contact-card ${contact.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
              >
                {contact.iconSrc
                  ? <img src={contact.iconSrc} alt={contact.name} className="contact-icon-img" />
                  : <span className="contact-icon">{contact.icon}</span>
                }
                <span className="contact-name">{contact.name}</span>
              </a>
            )
          ))}
        </div>

        {phoneDialogOpen && (
          <div className="phone-dialog-backdrop" onClick={() => setPhoneDialogOpen(false)}>
            <section
              className="phone-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="phone-dialog-title"
              onClick={(event) => event.stopPropagation()}
            >
              <button className="phone-dialog-close" type="button" onClick={() => setPhoneDialogOpen(false)} aria-label="Close">×</button>
              <h2 id="phone-dialog-title">Call or Text Tyler</h2>
              <p className="phone-dialog-number">+1 (408)-669-6123</p>
              <div className="phone-dialog-actions">
                <a href="tel:+14086696123" className="phone-dialog-action">Call Tyler</a>
                <a href="sms:+14086696123" className="phone-dialog-action">Text Tyler</a>
              </div>
            </section>
          </div>
        )}

        <div className="footer">
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
          <p>All other logos and trademarks are the property of their respective owners and are not affiliated with or endorsed by TJB Management Inc.</p>
          <p>All rights not expressly granted herein are reserved by TJB Management Inc.</p>
        </div>
      </main>
    </>
  );
}
