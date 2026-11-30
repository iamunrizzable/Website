// Authenticator-app codes for the admin login (RFC 6238 TOTP: HMAC-SHA1,
// 30-second steps, 6 digits), compatible with Oracle Mobile Authenticator,
// Google Authenticator, 1Password, etc. The shared secret is the base32
// ADMIN_TOTP_SECRET env var. Node runtime only (route handlers).
import crypto from 'node:crypto';
import { timingSafeEqual } from '@/lib/auth';

const STEP_SECONDS = 30;

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(input).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) throw new Error('ADMIN_TOTP_SECRET is not valid base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totpCode(key, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = h[h.length - 1] & 0xf;
  const n = (h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

// Accepts the current code and one step either side (clock drift).
export function verifyTotp(code, secret = process.env.ADMIN_TOTP_SECRET, now = Date.now()) {
  if (!secret || typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return false;
  const key = base32Decode(secret);
  const counter = Math.floor(now / 1000 / STEP_SECONDS);
  let ok = false;
  for (let w = -1; w <= 1; w++) ok = timingSafeEqual(totpCode(key, counter + w), code.trim()) || ok;
  return ok;
}

export { base32Decode };

// ── Per-account authenticator (Hallie accounts) ─────────────────────────────
export function generateTotpSecret() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = crypto.randomBytes(20);
  let bits = 0; let value = 0; let out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out;
}

export function otpauthUri(secret, label, issuer = 'TJB Management') {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// Returns the matched time step (so the caller can refuse a code that was
// already used) or null.
export function matchTotpStep(code, secret, now = Date.now()) {
  if (!secret || typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null;
  const key = base32Decode(secret);
  const counter = Math.floor(now / 1000 / STEP_SECONDS);
  let hit = null;
  for (let w = -1; w <= 1; w++) {
    if (timingSafeEqual(totpCode(key, counter + w), code.trim())) hit = counter + w;
  }
  return hit;
}

// Secrets are encrypted at rest (AES-256-GCM) so a copy of the database alone
// is not enough to generate codes.
function atRestKey() {
  return crypto.createHash('sha256').update(`totp-at-rest:${process.env.ADMIN_SECRET}`).digest();
}
export function sealSecret(secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', atRestKey(), iv);
  const enc = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return `${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}
export function openSecret(sealed) {
  const [iv, tag, enc] = String(sealed).split('.').map((p) => Buffer.from(p, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', atRestKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
