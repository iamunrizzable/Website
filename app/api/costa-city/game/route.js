import { NextResponse } from 'next/server';
import { loadBuild } from '@/lib/costa-city';
import { playerId } from '@/lib/costa-saves';

export const dynamic = 'force-dynamic';

// The game itself, for signed-in TJB account holders (and the admin).
export async function GET() {
  if (!(await playerId())) return NextResponse.json({ error: 'Create or sign in to a TJB account first.', needAccount: true }, { status: 401 });
  const html = await loadBuild();
  if (!html) return new NextResponse('Costa City is not available right now.', { status: 404 });
  return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
