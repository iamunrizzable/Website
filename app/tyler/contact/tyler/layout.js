export const metadata = {
  title: 'Connect with Tyler | TJB Management Inc.',
  description: 'Links to connect with Tyler — TikTok, Discord, Instagram, email, and more.',
  openGraph: {
    title: 'Connect with Tyler | TJB Management Inc.',
    description: 'Connect with Tyler across social media and other platforms.',
    url: 'https://www.tjbmanagementinc.com/tyler/contact/tyler',
    type: 'website',
    images: [{
      url: 'https://www.tjbmanagementinc.com/logo-tjb.jpeg',
      width: 1248,
      height: 1248,
      alt: 'TJB Management Inc. logo',
    }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Connect with Tyler | TJB Management Inc.',
    description: 'Connect with Tyler across social media and other platforms.',
    images: ['https://www.tjbmanagementinc.com/logo-tjb.jpeg'],
  },
};

export default function Layout({ children }) { return children; }
