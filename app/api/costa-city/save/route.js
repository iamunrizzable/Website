import { NextResponse } from 'next/server';
import { playerId, readSave, writeSave } from '@/lib/costa-saves';

export const dynamic = 'force-dynamic';
const deny = () => NextResponse.json({ error: 'Create or sign in to a TJB account first.', needAccount: true }, { status: 401 });

export async function GET() {
  const id = await playerId();
  if (!id) return deny();
  return NextResponse.json({ save: await readSave(id) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  const id = await playerId();
  if (!id) return deny();
  const text = await request.text();
  if (text.length > 8000) return NextResponse.json({ error: 'Save too large.' }, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: 'Bad save.' }, { status: 400 }); }
  try {
    return NextResponse.json({ ok: true, save: await writeSave(id, body?.save) });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 503 });
  }
}
