import crypto from 'crypto';

// Sign-in is a chain (password, passkey, email code, authenticator code).
// After each step the server hands back a signed, short-lived token that
// lists the steps already passed. A session is only issued when the whole
// chain is in the token. Nothing here is trusted from the client except the
// signature, which needs the server secret.
const TTL_MS = 10 * 60 * 1000;

function sig(payload) {
  return crypto.createHmac('sha256', `stage:${process.env.ADMIN_SECRET}`).update(payload).digest('base64url');
}

export function signStage(kind, sub, done) {
  const payload = `${kind}~${sub}~${done.join(',')}~${Date.now() + TTL_MS}`;
  return `${payload}~${sig(payload)}`;
}

export function openStage(token, kind) {
  if (typeof token !== 'string' || !process.env.ADMIN_SECRET) return null;
  const parts = token.split('~');
  if (parts.length !== 5) return null;
  const [k, sub, done, exp, s] = parts;
  const want = sig(`${k}~${sub}~${done}~${exp}`);
  if (k !== kind || Number(exp) < Date.now()) return null;
  if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  return { sub, done: done ? done.split(',') : [] };
}
