'use client';

import { usePathname } from 'next/navigation';
import DeviceGate from './DeviceGate';

// Public marketing and legal pages must not depend on proxy-injected request
// headers: those headers can be absent in alternate rendering/fetch paths.
// Resolve the route from Next's router so the same decision is made for
// direct visits and client navigation. Private routes retain DeviceGate.
function isPublicPath(pathname) {
  if (!pathname) return false;
  if (pathname === '/') return true;

  const publicPrefixes = [
    '/tyler',
    '/hallie',
    '/news',
    '/agencies',
    '/system/status',
    '/legal',
    '/links',
    '/T-Fam',
  ];

  if (pathname.startsWith('/hallie/account') || pathname.startsWith('/hallie/writer')) {
    return false;
  }

  return publicPrefixes.some((prefix) =>
    pathname === prefix || pathname.startsWith(prefix + '/')
  );
}

export default function RouteAccessGate({ children }) {
  const pathname = usePathname();

  if (isPublicPath(pathname)) return children;
  return <DeviceGate>{children}</DeviceGate>;
}
