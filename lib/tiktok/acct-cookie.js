import crypto from 'node:crypto';

// The acct_token cookie says which TikTok connection a browser (or the app) uses.
// The caller can edit a cookie, so it is signed: without the signature anyone could
// name another person's TikTok account and use that person's connection.
const sign = (token) => crypto
  .createHmac('sha256', `acct:${process.env.ADMIN_SECRET}`)
  .update(JSON.stringify([token.open_id ?? null, token.business_id ?? null, token.access_token ?? null]))
  .digest('base64url');

export function sealAcct(token) {
  if (!process.env.ADMIN_SECRET) throw new Error('ADMIN_SECRET is not set');
  const { sig: _old, ...rest } = token;
  return JSON.stringify({ ...rest, sig: sign(rest) });
}

/** The cookie's contents, or null when it is missing, unreadable or was not written by this site. */
export function openAcct(raw) {
  if (!raw || !process.env.ADMIN_SECRET) return null;
  try {
    const { sig, ...token } = JSON.parse(raw);
    if (typeof sig !== 'string') return null;
    const got = Buffer.from(sig), want = Buffer.from(sign(token));
    return got.length === want.length && crypto.timingSafeEqual(got, want) ? token : null;
  } catch {
    return null;
  }
}
