import { NextResponse } from 'next/server';
import { clearAllLoginCookies } from '@/lib/hallie-identity';

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearAllLoginCookies(response);
  return response;
}
