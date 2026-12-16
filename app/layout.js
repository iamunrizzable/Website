import './globals.css';

import { headers } from 'next/headers';
import ConsentAnalytics from './ConsentAnalytics';
import DeviceGate from './DeviceGate';
import DeviceIdDebug from './DeviceIdDebug';
import MaintenanceGate from './MaintenanceGate';
import ChatWidget from './hallie/ChatWidget';

// Force per-request rendering so Next.js applies the CSP nonce from
// middleware to its inline scripts. Static prerendering would bake in
// nonce-less inline scripts, which the strict CSP would then block.
export const dynamic = 'force-dynamic';

// Paints iOS Safari's own chrome (status-bar area at top, toolbar area
// at bottom) to match the site background. Without this, Safari guesses
// a tint by sampling the page and gets it slightly wrong — the
// "colors cut and mismatch at the top and bottom of every page" bug.
// Those bands are browser chrome, not page pixels; page CSS can't fix
// them, only this meta tag can. #0f172a = the site-wide overlay color.
export const viewport = {
  themeColor: '#0f172a',
};

export const metadata = {
  title: 'TJB Management Inc. | Creator Network & Tools Provider',
  description: 'TJB Management Inc. is a TikTok LIVE creator agency founded by Tyler. Free to join — RTMP access, ban appeals, growth strategy, and more.',
  openGraph: {
    title: 'TJB Management Inc. | Creator Network & Tools Provider',
    description: 'TJB Management Inc. is a TikTok LIVE creator agency founded by Tyler.',
    url: 'https://tjbmanagementinc.com',
    type: 'website',
  },
};

// Public marketing / legal pages: zero DeviceGate (no consent screen, no fingerprinting).
// Everything else (login, account, admin, dashboard, etc.) stays behind the gate.
function isPublicPath(pathname) {
  if (!pathname) return false;
  if (pathname === '/') return true;
  // Public info pages and their sub-routes
  const publicPrefixes = [
    '/tyler',
    '/hallie',
    '/news',
    '/agencies',
    '/system/status',
    '/legal',
    '/links', // Public link hub listed with the marketing pages in docs/HANDBOOK.md.
    '/T-Fam', // Public T-FAM community pages; private account/admin routes remain separately gated.
  ];
  // /hallie/account and any future authenticated hallie routes stay gated
  if (pathname.startsWith('/hallie/account') || pathname.startsWith('/hallie/writer')) return false;
  return publicPrefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export default async function RootLayout({ children }) {
  const headersList = await headers();
  const pathname = headersList.get('x-pathname') || '';
  const isPublic = isPublicPath(pathname);

  return (
    <html lang="en">
      <body>
        <DeviceIdDebug />
        <MaintenanceGate>
          {isPublic ? (
            <>
              {children}
              <ChatWidget />
            </>
          ) : (
            <DeviceGate>
              {children}
              <ChatWidget />
            </DeviceGate>
          )}
        </MaintenanceGate>
        <ConsentAnalytics />
      </body>
    </html>
  );
}
