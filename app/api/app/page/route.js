import { NextResponse } from 'next/server';
import pages from '@/lib/app-pages.json';
import { isC2Suspended, isSiteInMaintenance, isTikTokSuspended } from '@/lib/tokens';

// The site's public pages for the iPhone app, as content blocks it draws with
// native text, links, tables and pictures. lib/app-pages.json is made from the
// real pages on every build (scripts/build-app-pages.mjs), so they cannot
// drift. The kill switches apply here exactly as on the site.
const json = (body) => NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });

export async function GET(req) {
  const raw = new URL(req.url).searchParams.get('path') || '/';
  const path = raw.length > 1 ? raw.replace(/\/+$/, '') : '/';
  const off = async (check) => check().catch(() => false);
  if (path !== '/system/status' && await off(isSiteInMaintenance)) return json({ ...pages['#maintenance'], notice: 'maintenance' });
  if (/^\/agencies\/tiktok(\/|$)/.test(path) && await off(isTikTokSuspended)) return json({ ...pages['#tiktok'], notice: 'agency' });
  if (/^\/agencies\/c2(\/|$)/.test(path) && await off(isC2Suspended)) return json({ ...pages['#c2'], notice: 'agency' });
  // Same as the site: an address with no page shows the home page.
  const found = !path.startsWith('#') && Object.hasOwn(pages, path);
  return json(found ? pages[path] : pages['/']);
}
