'use client';
import { useEffect } from 'react';

// Keeps the sunset glow (the html background, see globals.css) lined up with
// the screen as the page scrolls, so it always reaches the bottom edge no
// matter how tall the page is. Uses CSSOM only (CSP blocks inline styles).
export default function GlowScroll() {
  useEffect(() => {
    const root = document.documentElement;
    let raf = 0;
    const apply = () => {
      raf = 0;
      root.style.setProperty('background-position', `0 ${Math.round(window.scrollY)}px`);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(apply); };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
