import { NextResponse } from 'next/server';
import { sameOriginUrl } from '@/lib/site-url';
import { finishLogin, LOGIN_PROVIDERS, redirectBack, xStateMatches } from '@/lib/hallie-login';
import { getStateType } from '@/lib/oauth-state';

async function complete(request, provider, fields) {
  if (!LOGIN_PROVIDERS[provider]) return new Response('Not found', { status: 404 });
  if (fields.error) return redirectBack(request, { error: String(fields.error) });
  if (provider === 'x') {
    if (!xStateMatches(request, fields.state)) return new Response('State mismatch', { status: 400 });
  } else if (getStateType(fields.state) !== `hallie-${provider}`) {
    return new Response('State mismatch', { status: 400 });
  }
  let appleUser = null;
  if (fields.user) {
    try { appleUser = JSON.parse(String(fields.user)); } catch { appleUser = null; }
  }
  return finishLogin(request, provider, fields.code, fields.state, appleUser);
}

export async function GET(request, { params }) {
  const { provider } = await params;
  const url = new URL(request.url);
  return complete(request, provider, {
    code: url.searchParams.get('code'),
    state: url.searchParams.get('state'),
    error: url.searchParams.get('error_description') || url.searchParams.get('error'),
  });
}

export async function POST(request, { params }) {
  const { provider } = await params;
  if (!LOGIN_PROVIDERS[provider]) return new Response('Not found', { status: 404 });
  const form = await request.formData();
  // Apple answers with a form POST from its own site, and browsers do not send
  // this site's login cookies with that. Send the browser here again as an
  // ordinary page visit, which does carry them, to finish the sign-in.
  const url = sameOriginUrl(`/auth/hallie/${provider}/callback`);
  for (const key of ['code', 'state', 'error']) {
    const value = form.get(key);
    if (typeof value === 'string' && value) url.searchParams.set(key, value);
  }
  return NextResponse.redirect(url, 303);
}
