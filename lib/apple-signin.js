import { signStage, openStage } from '@/lib/stage';
import { ownerIdOf, connectionSubject } from '@/lib/hallie-identity';
import { accountForLogin, accountByEmail, normalizeEmail } from '@/lib/hallie-accounts';

// Sign in with Apple, for the iPhone app and the website. Apple proves who the
// person is and that the email is theirs. That stands in for the password, the
// emailed code and the passkey: an authenticator code that is on still follows.
const SUBJECT = /^[\w.-]{2,200}$/;

// Carries a checked Apple sign-in between requests, signed by the server.
const pack = (kind, apple) => signStage(kind, apple.subject, apple.email ? [Buffer.from(apple.email).toString('base64url')] : []);
function unpack(kind, token) {
  const t = openStage(token, kind);
  return t ? { subject: t.sub, email: t.done[0] ? Buffer.from(t.done[0], 'base64url').toString() : null } : null;
}
// The website's return trip from Apple's page to the account page.
export const APPLE_TICKET_COOKIE = 'hallie_apple';
export const appleTicket = (apple) => pack('apple-web', apple);
export const readAppleTicket = (token) => unpack('apple-web', token);
// Waiting for a username before the account is made.
export const appleSignupToken = (apple) => pack('apple-signup', apple);
export const readAppleSignup = (token) => unpack('apple-signup', token);

// { subject, email } from Apple's own claims; the email only when Apple verified it.
export function appleFromClaims(claims) {
  if (typeof claims?.sub !== 'string' || !SUBJECT.test(claims.sub)) return null;
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return { subject: claims.sub, email: verified ? normalizeEmail(claims.email) : null };
}

// The steps an Apple sign-in has passed. `apple:` marks an Apple ID to attach
// once the whole chain is done, so nothing is attached before that.
export const attachStep = (subject) => `apple:${subject}`;
export const appleToAttach = (done) => done.find((s) => s.startsWith('apple:'))?.slice(6) ?? null;

// The steps Apple stands in for, including the offer to make a passkey.
export const APPLE_COVERS = ['password', 'email', 'passkey', 'enroll-passkey'];

// Which TJB account this Apple ID opens: the one it is attached to, or else the
// one with the same email. Null when there is none yet.
export async function accountForApple(apple) {
  const owner = await ownerIdOf('apple', apple.subject);
  const linkedId = owner ? await connectionSubject(owner, 'account') : null;
  const linked = linkedId ? await accountForLogin(linkedId) : null;
  const found = linked ? { ...linked, accountId: linkedId } : apple.email ? await accountByEmail(apple.email) : null;
  if (!found) return null;
  // Either this Apple ID was attached by someone fully signed in, or Apple just
  // confirmed the account's own email. Apple also asks for Face ID, Touch ID or the
  // passcode itself, so no emailed code and no passkey on top of that.
  const done = [...APPLE_COVERS];
  if (!linked) {
    const home = await ownerIdOf('account', found.accountId);
    // Never swaps out a different Apple ID the owner already attached.
    if (!home || !(await connectionSubject(home, 'apple'))) done.push(attachStep(apple.subject));
  }
  return { accountId: found.accountId, banned: Boolean(found.banned), done };
}
