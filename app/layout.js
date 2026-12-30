import './globals.css';

import ConsentAnalytics from './ConsentAnalytics';
import RouteAccessGate from './RouteAccessGate';
import DeviceIdDebug from './DeviceIdDebug';
import MaintenanceGate from './MaintenanceGate';
import OldChatCleanup from './OldChatCleanup';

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
  description: 'TJB Management Inc. is a technology company founded by Tyler.',
  openGraph: {
    title: 'TJB Management Inc. | Creator Network & Tools Provider',
    description: 'TJB Management Inc. is a technology company founded by Tyler.',
    url: 'https://tjbmanagementinc.com',
    type: 'website',
    images: [{
      url: 'https://tjbmanagementinc.com/T-Fam-community-bg.jpeg',
      width: 1200,
      height: 630,
      alt: 'TJB Management Inc.',
    }],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['https://tjbmanagementinc.com/T-Fam-community-bg.jpeg'],
    title: 'TJB Management Inc. | Creator Network & Tools Provider',
    description: 'TJB Management Inc. is a technology company founded by Tyler.',
  },
};


export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <DeviceIdDebug />
        <OldChatCleanup />
        <MaintenanceGate>
          <RouteAccessGate>
            {children}
          </RouteAccessGate>
        </MaintenanceGate>
        <ConsentAnalytics />
      </body>
    </html>
  );
}
